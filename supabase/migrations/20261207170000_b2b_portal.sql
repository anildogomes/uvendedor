-- =====================================================================
-- PORTAL B2B MULTIDISTRIBUIDORA — ETAPA 7
-- Interface do portal do lojista: agregacao de relacionamento, carrinhos
-- por distribuidora, resumo de compras e cadastro global seguro.
-- =====================================================================
--
-- OBJETIVO
--   Um unico conjunto de RPCs (SECURITY DEFINER) que responde a tudo que
--   a interface do portal do lojista precisa:
--     - `b2b_my_relationships()`  -> "Minhas Distribuidoras" (aprovadas,
--                                    pendentes, rejeitadas, bloqueadas);
--     - `b2b_my_carts()`          -> "Meus Carrinhos" (um por distribuidora);
--     - `b2b_my_summary()`        -> home (resumo das compras);
--     - `b2b_my_profile()`        -> "Meu Cadastro" (leitura);
--     - `b2b_update_my_profile()` -> "Meu Cadastro" (atualizacao).
--
-- DECISOES ESTRUTURAIS
--   1. Nenhuma tabela nova: o portal le `distributor_customers`,
--      `buyer_carts`, `buyer_cart_items`, `quotes` e `customer_profiles`.
--      Nenhum mecanismo de alerta, carrinho ou pedido e duplicado.
--   2. Toda leitura e filtrada pelo perfil GLOBAL do autenticado
--      (`b2b_current_customer_profile()`), derivado de `auth.uid()`.
--      O navegador nunca envia o id do perfil.
--   3. Preco protegido nunca trafega em funcao aberta: o total do carrinho
--      e calculado NO BANCO, chamando `b2b_effective_price` (executavel
--      apenas pelo owner / service_role) de dentro da funcao SECURITY
--      DEFINER. O lojista so ve o total do PROPRIO carrinho e somente
--      quando o vinculo esta APROVADO.
--   4. `b2b_update_my_profile` grava SOMENTE os campos cadastrais globais
--      (name, company_name, phone, document, customer_type). `status`,
--      `email` e `user_id` NUNCA podem ser alterados pelo lojista — o
--      `REVOKE UPDATE` + `GRANT UPDATE (colunas)` abaixo fecha a brecha
--      da policy de UPDATE (que era de LINHA, nao de coluna).
--   5. Nenhuma linha e apagada ou alterada por esta migration.
--
-- IDEMPOTENCIA
--   Pode ser reexecutada com seguranca (`CREATE OR REPLACE` / `GRANT`).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) "Minhas Distribuidoras" (relacionamentos do lojista)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_my_relationships()
RETURNS TABLE (
  company_id       uuid,
  name             text,
  slug             text,
  logo_url         text,
  primary_color    text,
  store_enabled    boolean,
  status           text,
  requested_at     timestamptz,
  decided_at       timestamptz,
  decision_reason  text,
  can_request      boolean,
  order_count      bigint,
  cart_item_count  integer,
  cart_total       numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_profile uuid;
  v_profile_status text;
BEGIN
  v_profile := public.b2b_current_customer_profile();
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Perfil de lojista nao encontrado.' USING ERRCODE = '42501';
  END IF;

  SELECT cp.status INTO v_profile_status
    FROM public.customer_profiles cp
   WHERE cp.id = v_profile;

  RETURN QUERY
  WITH links AS (
    SELECT dc.company_id,
           dc.status,
           dc.requested_at,
           dc.approved_at,
           dc.rejected_at,
           dc.blocked_at,
           dc.decision_reason
      FROM public.distributor_customers dc
     WHERE dc.customer_id = v_profile
  ),
  orders AS (
    SELECT q.company_id, count(*)::bigint AS order_count
      FROM public.quotes q
     WHERE q.buyer_customer_profile_id = v_profile
       AND q.origin = 'B2B'
       AND q.deleted_at IS NULL
     GROUP BY q.company_id
  ),
  carts AS (
    SELECT bc.company_id,
           bc.id AS cart_id,
           count(bci.id)::integer AS item_count,
           COALESCE(sum(bci.quantity), 0)::numeric AS quantity_total,
           COALESCE(
             sum(bci.quantity * COALESCE(
               public.b2b_effective_price(bc.company_id, v_profile, bci.product_id), 0
             )),
             0
           )::numeric AS total
      FROM public.buyer_carts bc
      LEFT JOIN public.buyer_cart_items bci ON bci.cart_id = bc.id
     WHERE bc.customer_profile_id = v_profile
       AND bc.status = 'open'
     GROUP BY bc.company_id, bc.id
  )
  SELECT l.company_id,
         c.name,
         c.slug,
         c.logo_url,
         c.primary_color,
         COALESCE(c.store_enabled, false),
         l.status::text,
         l.requested_at,
         COALESCE(l.approved_at, l.rejected_at, l.blocked_at),
         l.decision_reason,
         -- Regra de solicitacao (mesma da loja virtual): so quem esta
         -- REJEITADO pode tentar de novo (e a distribuidora precisa
         -- aceitar novas solicitacoes).
         (public.b2b_company_accepts_access_requests(l.company_id)
           AND COALESCE(v_profile_status, 'active') <> 'blocked'
           AND l.status = 'rejected'),
         COALESCE(o.order_count, 0),
         COALESCE(ct.item_count, 0),
         -- Total do carrinho so e exposto com vinculo APROVADO.
         CASE WHEN l.status = 'approved' THEN COALESCE(ct.total, 0) ELSE 0 END
    FROM links l
    JOIN public.companies c ON c.id = l.company_id
    LEFT JOIN orders o ON o.company_id = l.company_id
    LEFT JOIN carts ct ON ct.company_id = l.company_id
   ORDER BY c.name;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_my_relationships() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_my_relationships() TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_my_relationships() IS
  'Relacionamentos do lojista autenticado (aprovado/pendente/rejeitado/bloqueado) com contagem de pedidos e de itens no carrinho. Filtro sempre pelo perfil global de auth.uid().';

-- ---------------------------------------------------------------------
-- 2) "Meus Carrinhos" (um carrinho aberto por distribuidora)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_my_carts()
RETURNS TABLE (
  company_id      uuid,
  name            text,
  slug            text,
  logo_url        text,
  primary_color   text,
  cart_id         uuid,
  item_count      integer,
  quantity_total  numeric,
  total           numeric,
  updated_at      timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_profile uuid;
BEGIN
  v_profile := public.b2b_current_customer_profile();
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Perfil de lojista nao encontrado.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT bc.company_id,
         c.name,
         c.slug,
         c.logo_url,
         c.primary_color,
         bc.id,
         count(bci.id)::integer,
         COALESCE(sum(bci.quantity), 0)::numeric,
         COALESCE(
           sum(bci.quantity * COALESCE(
             public.b2b_effective_price(bc.company_id, v_profile, bci.product_id), 0
           )),
           0
         )::numeric,
         bc.updated_at
    FROM public.buyer_carts bc
    JOIN public.companies c ON c.id = bc.company_id
    LEFT JOIN public.buyer_cart_items bci ON bci.cart_id = bc.id
   WHERE bc.customer_profile_id = v_profile
     AND bc.status = 'open'
     AND EXISTS (
       SELECT 1
         FROM public.distributor_customers dc
        WHERE dc.company_id = bc.company_id
          AND dc.customer_id = v_profile
          AND dc.status = 'approved'
     )
   GROUP BY bc.company_id, c.name, c.slug, c.logo_url, c.primary_color, bc.id, bc.updated_at
   ORDER BY c.name;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_my_carts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_my_carts() TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_my_carts() IS
  'Carrinhos abertos do lojista autenticado, um por distribuidora, com itens, quantidades e total calculado no servidor (preco protegido nunca trafega do navegador).';

-- ---------------------------------------------------------------------
-- 3) Resumo do portal (home do lojista)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_my_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_profile uuid;
  v_result  jsonb;
