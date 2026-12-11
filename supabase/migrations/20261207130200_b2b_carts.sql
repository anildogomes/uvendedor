-- =============================================================================
-- ETAPA 3 (3/4) — Seguranca, RLS e isolamento comercial multdistribuidora
-- Carrinho do portal B2B (tabelas, RLS e operacoes no backend).
--
-- Regras aplicadas:
--   - O carrinho pertence ao lojista (perfil global) e a uma distribuidora.
--   - O lojista so enxerga o proprio carrinho; a distribuidora so enxerga o
--     carrinho da propria empresa (nunca o de outra distribuidora).
--   - Nenhuma escrita direta: todo item entra/sai por RPC SECURITY DEFINER,
--     que valida vinculo aprovado, produto pertencente a empresa e produto
--     visivel no catalogo.
--   - Precos nunca trafegam no carrinho: sao resolvidos no backend.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.buyer_carts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  customer_profile_id uuid NOT NULL REFERENCES public.customer_profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'converted', 'abandoned')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_buyer_carts_open
  ON public.buyer_carts (company_id, customer_profile_id)
  WHERE status = 'open';

CREATE INDEX IF NOT EXISTS idx_buyer_carts_customer
  ON public.buyer_carts (customer_profile_id);

CREATE TABLE IF NOT EXISTS public.buyer_cart_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id uuid NOT NULL REFERENCES public.buyer_carts(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  quantity integer NOT NULL CHECK (quantity > 0 AND quantity <= 100000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT buyer_cart_items_cart_product_unique UNIQUE (cart_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_buyer_cart_items_cart ON public.buyer_cart_items (cart_id);

DROP TRIGGER IF EXISTS update_buyer_carts_updated_at ON public.buyer_carts;
CREATE TRIGGER update_buyer_carts_updated_at
  BEFORE UPDATE ON public.buyer_carts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_buyer_cart_items_updated_at ON public.buyer_cart_items;
CREATE TRIGGER update_buyer_cart_items_updated_at
  BEFORE UPDATE ON public.buyer_cart_items
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.buyer_carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buyer_cart_items ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.buyer_carts FROM anon;
REVOKE ALL ON public.buyer_cart_items FROM anon;
GRANT SELECT ON public.buyer_carts TO authenticated;
GRANT SELECT ON public.buyer_cart_items TO authenticated;
GRANT ALL ON public.buyer_carts TO service_role;
GRANT ALL ON public.buyer_cart_items TO service_role;

-- Leitura: lojista dono do carrinho ou equipe da propria distribuidora.
CREATE POLICY "b2b_lojista_le_o_proprio_carrinho"
  ON public.buyer_carts FOR SELECT TO authenticated
  USING (customer_profile_id = public.b2b_current_customer_profile());

CREATE POLICY "b2b_distribuidora_le_carrinhos_da_propria_empresa"
  ON public.buyer_carts FOR SELECT TO authenticated
  USING (public.b2b_is_distributor_member(company_id));

CREATE POLICY "b2b_itens_leem_se_do_carrinho_permitido"
  ON public.buyer_cart_items FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
        FROM public.buyer_carts c
       WHERE c.id = cart_id
         AND (
           c.customer_profile_id = public.b2b_current_customer_profile()
           OR public.b2b_is_distributor_member(c.company_id)
         )
    )
  );

-- -----------------------------------------------------------------------------
-- Operacoes de carrinho (sempre no backend, sempre com vinculo aprovado).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_require_approved_relationship(p_company_id uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao necessaria.' USING ERRCODE = '42501';
  END IF;

  v_profile := public.b2b_current_customer_profile();
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Perfil de lojista nao encontrado.' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.distributor_customers dc
     WHERE dc.company_id = p_company_id
       AND dc.customer_id = v_profile
       AND dc.status = 'approved'
  ) THEN
    RAISE EXCEPTION 'Acesso nao autorizado a esta distribuidora.' USING ERRCODE = '42501';
  END IF;

  RETURN v_profile;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_require_approved_relationship(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_require_approved_relationship(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.b2b_cart_get(p_company_id uuid)
RETURNS TABLE (
  cart_id uuid,
  product_id uuid,
  name text,
  sku text,
  stock numeric,
  quantity integer,
  price numeric,
  effective_price numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile uuid;
  v_cart    uuid;
BEGIN
  v_profile := public.b2b_require_approved_relationship(p_company_id);

  SELECT c.id INTO v_cart
    FROM public.buyer_carts c
   WHERE c.company_id = p_company_id
     AND c.customer_profile_id = v_profile
     AND c.status = 'open'
   LIMIT 1;

  IF v_cart IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT v_cart,
         p.id,
         p.name,
         p.sku,
         p.stock,
         ci.quantity,
         p.price,
         public.b2b_effective_price(p_company_id, v_profile, p.id)
    FROM public.buyer_cart_items ci
    JOIN public.products p ON p.id = ci.product_id
   WHERE ci.cart_id = v_cart
     AND p.company_id = p_company_id
     AND p.hidden = false;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_cart_get(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_cart_get(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.b2b_cart_add_item(
  p_company_id uuid,
  p_product_id uuid,
  p_quantity integer
)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile uuid;
  v_cart    uuid;
BEGIN
  v_profile := public.b2b_require_approved_relationship(p_company_id);

  IF p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 100000 THEN
    RAISE EXCEPTION 'Quantidade invalida.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.products p
     WHERE p.id = p_product_id
       AND p.company_id = p_company_id
       AND p.hidden = false
  ) THEN
    RAISE EXCEPTION 'Produto indisponivel nesta distribuidora.' USING ERRCODE = '22023';
  END IF;

  SELECT c.id INTO v_cart
    FROM public.buyer_carts c
   WHERE c.company_id = p_company_id
     AND c.customer_profile_id = v_profile
     AND c.status = 'open'
   LIMIT 1;

  IF v_cart IS NULL THEN
    INSERT INTO public.buyer_carts (company_id, customer_profile_id)
    VALUES (p_company_id, v_profile)
    RETURNING id INTO v_cart;
  END IF;

  INSERT INTO public.buyer_cart_items (cart_id, company_id, product_id, quantity)
  VALUES (v_cart, p_company_id, p_product_id, p_quantity)
  ON CONFLICT (cart_id, product_id)
  DO UPDATE SET quantity = public.buyer_cart_items.quantity + EXCLUDED.quantity,
                updated_at = now();

  RETURN v_cart;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_cart_add_item(uuid, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_cart_add_item(uuid, uuid, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.b2b_cart_set_item_qty(
  p_company_id uuid,
  p_product_id uuid,
  p_quantity integer
)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile uuid;
  v_cart    uuid;
BEGIN
  v_profile := public.b2b_require_approved_relationship(p_company_id);

  IF p_quantity IS NULL OR p_quantity < 0 OR p_quantity > 100000 THEN
    RAISE EXCEPTION 'Quantidade invalida.' USING ERRCODE = '22023';
  END IF;

  SELECT c.id INTO v_cart
    FROM public.buyer_carts c
   WHERE c.company_id = p_company_id
     AND c.customer_profile_id = v_profile
     AND c.status = 'open'
   LIMIT 1;

  IF v_cart IS NULL THEN
    RETURN false;
  END IF;

  IF p_quantity = 0 THEN
    DELETE FROM public.buyer_cart_items
     WHERE cart_id = v_cart AND product_id = p_product_id;
    RETURN true;
  END IF;

  UPDATE public.buyer_cart_items
     SET quantity = p_quantity,
         updated_at = now()
   WHERE cart_id = v_cart
     AND product_id = p_product_id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_cart_set_item_qty(uuid, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_cart_set_item_qty(uuid, uuid, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.b2b_cart_remove_item(
  p_company_id uuid,
  p_product_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile uuid;
  v_cart    uuid;
BEGIN
  v_profile := public.b2b_require_approved_relationship(p_company_id);

  SELECT c.id INTO v_cart
    FROM public.buyer_carts c
   WHERE c.company_id = p_company_id
     AND c.customer_profile_id = v_profile
     AND c.status = 'open'
   LIMIT 1;

  IF v_cart IS NULL THEN
    RETURN false;
  END IF;

  DELETE FROM public.buyer_cart_items
   WHERE cart_id = v_cart
     AND product_id = p_product_id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_cart_remove_item(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_cart_remove_item(uuid, uuid) TO authenticated, service_role;

COMMENT ON TABLE public.buyer_carts IS 'Carrinho do portal B2B: um carrinho aberto por lojista e distribuidora.';
COMMENT ON TABLE public.buyer_cart_items IS 'Itens do carrinho B2B. Preco resolvido no backend, nunca enviado pelo navegador.';
