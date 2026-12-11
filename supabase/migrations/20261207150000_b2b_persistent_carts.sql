-- =============================================================================
-- ETAPA 5 — CARRINHOS PERSISTENTES E INDEPENDENTES POR DISTRIBUIDORA
-- =============================================================================
-- O carrinho do lojista vive no Supabase (tabelas `buyer_carts` /
-- `buyer_cart_items`, criadas na Etapa 3) e é identificado por:
--     (perfil global do lojista) x (distribuidora) x (vínculo aprovado)
--
-- O que esta migration acrescenta:
--   1) `buyer_cart_orders` — registro da conversão do carrinho em pedido.
--      Garante idempotência: a MESMA finalização nunca cria dois pedidos.
--   2) `b2b_next_quote_number` — numeração de pedido serializada por
--      distribuidora (evita números duplicados em finalizações simultâneas).
--   3) `b2b_cart_get` (substituída) — devolve imagem, estoque, preço unitário
--      e total da linha, calculados no BACKEND.
--   4) `b2b_cart_count` — contador de itens do carrinho (badge do ícone).
--   5) `b2b_cart_add_item` / `b2b_cart_set_item_qty` / `b2b_cart_remove_item`
--      (substituídas) — validam estoque e produto ativo a cada operação.
--   6) `b2b_create_order` (substituída) — finalização transacional: trava o
--      carrinho, revalida preço/estoque/produto, grava o pedido com os valores
--      CONFIRMADOS pelo servidor, marca o carrinho como convertido, cria um
--      novo carrinho vazio e é idempotente (repetir devolve o mesmo pedido).
--
-- Regras garantidas pelo banco:
--   - O lojista só enxerga o próprio carrinho (perfil global derivado de
--     auth.uid()); a distribuidora só enxerga o carrinho da PRÓPRIA empresa.
--   - Toda operação exige vínculo comercial APROVADO na distribuidora.
--   - Os preços NUNCA trafegam do navegador: são resolvidos no servidor.
--   - Nenhuma operação de carrinho altera o carrinho de outra distribuidora.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Registro de conversão (idempotência da finalização)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.buyer_cart_orders (
  cart_id uuid PRIMARY KEY REFERENCES public.buyer_carts(id) ON DELETE CASCADE,
  quote_id uuid NOT NULL UNIQUE REFERENCES public.quotes(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  customer_profile_id uuid NOT NULL REFERENCES public.customer_profiles(id) ON DELETE CASCADE,
  total numeric NOT NULL DEFAULT 0,
  item_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_buyer_cart_orders_profile
  ON public.buyer_cart_orders (customer_profile_id, company_id);

ALTER TABLE public.buyer_cart_orders ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.buyer_cart_orders FROM anon;
GRANT SELECT ON public.buyer_cart_orders TO authenticated;
GRANT ALL ON public.buyer_cart_orders TO service_role;

DROP POLICY IF EXISTS "b2b_lojista_le_as_proprias_conversoes" ON public.buyer_cart_orders;
CREATE POLICY "b2b_lojista_le_as_proprias_conversoes"
  ON public.buyer_cart_orders FOR SELECT TO authenticated
  USING (customer_profile_id = public.b2b_current_customer_profile());

DROP POLICY IF EXISTS "b2b_distribuidora_le_as_conversoes_da_propria_empresa" ON public.buyer_cart_orders;
CREATE POLICY "b2b_distribuidora_le_as_conversoes_da_propria_empresa"
  ON public.buyer_cart_orders FOR SELECT TO authenticated
  USING (public.b2b_is_distributor_member(company_id));

COMMENT ON TABLE public.buyer_cart_orders IS
  'Conversão do carrinho em pedido: uma linha por carrinho (idempotência da finalização).';

-- -----------------------------------------------------------------------------
-- 2) Numeração do pedido serializada por distribuidora
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_next_quote_number(p_company_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_number integer;
BEGIN
  -- Trava a distribuidora: serializa a numeração (finalizações simultâneas).
  PERFORM 1 FROM public.companies WHERE id = p_company_id FOR UPDATE;

  SELECT COALESCE(MAX(q.number), 0) + 1 INTO v_number
    FROM public.quotes q
   WHERE q.company_id = p_company_id;

  RETURN v_number;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_next_quote_number(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_next_quote_number(uuid) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3) Validação de disponibilidade do produto (ativo, pertence à distribuidora,
--    estoque suficiente). Usada ao adicionar/alterar e na finalização.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_cart_assert_available(
  p_company_id uuid,
  p_product_id uuid,
  p_quantity integer
)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name  text;
  v_stock numeric;
  v_hidden boolean;
BEGIN
  SELECT p.name, p.stock, p.hidden
    INTO v_name, v_stock, v_hidden
    FROM public.products p
   WHERE p.id = p_product_id
     AND p.company_id = p_company_id;

  IF NOT FOUND OR v_hidden THEN
    RAISE EXCEPTION 'Produto indisponivel nesta distribuidora.' USING ERRCODE = '22023';
  END IF;

  -- Estoque desconhecido (NULL) nao bloqueia: a distribuidora controla o saldo.
  IF v_stock IS NOT NULL AND v_stock < p_quantity THEN
    RAISE EXCEPTION 'Estoque insuficiente para % (disponivel: %, solicitado: %).',
      v_name, v_stock, p_quantity USING ERRCODE = '22023';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_cart_assert_available(uuid, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_cart_assert_available(uuid, uuid, integer) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4) Leitura do carrinho (substitui a versão da Etapa 3, que não trazia
--    imagem, estoque, preço unitário nem total da linha).
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.b2b_cart_get(uuid);

CREATE OR REPLACE FUNCTION public.b2b_cart_get(p_company_id uuid)
RETURNS TABLE (
  cart_id uuid,
  product_id uuid,
  name text,
  sku text,
  image_url text,
  stock numeric,
  hidden boolean,
  quantity integer,
  unit_price numeric,
  line_total numeric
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
  WITH itens AS (
    SELECT ci.product_id,
           ci.quantity,
           p.name,
           p.sku,
           p.image_url,
           p.stock,
           p.hidden
      FROM public.buyer_cart_items ci
      JOIN public.products p ON p.id = ci.product_id
     WHERE ci.cart_id = v_cart
       AND p.company_id = p_company_id
  )
  SELECT v_cart,
         i.product_id,
         i.name,
         i.sku,
         i.image_url,
         i.stock,
         i.hidden,
         i.quantity,
         public.b2b_effective_price(p_company_id, v_profile, i.product_id),
         round(public.b2b_effective_price(p_company_id, v_profile, i.product_id) * i.quantity, 2)
    FROM itens i
   ORDER BY i.product_id;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_cart_get(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_cart_get(uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_cart_get(uuid) IS
  'Carrinho aberto do lojista na distribuidora, com preco unitario e total da linha calculados no servidor.';

-- -----------------------------------------------------------------------------
-- 5) Contador de itens (badge do icone de carrinho)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_cart_count(p_company_id uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile uuid;
  v_total   integer := 0;
BEGIN
  v_profile := public.b2b_require_approved_relationship(p_company_id);

  SELECT COALESCE(SUM(ci.quantity), 0)::integer INTO v_total
    FROM public.buyer_cart_items ci
    JOIN public.buyer_carts c ON c.id = ci.cart_id
   WHERE c.company_id = p_company_id
     AND c.customer_profile_id = v_profile
     AND c.status = 'open';

  RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_cart_count(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_cart_count(uuid) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 6) Operacoes do carrinho (substituidas: validam estoque e produto ativo)
-- -----------------------------------------------------------------------------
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
  v_qty     integer := 0;
BEGIN
  v_profile := public.b2b_require_approved_relationship(p_company_id);

  IF p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 100000 THEN
    RAISE EXCEPTION 'Quantidade invalida.' USING ERRCODE = '22023';
  END IF;

  PERFORM public.b2b_cart_assert_available(p_company_id, p_product_id, p_quantity);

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

  SELECT ci.quantity INTO v_qty
    FROM public.buyer_cart_items ci
   WHERE ci.cart_id = v_cart
     AND ci.product_id = p_product_id;

  -- A quantidade final tambem respeita o estoque.
  PERFORM public.b2b_cart_assert_available(p_company_id, p_product_id, COALESCE(v_qty, 0) + p_quantity);

  INSERT INTO public.buyer_cart_items (cart_id, company_id, product_id, quantity)
  VALUES (v_cart, p_company_id, p_product_id, p_quantity)
  ON CONFLICT (cart_id, product_id)
  DO UPDATE SET quantity = public.buyer_cart_items.quantity + EXCLUDED.quantity,
                updated_at = now();

  UPDATE public.buyer_carts SET updated_at = now() WHERE id = v_cart;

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
    UPDATE public.buyer_carts SET updated_at = now() WHERE id = v_cart;
    RETURN true;
  END IF;

  PERFORM public.b2b_cart_assert_available(p_company_id, p_product_id, p_quantity);

  UPDATE public.buyer_cart_items
     SET quantity = p_quantity,
         updated_at = now()
   WHERE cart_id = v_cart
     AND product_id = p_product_id;

  UPDATE public.buyer_carts SET updated_at = now() WHERE id = v_cart;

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

  UPDATE public.buyer_carts SET updated_at = now() WHERE id = v_cart;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_cart_remove_item(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_cart_remove_item(uuid, uuid) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 7) Finalizacao: carrinho -> pedido (transacional e idempotente)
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
  v_profile uuid;
  v_customer uuid;
  v_name    text;
  v_cart    uuid;
  v_quote   uuid;
  v_number  integer;
  v_total   numeric := 0;
  v_count   integer := 0;
  r         record;
BEGIN
  -- Exige lojista autenticado COM vinculo aprovado na distribuidora.
  v_profile := public.b2b_require_approved_relationship(p_company_id);

  -- Trava o carrinho aberto: duas finalizacoes simultaneas nao criam
  -- dois pedidos (a segunda espera o lock e cai na idempotencia).
  SELECT c.id INTO v_cart
    FROM public.buyer_carts c
   WHERE c.company_id = p_company_id
     AND c.customer_profile_id = v_profile
     AND c.status = 'open'
   LIMIT 1
   FOR UPDATE;

  IF v_cart IS NULL THEN
    -- Idempotencia: o carrinho pode ja ter sido convertido — devolve o
    -- MESMO pedido em vez de criar outro.
    SELECT co.quote_id, co.total, co.item_count
      INTO v_quote, v_total, v_count
      FROM public.buyer_cart_orders co
     WHERE co.company_id = p_company_id
       AND co.customer_profile_id = v_profile
     ORDER BY co.created_at DESC
     LIMIT 1;

    IF v_quote IS NOT NULL THEN
      SELECT q.number INTO v_number FROM public.quotes q WHERE q.id = v_quote;
      RETURN QUERY SELECT v_quote, v_number, v_total, v_count;
      RETURN;
    END IF;

    RAISE EXCEPTION 'Carrinho vazio.' USING ERRCODE = '22023';
  END IF;

  -- O carrinho existe mas esta vazio: pode ser o novo carrinho criado logo
  -- apos uma finalizacao.nesse caso devolve o MESMO pedido (clique repetido).
  IF NOT EXISTS (SELECT 1 FROM public.buyer_cart_items ci WHERE ci.cart_id = v_cart) THEN
    SELECT co.quote_id, co.total, co.item_count
      INTO v_quote, v_total, v_count
      FROM public.buyer_cart_orders co
     WHERE co.company_id = p_company_id
       AND co.customer_profile_id = v_profile
     ORDER BY co.created_at DESC
     LIMIT 1;

    IF v_quote IS NOT NULL THEN
      SELECT q.number INTO v_number FROM public.quotes q WHERE q.id = v_quote;
      RETURN QUERY SELECT v_quote, v_number, v_total, v_count;
      RETURN;
    END IF;

    RAISE EXCEPTION 'Carrinho vazio.' USING ERRCODE = '22023';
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

  -- Sem vinculo comercial (cadastro comercial) ainda reconciliado, usa o
  -- cadastro da propria distribuidora ja associado ao perfil global.
  IF v_customer IS NULL THEN
    SELECT c.id INTO v_customer
      FROM public.customers c
     WHERE c.company_id = p_company_id
       AND c.customer_profile_id = v_profile
     LIMIT 1;
  END IF;

  -- `quotes.customer_id` pode ser NOT NULL no banco existente: nesse caso o
  -- pedido so pode ser emitido com um cadastro comercial vinculado. Falha com
  -- mensagem clara em vez de violacao generica de NOT NULL.
  IF v_customer IS NULL AND EXISTS (
    SELECT 1
      FROM pg_attribute a
     WHERE a.attrelid = 'public.quotes'::regclass
       AND a.attname = 'customer_id'
       AND a.attnotnull
  ) THEN
    RAISE EXCEPTION 'Lojista sem cadastro comercial vinculado nesta distribuidora: o pedido nao pode ser emitido.'
      USING ERRCODE = '22023';
  END IF;

  v_number := public.b2b_next_quote_number(p_company_id);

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

  -- Revalidação final: preço vigente, produto ativo e estoque.
  FOR r IN
    SELECT ci.product_id,
           ci.quantity,
           p.name,
           p.sku,
           p.stock,
           p.hidden,
           public.b2b_effective_price(p_company_id, v_profile, ci.product_id) AS unit_price
      FROM public.buyer_cart_items ci
      JOIN public.products p ON p.id = ci.product_id
     WHERE ci.cart_id = v_cart
       AND p.company_id = p_company_id
     ORDER BY ci.created_at
  LOOP
    IF r.hidden THEN
      RAISE EXCEPTION 'Produto indisponivel para compra: %', r.name USING ERRCODE = '22023';
    END IF;

    IF r.unit_price IS NULL THEN
      RAISE EXCEPTION 'Produto sem preco vigente no momento: %', r.name USING ERRCODE = '22023';
    END IF;

    IF r.stock IS NOT NULL AND r.stock < r.quantity THEN
      RAISE EXCEPTION 'Estoque insuficiente para % (disponivel: %, solicitado: %).',
        r.name, r.stock, r.quantity USING ERRCODE = '22023';
    END IF;

    -- `quote_items.subtotal` pode ser coluna GENERATED (não aceita valor
    -- explícito) ou coluna comum, dependendo do histórico do banco. O insert
    -- é montado dinamicamente para funcionar nos dois casos — o subtotal é
    -- sempre derivado do preço e da quantidade confirmados pelo servidor.
    IF EXISTS (
      SELECT 1
        FROM pg_attribute a
       WHERE a.attrelid = 'public.quote_items'::regclass
         AND a.attname = 'subtotal'
         AND a.attgenerated <> ''
    ) THEN
      EXECUTE 'INSERT INTO public.quote_items (quote_id, product_id, product_name, product_sku, quantity, price)
               VALUES ($1, $2, $3, $4, $5, $6)'
        USING v_quote, r.product_id, r.name, r.sku, r.quantity, r.unit_price;
    ELSE
      INSERT INTO public.quote_items (quote_id, product_id, product_name, product_sku, quantity, price, subtotal)
      VALUES (v_quote, r.product_id, r.name, r.sku, r.quantity, r.unit_price, round(r.unit_price * r.quantity, 2));
    END IF;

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

  -- Registro da conversao (uma linha por carrinho: trava de idempotencia).
  INSERT INTO public.buyer_cart_orders (
    cart_id, quote_id, company_id, customer_profile_id, total, item_count
  )
  VALUES (v_cart, v_quote, p_company_id, v_profile, v_total, v_count)
  ON CONFLICT (cart_id) DO NOTHING;

  -- Carrinho convertido.
  UPDATE public.buyer_carts
     SET status = 'converted',
         updated_at = now()
   WHERE id = v_cart;

  -- Novo carrinho vazio para a proxima compra (o indice unico garante 1 aberto).
  INSERT INTO public.buyer_carts (company_id, customer_profile_id)
  SELECT p_company_id, v_profile
   WHERE NOT EXISTS (
     SELECT 1 FROM public.buyer_carts c2
      WHERE c2.company_id = p_company_id
        AND c2.customer_profile_id = v_profile
        AND c2.status = 'open'
   );

  RETURN QUERY SELECT v_quote, v_number, v_total, v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_create_order(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_create_order(uuid, text) TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_create_order(uuid, text) IS
  'Converte o carrinho do lojista aprovado em pedido: transacional, com preco/estoque revalidados no servidor e idempotente (repetir devolve o mesmo pedido).';