BEGIN
  v_profile := public.b2b_current_customer_profile();
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Perfil de lojista nao encontrado.' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'distributors', jsonb_build_object(
      'approved', (
        SELECT count(*)::integer FROM public.distributor_customers dc
         WHERE dc.customer_id = v_profile AND dc.status = 'approved'),
      'pending', (
        SELECT count(*)::integer FROM public.distributor_customers dc
         WHERE dc.customer_id = v_profile AND dc.status = 'pending'),
      'rejected', (
        SELECT count(*)::integer FROM public.distributor_customers dc
         WHERE dc.customer_id = v_profile AND dc.status = 'rejected'),
      'blocked', (
        SELECT count(*)::integer FROM public.distributor_customers dc
         WHERE dc.customer_id = v_profile AND dc.status = 'blocked'),
      'total', (
        SELECT count(*)::integer FROM public.distributor_customers dc
         WHERE dc.customer_id = v_profile)
    ),
    'carts', jsonb_build_object(
      'count', (
        SELECT count(*)::integer FROM public.buyer_carts bc
         WHERE bc.customer_profile_id = v_profile AND bc.status = 'open'
           AND EXISTS (
             SELECT 1 FROM public.distributor_customers dc
              WHERE dc.company_id = bc.company_id
                AND dc.customer_id = v_profile
                AND dc.status = 'approved'
           )),
      'items', (
        SELECT COALESCE(sum(bci.quantity), 0)::numeric
          FROM public.buyer_cart_items bci
          JOIN public.buyer_carts bc ON bc.id = bci.cart_id
         WHERE bc.customer_profile_id = v_profile AND bc.status = 'open'
           AND EXISTS (
             SELECT 1 FROM public.distributor_customers dc
              WHERE dc.company_id = bc.company_id
                AND dc.customer_id = v_profile
                AND dc.status = 'approved'
           )),
      'total', (
        SELECT COALESCE(sum(bci.quantity * COALESCE(
                 public.b2b_effective_price(bc.company_id, v_profile, bci.product_id), 0)), 0)::numeric
          FROM public.buyer_cart_items bci
          JOIN public.buyer_carts bc ON bc.id = bci.cart_id
         WHERE bc.customer_profile_id = v_profile
           AND bc.status = 'open'
           AND EXISTS (
             SELECT 1 FROM public.distributor_customers dc
              WHERE dc.company_id = bc.company_id
                AND dc.customer_id = v_profile
                AND dc.status = 'approved'
           ))
    ),
    'orders', jsonb_build_object(
      'total', (
        SELECT count(*)::integer FROM public.quotes q
         WHERE q.buyer_customer_profile_id = v_profile
           AND q.origin = 'B2B' AND q.deleted_at IS NULL),
      'in_progress', (
        SELECT count(*)::integer FROM public.quotes q
         WHERE q.buyer_customer_profile_id = v_profile
           AND q.origin = 'B2B' AND q.deleted_at IS NULL
           AND q.status NOT IN ('COMPLETED', 'CANCELED')),
      'completed', (
        SELECT count(*)::integer FROM public.quotes q
         WHERE q.buyer_customer_profile_id = v_profile
           AND q.origin = 'B2B' AND q.deleted_at IS NULL
           AND q.status = 'COMPLETED'),
      'canceled', (
        SELECT count(*)::integer FROM public.quotes q
         WHERE q.buyer_customer_profile_id = v_profile
           AND q.origin = 'B2B' AND q.deleted_at IS NULL
           AND q.status = 'CANCELED'),
      'total_value', (
        SELECT COALESCE(sum(q.total), 0)::numeric FROM public.quotes q
         WHERE q.buyer_customer_profile_id = v_profile
           AND q.origin = 'B2B' AND q.deleted_at IS NULL
           AND q.status <> 'CANCELED'),
      'completed_value', (
        SELECT COALESCE(sum(q.total), 0)::numeric FROM public.quotes q
         WHERE q.buyer_customer_profile_id = v_profile
           AND q.origin = 'B2B' AND q.deleted_at IS NULL
           AND q.status = 'COMPLETED'),
      'last_order_at', (
        SELECT max(q.created_at) FROM public.quotes q
         WHERE q.buyer_customer_profile_id = v_profile
           AND q.origin = 'B2B' AND q.deleted_at IS NULL)
    )
  ) INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_my_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_my_summary() TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_my_summary() IS
  'Resumo do portal do lojista: distribuidoras por status, carrinhos abertos e resumo das compras (quantidades e valores agregados no banco).';

