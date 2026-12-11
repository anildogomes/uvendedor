-- =============================================================================
-- ETAPA 3 (5/5) — Seguranca, RLS e isolamento comercial multdistribuidora
-- Endurecimento: preco protegido, politica de demanda e catalogo publico.
--
-- Correcoes aplicadas aqui:
--   1) public.b2b_effective_price deixa de ser executavel pelo lojista com
--      um perfil ARBITRARIO (o parametro p_customer_profile_id vinha do
--      navegador). Agora somente o service_role pode chamar essa funcao.
--      O lojista autenticado usa public.b2b_effective_price_for_current,
--      que deriva o perfil de auth.uid() e exige vinculo aprovado.
--   2) A politica "Anyone can register a demand" (WITH CHECK true) permitia
--      que qualquer visitante gravasse demandas com empresa/produto
--      arbitrarios. Ela e removida e substituida por uma politica validada.
--   3) O catalogo publico passa a expor SOMENTE dados publicos do produto
--      (sem internal_code, resale_margin, source_product_id).
--   4) Sugestao de produto (product_id nulo) volta a ser aceita pelo
--      visitante, com 'suggestion' incluído no dominio de `source`.
--
-- Nenhuma linha de dados e apagada ou alterada.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Preco protegido: o perfil do lojista NUNCA vem do navegador.
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.b2b_effective_price(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.b2b_effective_price(uuid, uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.b2b_effective_price_for_current(
  p_company_id uuid,
  p_product_id uuid
)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao necessaria para consultar o preco protegido.'
      USING ERRCODE = '42501';
  END IF;

  v_profile := public.b2b_current_customer_profile();
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Perfil de lojista nao encontrado para o usuario autenticado.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.b2b_can_view_protected_price(p_company_id) THEN
    RAISE EXCEPTION 'Acesso nao autorizado a esta distribuidora.'
      USING ERRCODE = '42501';
  END IF;

  RETURN public.b2b_effective_price(p_company_id, v_profile, p_product_id);
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_effective_price_for_current(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_effective_price_for_current(uuid, uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_effective_price_for_current(uuid, uuid) IS
  'Preco efetivo do lojista AUTENTICADO. O perfil vem de auth.uid() (nunca do navegador) e exige vinculo aprovado.';

-- -----------------------------------------------------------------------------
-- 2) Catalogo com preco: devolve o preco EFETIVO (negociado) do lojista.
--    A coluna `price` passa a ser o preco que o lojista deve pagar.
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
         public.b2b_effective_price_for_current(p_company_id, p.id),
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

REVOKE ALL ON FUNCTION public.b2b_store_catalog_priced(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_store_catalog_priced(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.b2b_store_prices(
  p_company_id uuid,
  p_product_ids uuid[]
)
RETURNS TABLE (
  product_id uuid,
  name text,
  sku text,
  stock numeric,
  price numeric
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
         public.b2b_effective_price_for_current(p_company_id, p.id)
    FROM public.products p
   WHERE p.company_id = p_company_id
     AND p.hidden = false
     AND p.id = ANY(COALESCE(p_product_ids, ARRAY[]::uuid[]));
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_store_prices(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_store_prices(uuid, uuid[]) TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_store_prices(uuid, uuid[]) IS
  'Precos protegidos (negociados) dos produtos informados. Exige lojista autenticado com vinculo aprovado; nao aceita perfil vindo do navegador.';

-- -----------------------------------------------------------------------------
-- 3) Demanda publica: policy validada (a antiga era "WITH CHECK (true)").
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Anyone can register a demand" ON public.product_demands;

DROP POLICY IF EXISTS "b2b_visitantes_registram_demanda_publica" ON public.product_demands;

CREATE POLICY "b2b_visitantes_registram_demanda_publica"
  ON public.product_demands FOR INSERT TO anon
  WITH CHECK (
    public.b2b_is_public_store(company_id)
    AND (
      product_id IS NULL
      OR EXISTS (
        SELECT 1
          FROM public.products p
         WHERE p.id = product_id
           AND p.company_id = product_demands.company_id
           AND p.hidden = false
      )
    )
    AND (product_id IS NOT NULL OR source = 'suggestion')
  );

-- Sugestao de produto (sem produto vinculado) volta a ser aceita:
-- o dominio de `source` passa a incluir 'suggestion'.
ALTER TABLE public.product_demands
  DROP CONSTRAINT IF EXISTS product_demands_source_check;

ALTER TABLE public.product_demands
  ADD CONSTRAINT product_demands_source_check
  CHECK (source IN ('crm', 'store', 'suggestion')) NOT VALID;

-- -----------------------------------------------------------------------------
-- 4) Catalogo publico: somente dados publicos do produto.
--    Colunas internas (internal_code, resale_margin, source_product_id)
--    deixam de ser expostas ao visitante.
-- -----------------------------------------------------------------------------
DROP VIEW IF EXISTS public.store_catalog_public;

CREATE VIEW public.store_catalog_public AS
SELECT p.id,
       p.company_id,
       p.name,
       p.brand,
       p.category,
       p.description,
       p.sku,
       p.stock,
       CASE WHEN COALESCE(c.show_prices, false) = true THEN p.price ELSE NULL END AS price,
       p.image_url,
       p.image_thumbnail_url
  FROM public.products p
  JOIN public.companies c ON c.id = p.company_id
 WHERE p.hidden = false
   AND COALESCE(c.store_enabled, false) = true
   AND COALESCE(c.access_blocked, false) = false
   AND NOT EXISTS (
         SELECT 1
           FROM public.brand_logos b
          WHERE b.company_id = p.company_id
            AND b.hidden_from_store = true
            AND public.brand_visibility_key(b.brand_name) = public.brand_visibility_key(p.brand)
       );

COMMENT ON VIEW public.store_catalog_public IS
  'Catalogo publico por loja: apenas dados publicos do produto. O preco vem como NULL quando a distribuidora nao publica precos (companies.show_prices = false).';

GRANT SELECT ON public.store_catalog_public TO anon, authenticated;
GRANT ALL ON public.store_catalog_public TO service_role;

-- -----------------------------------------------------------------------------
-- 5) Visitante anonimo: nao le produtos ocultos da loja publica.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "b2b_visitantes_leem_catalogo_publico" ON public.products;

CREATE POLICY "b2b_visitantes_leem_catalogo_publico"
  ON public.products FOR SELECT TO anon
  USING (public.b2b_is_public_store(company_id) AND hidden = false);

-- -----------------------------------------------------------------------------
-- 6) Diagnostico final (NOTICE): politicas ativas nas tabelas exigidas.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_expected text[] := ARRAY[
    'customer_profiles',
    'distributor_customers',
    'distributor_customer_status_history',
    'buyer_carts',
    'buyer_cart_items',
    'orders',
    'order_items'
  ];
  v_table text;
  v_count integer;
BEGIN
  FOREACH v_table IN ARRAY v_expected LOOP
    SELECT count(*) INTO v_count
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = v_table;

    IF v_count = 0 THEN
      RAISE NOTICE '[b2b] ATENCAO: a tabela % esta sem politicas RLS.', v_table;
    ELSE
      RAISE NOTICE '[b2b] % possui % politica(s) RLS.', v_table, v_count;
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'product_demands'
       AND policyname = 'Anyone can register a demand'
  ) THEN
    RAISE NOTICE '[b2b] ATENCAO: a policy permissiva de product_demands ainda existe.';
  END IF;
END $$;
