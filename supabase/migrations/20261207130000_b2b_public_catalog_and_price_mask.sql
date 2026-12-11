-- =============================================================================
-- ETAPA 3 (1/4) — Seguranca, RLS e isolamento comercial multdistribuidora
-- Catalogo publico x preco protegido + contencao entre distribuidoras.
--
-- Objetivos desta migration:
--   1) Separar "dados publicos do produto" de "preco protegido":
--      o catalogo publico continua visivel (nome, marca, imagem, estoque),
--      mas o preco so e devolvido quando a distribuidora o publica
--      (companies.show_prices = true) ou quando o visitante e um lojista
--      com vinculo aprovado (tratado na migration 20261207130100).
--   2) Impedir exposicao indireta de preco por views: visible_products e
--      crm_categorized_products passam a rodar com security_invoker = true
--      (deixam de ignorar o RLS das tabelas base).
--   3) Remover a leitura anonima da coluna products.price: o preco nunca
--      mais e lido direto da tabela por visitantes.
--   4) Remover privilegios de escrita anonimos em dados comerciais.
--   5) Restringir a leitura de produtos entre empresas: cada distribuidora
--      enxerga os proprios produtos e, no maximo, o catalogo publico
--      publicado de outras lojas.
--
-- Observacoes:
--   - Nenhuma linha de dados e apagada ou alterada.
--   - Nenhuma coluna existente e removida (apenas-acrecentos).
--   - Service role permanece apenas no backend (client.server.ts).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Helpers de escopo de loja (usados dentro de politicas RLS).
--    SECURITY DEFINER para nao gerar recursao com o RLS de public.companies.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_is_public_store(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.companies c
     WHERE c.id = p_company_id
       AND COALESCE(c.store_enabled, false) = true
       AND COALESCE(c.access_blocked, false) = false
  );
$$;

CREATE OR REPLACE FUNCTION public.b2b_company_publishes_prices(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.companies c
     WHERE c.id = p_company_id
       AND COALESCE(c.store_enabled, false) = true
       AND COALESCE(c.access_blocked, false) = false
       AND COALESCE(c.show_prices, false) = true
  );
$$;

REVOKE ALL ON FUNCTION public.b2b_is_public_store(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.b2b_company_publishes_prices(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_is_public_store(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.b2b_company_publishes_prices(uuid) TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.b2b_is_public_store(uuid) IS 'Indica se a empresa possui loja publica ativa (store_enabled e nao bloqueada).';
COMMENT ON FUNCTION public.b2b_company_publishes_prices(uuid) IS 'Indica se a empresa publica seus precos no catalogo publico.';

-- -----------------------------------------------------------------------------
-- 2) Catalogo publico com preco mascarado.
--    View de propriedade do postgres: as regras de escopo (loja publica ativa,
--    produto nao oculto, marca nao oculta na loja) sao aplicadas dentro da
--    propria view, entao o preco so aparece quando a empresa o publica.
--    Nao expoe cost_price nem coluna de preco protegido.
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
       p.created_at,
       p.updated_at,
       p.image_url,
       p.image_thumbnail_url,
       p.hidden,
       p.source_product_id,
       p.resale_margin,
       p.internal_code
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
  'Catalogo publico por loja. Retorna apenas dados publicos do produto; o preco vem como NULL quando a distribuidora nao publica precos (companies.show_prices = false).';

GRANT SELECT ON public.store_catalog_public TO anon, authenticated;
GRANT ALL ON public.store_catalog_public TO service_role;

-- -----------------------------------------------------------------------------
-- 3) Views de descoberta deixam de ignorar o RLS das tabelas base.
--    Antes: rodavam com o privilegio do dono e devolviam produtos/precos de
--    qualquer empresa para qualquer visitante.
--    Agora: security_invoker = true -> valem as politicas de public.products.
-- -----------------------------------------------------------------------------
ALTER VIEW public.visible_products SET (security_invoker = true);
ALTER VIEW public.crm_categorized_products SET (security_invoker = true);

COMMENT ON VIEW public.visible_products IS
  'Catalogo de descoberta. security_invoker = true: o RLS de public.products e aplicado (acesso restrito a propria empresa ou a catalogo publico publicado).';

COMMENT ON VIEW public.crm_categorized_products IS
  'Catalogo categorizado do CRM. security_invoker = true: o RLS de public.products e public.product_categories e aplicado.';

-- Visitantes nao usam mais as views de descoberta (usam store_catalog_public).
REVOKE ALL ON public.visible_products FROM anon;
REVOKE ALL ON public.crm_categorized_products FROM anon;
GRANT SELECT ON public.visible_products TO authenticated;
GRANT SELECT ON public.crm_categorized_products TO authenticated;
GRANT ALL ON public.visible_products TO service_role;
GRANT ALL ON public.crm_categorized_products TO service_role;

-- -----------------------------------------------------------------------------
-- 4) Politicas de leitura de public.products.
--    - Visitantes: apenas catalogo de loja publica ativa (sem a coluna price,
--      cujo privilegio de leitura e revogado adiante).
--    - Usuario autenticado: produtos da propria empresa + catalogo publico
--      de lojas que publicam precos.
--    As politicas SELECT anteriores sao removidas dinamicamente porque foram
--    criadas fora do controle de versao (console do Supabase).
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT policyname
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'products'
       AND cmd = 'SELECT'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.products', r.policyname);
  END LOOP;

  FOR r IN
    SELECT policyname
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'products'
       AND cmd = 'ALL'
  LOOP
    RAISE NOTICE '[b2b] products: policy ALL remanescente (revisar manualmente): %', r.policyname;
  END LOOP;
