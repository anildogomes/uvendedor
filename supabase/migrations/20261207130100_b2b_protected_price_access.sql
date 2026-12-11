-- =============================================================================
-- ETAPA 3 (2/4) — Seguranca, RLS e isolamento comercial multdistribuidora
-- Acesso ao preco protegido e criacao de pedido B2B com precos de backend.
--
-- Regras aplicadas:
--   - O lojista e identificado por auth.uid() (perfil global em
--     public.customer_profiles). Nenhum id de cliente enviado pelo navegador
--     e usado como autoridade: o vinculo e lido do banco.
--   - Preco protegido (preco negociado da lista de precos do lojista) so e
--     devolvido para lojista autenticado, com perfil valido e vinculo
--     aprovado na distribuidora. pending/rejected/blocked nao acessam.
--   - Todo preco usado em pedido e calculado no servidor (funcao SECURITY
--     DEFINER); o navegador nunca informa o valor final.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Colunas de vinculo do comprador (apenas acréscimos, sem backfill).
-- -----------------------------------------------------------------------------
ALTER TABLE public.quotes
  ADD COLUMN IF NOT EXISTS buyer_customer_profile_id uuid REFERENCES public.customer_profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_quotes_buyer_profile
  ON public.quotes (buyer_customer_profile_id)
  WHERE buyer_customer_profile_id IS NOT NULL;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS buyer_customer_profile_id uuid REFERENCES public.customer_profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_orders_buyer_profile
  ON public.orders (buyer_customer_profile_id)
  WHERE buyer_customer_profile_id IS NOT NULL;

-- Origem do pedido passa a ser controlada (valores ja existentes: CRM/STORE).
ALTER TABLE public.quotes
  DROP CONSTRAINT IF EXISTS quotes_origin_check;
ALTER TABLE public.quotes
  ADD CONSTRAINT quotes_origin_check CHECK (origin IN ('CRM', 'STORE', 'B2B')) NOT VALID;