-- ---------------------------------------------------------------------
-- 4) "Meu Cadastro" — leitura do perfil global
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_my_profile()
RETURNS TABLE (
  id             uuid,
  email          text,
  name           text,
  company_name   text,
  phone          text,
  document       text,
  customer_type  text,
  status         text,
  created_at     timestamptz,
  updated_at     timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_profile uuid;
BEGIN
  -- Cria o perfil global uma unica vez, se ainda nao existir
  -- (idempotente por `customer_profiles.user_id`).
  v_profile := public.b2b_ensure_customer_profile();

  RETURN QUERY
  SELECT cp.id,
         cp.email,
         cp.name,
         cp.company_name,
         cp.phone,
         cp.document,
         cp.customer_type,
         cp.status,
         cp.created_at,
         cp.updated_at
    FROM public.customer_profiles cp
   WHERE cp.id = v_profile;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_my_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_my_profile() TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_my_profile() IS
  'Cadastro global do lojista autenticado (leitura). Cria o perfil uma unica vez, se ainda nao existir.';

-- ---------------------------------------------------------------------
-- 5) "Meu Cadastro" — atualizacao segura (somente campos permitidos)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_update_my_profile(
  p_name          text,
  p_company_name  text DEFAULT NULL,
  p_phone         text DEFAULT NULL,
  p_document      text DEFAULT NULL,
  p_customer_type text DEFAULT NULL
)
RETURNS TABLE (
  id             uuid,
  email          text,
  name           text,
  company_name   text,
  phone          text,
  document       text,
  customer_type  text,
  status         text,
  created_at     timestamptz,
  updated_at     timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_profile uuid;
  v_name    text;
  v_type    text;
BEGIN
  v_profile := public.b2b_ensure_customer_profile();

  v_name := NULLIF(btrim(COALESCE(p_name, '')), '');
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'Informe o nome do responsavel pela compra.'
      USING ERRCODE = '22023';
  END IF;

  v_type := NULLIF(upper(btrim(COALESCE(p_customer_type, ''))), '');
  IF v_type IS NOT NULL AND v_type NOT IN ('PF', 'PJ') THEN
    RAISE EXCEPTION 'Tipo de cliente invalido. Use PF ou PJ.'
      USING ERRCODE = '22023';
  END IF;

  -- Atualiza SOMENTE os campos cadastrais globais. `status`, `email` e
  -- `user_id` nao sao tocados (decisao da distribuidora / identidade).
  UPDATE public.customer_profiles
     SET name          = v_name,
         company_name  = NULLIF(btrim(COALESCE(p_company_name, '')), ''),
         phone         = NULLIF(btrim(COALESCE(p_phone, '')), ''),
         document      = NULLIF(btrim(COALESCE(p_document, '')), ''),
         -- `customer_type` so e reescrito quando informado (PF/PJ valido);
         -- quando omitido, o valor cadastrado e PRESERVADO.
         customer_type = COALESCE(v_type, customer_type),
         updated_at    = now()
   WHERE id = v_profile;

  RETURN QUERY
  SELECT cp.id,
         cp.email,
         cp.name,
         cp.company_name,
         cp.phone,
         cp.document,
         cp.customer_type,
         cp.status,
         cp.created_at,
         cp.updated_at
    FROM public.customer_profiles cp
   WHERE cp.id = v_profile;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_update_my_profile(text, text, text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_update_my_profile(text, text, text, text, text)
  TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_update_my_profile(text, text, text, text, text) IS
  'Atualiza o cadastro global do lojista (nome, razao social, telefone, documento, PF/PJ). Nao permite alterar status, e-mail ou user_id.';

-- ---------------------------------------------------------------------
-- 6) Endurecimento: UPDATE por COLUNA no cadastro global
-- ---------------------------------------------------------------------
-- A policy de UPDATE de `customer_profiles` e de LINHA: sem esta troca, o
-- lojista poderia alterar `status` (blocked -> active), `email` e `user_id`
-- com um update direto na tabela. O UPDATE passa a ser de COLUNAS: apenas
-- os campos cadastrais globais.
REVOKE UPDATE ON public.customer_profiles FROM authenticated;
GRANT UPDATE (name, company_name, phone, document, customer_type)
  ON public.customer_profiles TO authenticated;

COMMENT ON COLUMN public.customer_profiles.status IS
  'Status global do lojista (active/blocked). Alteracao restrita ao service_role: o lojista atualiza o cadastro via b2b_update_my_profile.';

-- ---------------------------------------------------------------------
-- 7) Permissoes finais
-- ---------------------------------------------------------------------
REVOKE ALL ON public.customer_profiles FROM anon;
GRANT SELECT, INSERT ON public.customer_profiles TO authenticated;
GRANT ALL ON public.customer_profiles TO service_role;