END $$;

CREATE POLICY "b2b_visitantes_leem_catalogo_publico"
  ON public.products FOR SELECT TO anon
  USING (public.b2b_is_public_store(company_id));

CREATE POLICY "b2b_membros_leem_produtos_da_propria_empresa"
  ON public.products FOR SELECT TO authenticated
  USING (public.is_member_of(company_id));

CREATE POLICY "b2b_usuarios_leem_catalogo_publico_com_preco_publicado"
  ON public.products FOR SELECT TO authenticated
  USING (public.b2b_company_publishes_prices(company_id));

-- -----------------------------------------------------------------------------
-- 5) Privilegios: visitante nao le a coluna de preco e nao escreve em dados
--    comerciais. O preco chega pelo catalogo publico (mascarado) ou pelo RPC
--    protegido (apenas lojista com vinculo aprovado).
-- -----------------------------------------------------------------------------
REVOKE SELECT (price) ON public.products FROM anon;

REVOKE ALL ON public.memberships FROM anon;
REVOKE ALL ON public.customers FROM anon;
REVOKE ALL ON public.quotes FROM anon;
REVOKE ALL ON public.quote_items FROM anon;
REVOKE ALL ON public.audit_log FROM anon;
REVOKE ALL ON public.price_lists FROM anon;

REVOKE INSERT, UPDATE, DELETE ON public.storefront_sections FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.product_categories FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.product_category_assignments FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.brand_logos FROM anon;
REVOKE UPDATE, DELETE ON public.product_demands FROM anon;

-- -----------------------------------------------------------------------------
-- 6) product_demands:Policy de insercao do visitante com validacao de escopo
--    (a loja precisa existir/publica e o produto precisa pertencer a ela).
--    A leitura anonima e substituida pelo RPC b2b_has_recent_demand, que
--    responde apenas "ja existe demanda aberta?" sem expor contatos de terceiros.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT policyname
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'product_demands'
       AND cmd IN ('SELECT', 'ALL')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.product_demands', r.policyname);
  END LOOP;
END $$;

CREATE POLICY "b2b_visitantes_registram_demanda_publica"
  ON public.product_demands FOR INSERT TO anon
  WITH CHECK (
    public.b2b_is_public_store(company_id)
    AND EXISTS (
      SELECT 1
        FROM public.products p
       WHERE p.id = product_id
         AND p.company_id = product_demands.company_id
         AND p.hidden = false
    )
  );

CREATE POLICY "b2b_membros_gerenciam_demandas_da_empresa"
  ON public.product_demands FOR ALL TO authenticated
  USING (public.is_member_of(company_id))
  WITH CHECK (public.is_member_of(company_id));

CREATE OR REPLACE FUNCTION public.b2b_has_recent_demand(
  p_company_id uuid,
  p_product_id uuid,
  p_contact text,
  p_days integer DEFAULT 7
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_exists boolean;
BEGIN
  IF p_company_id IS NULL OR p_product_id IS NULL OR p_contact IS NULL THEN
    RETURN false;
  END IF;

  IF NOT public.b2b_is_public_store(p_company_id) THEN
    RETURN false;
  END IF;

  SELECT EXISTS (
    SELECT 1
      FROM public.product_demands d
     WHERE d.company_id = p_company_id
       AND d.product_id = p_product_id
       AND d.requester_whatsapp = p_contact
       AND d.created_at >= now() - (LEAST(GREATEST(COALESCE(p_days, 7), 1), 30) || ' days')::interval
       AND d.status IN ('open', 'in_progress')
  ) INTO v_exists;

  RETURN v_exists;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_has_recent_demand(uuid, uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_has_recent_demand(uuid, uuid, text, integer) TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.b2b_has_recent_demand(uuid, uuid, text, integer) IS
  'Indica se ja existe demanda aberta para o produto/WhatsApp informado. Substitui a leitura direta de product_demands pelo visitante.';