-- -----------------------------------------------------------------------------
-- 2) Status do vinculo do lojista com a distribuidora.
--    'none' = usuario sem perfil de lojista ou sem vinculo com a empresa.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_relationship_status(p_company_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile uuid;
  v_status  text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN 'none';
  END IF;

  v_profile := public.b2b_current_customer_profile();
  IF v_profile IS NULL THEN
    RETURN 'none';
  END IF;

  SELECT dc.status::text
    INTO v_status
    FROM public.distributor_customers dc
   WHERE dc.company_id = p_company_id
     AND dc.customer_id = v_profile
   LIMIT 1;

  RETURN COALESCE(v_status, 'none');
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_relationship_status(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_relationship_status(uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_relationship_status(uuid) IS
  'Status do vinculo do lojista autenticado com a distribuidora: none | pending | approved | rejected | blocked.';

-- -----------------------------------------------------------------------------
-- 3) Autorizacao de preco protegido: somente vinculo aprovado.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_can_view_protected_price(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.distributor_customers dc
     WHERE dc.company_id = p_company_id
       AND dc.customer_id = public.b2b_current_customer_profile()
       AND dc.status = 'approved'
  );
$$;

REVOKE ALL ON FUNCTION public.b2b_can_view_protected_price(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_can_view_protected_price(uuid) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4) Preco efetivo do lojista (base + ajuste da lista de precos vinculada).
--    Resolve a lista pelo cadastro comercial vinculado (customers.price_list_id)
--    e, na ausencia dela, pela lista padrao da distribuidora.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_effective_price(
  p_company_id uuid,
  p_customer_profile_id uuid,
  p_product_id uuid
)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH rel AS (
    SELECT dc.linked_customer_id
      FROM public.distributor_customers dc
     WHERE dc.company_id = p_company_id
       AND dc.customer_id = p_customer_profile_id
       AND dc.status = 'approved'
  ), lst AS (
    SELECT pl.adjustment_type, pl.adjustment_percent
      FROM public.price_lists pl
     WHERE pl.id = (
             SELECT c.price_list_id
               FROM public.customers c
               JOIN rel r ON r.linked_customer_id = c.id
              LIMIT 1
           )
        OR pl.id = (
             SELECT pl2.id
               FROM public.price_lists pl2
              WHERE pl2.company_id = p_company_id
                AND pl2.is_default = true
              ORDER BY pl2.created_at
              LIMIT 1
           )
     LIMIT 1
  )
  SELECT CASE
           WHEN l.adjustment_type IS NULL THEN p.price
           WHEN upper(l.adjustment_type) = 'INCREASE'
             THEN round(p.price * (1 + abs(COALESCE(l.adjustment_percent, 0)) / 100), 2)
           ELSE round(p.price * (1 - abs(COALESCE(l.adjustment_percent, 0)) / 100), 2)
         END
    FROM public.products p
    LEFT JOIN lst l ON true
   WHERE p.id = p_product_id
     AND p.company_id = p_company_id;
$$;

REVOKE ALL ON FUNCTION public.b2b_effective_price(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_effective_price(uuid, uuid, uuid) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5) Catalogo com preco protegido: apenas lojista aprovado.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_store_catalog_priced(p_company_id uuid)
RETURNS TABLE (
  id uuid,
  name text,
  brand text,
  category text,
  description text,
  sku text,
  stock numeric,
  price numeric,
  effective_price numeric,
  price_list_id uuid,
  image_url text,
  image_thumbnail_url text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile uuid;
  v_list    uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao necessaria para consultar o catalogo com preco.'
      USING ERRCODE = '42501';
  END IF;

  v_profile := public.b2b_current_customer_profile();
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Perfil de lojista nao encontrado para o usuario autenticado.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.distributor_customers dc
     WHERE dc.company_id = p_company_id
       AND dc.customer_id = v_profile
       AND dc.status = 'approved'
  ) THEN
    RAISE EXCEPTION 'Acesso nao autorizado a esta distribuidora.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(
           (SELECT c.price_list_id
              FROM public.distributor_customers dc
              JOIN public.customers c ON c.id = dc.linked_customer_id
             WHERE dc.company_id = p_company_id
               AND dc.customer_id = v_profile
               AND dc.status = 'approved'
             LIMIT 1),
           (SELECT pl.id
              FROM public.price_lists pl
             WHERE pl.company_id = p_company_id
               AND pl.is_default = true
             ORDER BY pl.created_at
             LIMIT 1)
         )
    INTO v_list;

  RETURN QUERY
  SELECT p.id,
         p.name,
         p.brand,
         p.category,
         p.description,
         p.sku,
         p.stock,
         p.price,
         public.b2b_effective_price(p_company_id, v_profile, p.id),
         v_list,
         p.image_url,
         p.image_thumbnail_url
    FROM public.products p
   WHERE p.company_id = p_company_id
     AND p.hidden = false
     AND NOT EXISTS (
           SELECT 1
             FROM public.brand_logos b
            WHERE b.company_id = p.company_id
              AND b.hidden_from_store = true
              AND public.brand_visibility_key(b.brand_name) = public.brand_visibility_key(p.brand)
         );
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_store_catalog_priced(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_store_catalog_priced(uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_store_catalog_priced(uuid) IS
  'Catalogo da distribuidora com preco protegido. Exige lojista autenticado com vinculo aprovado.';

-- -----------------------------------------------------------------------------
-- 6) Precos pontuais (backend) para os itens do carrinho.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_store_prices(
  p_company_id uuid,
  p_product_ids uuid[]
)
RETURNS TABLE (
  product_id uuid,
  name text,
  sku text,
  stock numeric,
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
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao necessaria para consultar precos protegidos.'
      USING ERRCODE = '42501';
  END IF;

  v_profile := public.b2b_current_customer_profile();
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Perfil de lojista nao encontrado para o usuario autenticado.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.distributor_customers dc
     WHERE dc.company_id = p_company_id
       AND dc.customer_id = v_profile
       AND dc.status = 'approved'
  ) THEN
    RAISE EXCEPTION 'Acesso nao autorizado a esta distribuidora.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT p.id,
         p.name,
         p.sku,
         p.stock,
         p.price,
         public.b2b_effective_price(p_company_id, v_profile, p.id)
    FROM public.products p
   WHERE p.company_id = p_company_id
     AND p.hidden = false
     AND p.id = ANY(COALESCE(p_product_ids, ARRAY[]::uuid[]));
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_store_prices(uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_store_prices(uuid, uuid[]) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 7) Pedido B2B: o preco e calculado no servidor a partir do carrinho do
--    lojista. O navegador nao informa valores.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_create_order(
  p_company_id uuid,
  p_notes text DEFAULT NULL
)
RETURNS TABLE (
  quote_id uuid,
  number integer,
  total numeric,
  item_count integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile   uuid;
  v_customer  uuid;
  v_name      text;
  v_cart      uuid;
  v_quote     uuid;
  v_number    integer;
  v_total     numeric := 0;
  v_count     integer := 0;
  r           record;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao necessaria para criar pedido.'
      USING ERRCODE = '42501';
  END IF;

  v_profile := public.b2b_current_customer_profile();
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Perfil de lojista nao encontrado para o usuario autenticado.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.distributor_customers dc
     WHERE dc.company_id = p_company_id
       AND dc.customer_id = v_profile
       AND dc.status = 'approved'
  ) THEN
    RAISE EXCEPTION 'Acesso nao autorizado para comprar nesta distribuidora.'
      USING ERRCODE = '42501';
  END IF;

  SELECT cp.name INTO v_name
    FROM public.customer_profiles cp
   WHERE cp.id = v_profile;

  SELECT dc.linked_customer_id INTO v_customer
    FROM public.distributor_customers dc
   WHERE dc.company_id = p_company_id
     AND dc.customer_id = v_profile
     AND dc.status = 'approved'
   LIMIT 1;

  SELECT c.id INTO v_cart
    FROM public.buyer_carts c
   WHERE c.company_id = p_company_id
     AND c.customer_profile_id = v_profile
     AND c.status = 'open'
   LIMIT 1;

  IF v_cart IS NULL THEN
    RAISE EXCEPTION 'Carrinho vazio.' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(MAX(q.number), 0) + 1 INTO v_number
    FROM public.quotes q
   WHERE q.company_id = p_company_id;

  INSERT INTO public.quotes (
    company_id,
    customer_id,
    customer_name,
    number,
    status,
    origin,
    total,
    notes,
    buyer_customer_profile_id
  )
  VALUES (
    p_company_id,
    v_customer,
    COALESCE(v_name, 'Cliente B2B'),
    v_number,
    'SENT',
    'B2B',
    0,
    p_notes,
    v_profile
  )
  RETURNING id INTO v_quote;

  FOR r IN
    SELECT ci.product_id,
           ci.quantity,
           p.name,
           p.sku,
           p.stock,
           public.b2b_effective_price(p_company_id, v_profile, ci.product_id) AS unit_price
      FROM public.buyer_cart_items ci
      JOIN public.products p ON p.id = ci.product_id
     WHERE ci.cart_id = v_cart
       AND p.company_id = p_company_id
       AND p.hidden = false
  LOOP
    IF r.unit_price IS NULL THEN
      RAISE EXCEPTION 'Produto indisponivel para compra: %', r.name USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.quote_items (quote_id, product_id, product_name, product_sku, quantity, price, subtotal)
    VALUES (v_quote, r.product_id, r.name, r.sku, r.quantity, r.unit_price, round(r.unit_price * r.quantity, 2));

    v_total := v_total + round(r.unit_price * r.quantity, 2);
    v_count  := v_count + 1;
  END LOOP;

  IF v_count = 0 THEN
    RAISE EXCEPTION 'Carrinho vazio.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.quotes
     SET total = v_total,
         updated_at = now()
   WHERE id = v_quote;

  UPDATE public.buyer_carts
     SET status = 'converted',
         updated_at = now()
   WHERE id = v_cart;

  RETURN QUERY SELECT v_quote, v_number, v_total, v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_create_order(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_create_order(uuid, text) TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_create_order(uuid, text) IS
  'Converte o carrinho do lojista aprovado em pedido, com precos calculados no servidor.';
