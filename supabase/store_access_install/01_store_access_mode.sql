-- =========================================================
-- Controle de acesso da loja virtual (livre x apenas com autorização)
-- Gerado por scripts/build-store-access-install.mjs — não edite à mão.
-- Fonte: supabase/migrations/20261208130000_store_access_mode.sql
--
-- COMO APLICAR (uma única execução):
--   1. Abra o Supabase → SQL Editor → New query
--   2. Cole este arquivo INTEIRO
--   3. Clique em "Run"
--   4. Rode 02_verificar.sql para conferir (somente leitura)
--   5. Recarregue o CRM → Personalizar loja: o aviso some e a escolha
--      entre "acesso livre" e "acesso apenas com autorização" (e o tipo
--      da loja: "Pública" ou "Privada") é liberada.
--
-- Observação: o default da coluna é 'public', então nenhuma loja
-- existente muda de comportamento ao aplicar este script.
-- =========================================================
-- =============================================================================
-- LOJA VIRTUAL — MODO DE ACESSO (livre x apenas com autorização)
-- =============================================================================
--
-- OBJETIVO
--   O dono da distribuidora (ou um usuário explicitamente autorizado dela)
--   decide, em CRM → Personalizar loja, se a loja virtual é de ACESSO LIVRE
--   (qualquer visitante navega no catálogo, como hoje) ou de ACESSO APENAS
--   COM AUTORIZAÇÃO (o catálogo, as marcas, as categorias e as seções só
--   aparecem para lojistas com vínculo APROVADO na distribuidora — os demais
--   precisam solicitar acesso e aguardar a aprovação MANUAL).
--
-- REGRAS
--   1) A decisão é gravada em `companies.store_access_mode`
--      ('public' | 'approval'). O valor padrão é 'public': nenhuma loja
--      existente muda de comportamento.
--   1b) O TIPO da loja é gravado em `companies.store_type`
--      ('public' | 'private'), com padrão 'public'. Em 'private' a loja é
--      uma loja PRIVADA: o CATÁLOGO continua visível para qualquer
--      visitante (cards, marcas, categorias), mas o PREÇO é mascarado — no
--      lugar do preço aparece o botão "Ver preço"; ao clicar, o visitante
--      é convidado a ENTRAR ou CRIAR CONTA e, depois de logado (lojista
--      cadastrado na plataforma), os preços aparecem normalmente.
--   2) A decisão é validada NO BANCO (RLS + trigger + RPC SECURITY DEFINER).
--      O frontend nunca é a única barreira.
--   3) Nenhuma permissão é concedida automaticamente: quem muda o modo é o
--      OWNER da distribuidora, o administrador da plataforma ou um membro
--      ATIVO da própria distribuidora com a chave explícita
--      `customize_storefront` ou `manage_access_requests` em
--      `member_permissions`.
--   4) Nenhuma tabela/função é duplicada, nenhuma linha é apagada e nenhuma
--      funcionalidade existente é removida. O fluxo de solicitação/aprovação
--      (`b2b_request_distributor_access` → pending → approve/reject/block/
--      reactivate) é reutilizado — a aprovação continua sendo sempre manual.
--
-- O QUE O MUDA NA LOJA PRIVADA (store_type = 'private')
--   - `store_catalog_public`: as LINHAS continuam visíveis (o catálogo não
--     some para o visitante anônimo); o que é mascarado é o PREÇO — vem
--     NULL para quem ainda não entrou na conta.
--   - `b2b_store_prices`: o preço é liberado para o lojista CADASTRADO
--     (perfil de lojista na plataforma), sem exigir vínculo aprovado.
--   - `products` (leitura): o catálogo continua visível; a coluna `price`
--     permanece revogada para o visitante anônimo.
--
-- O QUE O MUDO NO ACESSO AO CATÁLOGO (modo 'approval')
--   - `store_catalog_public` (view do catálogo público): deixa de devolver
--     as linhas para quem não tem acesso (a view é o ponto exato de
--     exposição, porque roda com o privilégio do dono e ignora o RLS de
--     `products`).
--   - `products` (leitura do visitante e do usuário autenticado).
--   - `storefront_sections` (seções da vitrine), `brand_logos` (marcas),
--     `product_categories` / `product_category_assignments` (categorias),
--     `product_demands` (avise-me / sugestão) e as funções de categoria da
--     loja (`store_category_facets`, `store_product_ids_by_category`).
--
-- COMO RODAR
--   SQL Editor → New query → cole o arquivo INTEIRO → Run.
--   Testes: `supabase/store_access_mode_tests.sql`.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Coluna do modo de acesso (default 'public' preserva o comportamento)
-- -----------------------------------------------------------------------------
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS store_access_mode text NOT NULL DEFAULT 'public';

DO $mig$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'companies_store_access_mode_check'
       AND conrelid = 'public.companies'::regclass
  ) THEN
    ALTER TABLE public.companies
      ADD CONSTRAINT companies_store_access_mode_check
      CHECK (store_access_mode IN ('public', 'approval'));
  END IF;
END $mig$;

COMMENT ON COLUMN public.companies.store_access_mode IS
  'Modo de acesso da loja virtual: public (acesso livre) ou approval (somente lojistas com vinculo aprovado).';

-- -----------------------------------------------------------------------------
-- 1b) TIPO DA LOJA VIRTUAL (pública x privada)
--     Default 'public': nenhuma loja existente muda de comportamento.
-- -----------------------------------------------------------------------------
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS store_type text NOT NULL DEFAULT 'public';

DO $mig$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'companies_store_type_check'
       AND conrelid = 'public.companies'::regclass
  ) THEN
    ALTER TABLE public.companies
      ADD CONSTRAINT companies_store_type_check
      CHECK (store_type IN ('public', 'private'));
  END IF;
END $mig$;

COMMENT ON COLUMN public.companies.store_type IS
  'Tipo da loja virtual: public (loja publica, visitante anonimo ve o catalogo) ou private (loja privada: catalogo visivel, preco liberado apenas para usuarios cadastrados com conta).';

-- Leitura do tipo: a loja virtual precisa saber se e privada; o CRM precisa
-- exibir a opcao atual.
GRANT SELECT (store_type) ON public.companies TO anon, authenticated;

-- Leitura do modo: a loja virtual precisa saber se esta restrita; o CRM
-- precisa exibir a opcao atual.
GRANT SELECT (store_access_mode) ON public.companies TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2) Helpers de acesso (usados dentro de policies, views e RPCs)
-- -----------------------------------------------------------------------------
-- 2.1) Modo de acesso da empresa.
CREATE OR REPLACE FUNCTION public.b2b_store_access_mode(p_company_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
           (SELECT c.store_access_mode FROM public.companies c WHERE c.id = p_company_id),
           'public');
$$;
REVOKE ALL ON FUNCTION public.b2b_store_access_mode(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_store_access_mode(uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.b2b_store_access_mode(uuid) IS
  'Modo de acesso da loja virtual da empresa: public (livre) ou approval (apenas com autorizacao).';

-- 2.2a) Tipo da loja virtual (public | private).
CREATE OR REPLACE FUNCTION public.b2b_store_type(p_company_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
           (SELECT c.store_type FROM public.companies c WHERE c.id = p_company_id),
           'public');
$$;
REVOKE ALL ON FUNCTION public.b2b_store_type(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_store_type(uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.b2b_store_type(uuid) IS
  'Tipo da loja virtual da empresa: public (loja publica) ou private (loja privada, somente usuarios cadastrados).';

-- 2.2b) Acesso a uma loja PRIVADA: o PREÇO (e o conteúdo protegido) é
--       liberado para quem tem conta na plataforma (lojista cadastrado).
--       O CATÁLOGO continua visível para todos — em loja privada o que
--       fica bloqueado é o preço.
CREATE OR REPLACE FUNCTION public.b2b_store_private_access_granted(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.has_role(auth.uid(), 'admin'), false)
    OR public.is_member_of(p_company_id)
    OR (
      auth.uid() IS NOT NULL
      AND EXISTS (
           SELECT 1
             FROM public.customer_profiles cp
            WHERE cp.user_id = auth.uid()
              AND COALESCE(cp.status, 'active') <> 'blocked'
              AND NOT EXISTS (
                   SELECT 1
                     FROM public.distributor_customers dc
                    WHERE dc.company_id = p_company_id
                      AND dc.customer_id = cp.id
                      AND dc.status IN ('blocked', 'rejected')
                 )
         )
    );
$$;
REVOKE ALL ON FUNCTION public.b2b_store_private_access_granted(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_store_private_access_granted(uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.b2b_store_private_access_granted(uuid) IS
  'Acesso liberado aos PRECOS de uma loja PRIVADA: equipe da distribuidora, admin da plataforma ou lojista cadastrado (customer_profiles) com status diferente de blocked e sem vinculo bloqueado/rejeitado com a distribuidora.';

-- 2.2c) O visitante atual tem acesso ao CATÁLOGO desta loja?
--     - modo 'approval' -> equipe da distribuidora, administrador da
--       plataforma ou lojista com vinculo APROVADO (vale mesmo em loja
--       privada: a exigencia de aprovacao e a mais restritiva);
--     - loja PUBLICA ('public') -> sempre;
--     - loja PRIVADA ('private') -> o CATÁLOGO continua visível para
--       qualquer visitante (cards, marcas, categorias). O que fica
--       bloqueado é o PREÇO: mascarado na view e liberado pelo RPC
--       protegido apenas para quem tem conta (ver 2.2b).
CREATE OR REPLACE FUNCTION public.b2b_store_access_granted(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN public.b2b_store_access_mode(p_company_id) = 'approval' THEN
      COALESCE(public.has_role(auth.uid(), 'admin'), false)
      OR public.is_member_of(p_company_id)
      OR EXISTS (
           SELECT 1
             FROM public.distributor_customers dc
             JOIN public.customer_profiles cp ON cp.id = dc.customer_id
            WHERE dc.company_id = p_company_id
              AND dc.status = 'approved'
              AND cp.user_id = auth.uid()
              AND COALESCE(cp.status, 'active') <> 'blocked'
         )
    ELSE true
  END;
$$;
REVOKE ALL ON FUNCTION public.b2b_store_access_granted(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_store_access_granted(uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.b2b_store_access_granted(uuid) IS
  'Indica se o solicitante atual pode ver o CATALOGO da loja: modo approval exige equipe da distribuidora, admin da plataforma ou vinculo de lojista aprovado; loja publica e loja privada liberam o catalogo (na loja privada o que e bloqueado e o preco — veia b2b_store_private_access_granted).';

-- 2.3) Catalogo visivel (loja ativa + nao bloqueada + acesso liberado).
CREATE OR REPLACE FUNCTION public.b2b_store_catalog_visible(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.b2b_is_public_store(p_company_id)
     AND public.b2b_store_access_granted(p_company_id);
$$;
REVOKE ALL ON FUNCTION public.b2b_store_catalog_visible(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_store_catalog_visible(uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.b2b_store_catalog_visible(uuid) IS
  'Catalogo da loja visivel para o solicitante atual (loja ativa, nao bloqueada e com acesso liberado).';

-- 2.4) Quem pode decidir o modo de acesso da loja virtual.
--     Mesma semantica de `b2b_can_decide_customer_access`: dono (OWNER),
--     administrador da plataforma ou membro ATIVO da propria distribuidora
--     com a chave explicita `customize_storefront` ou `manage_access_requests`.
--     NENHUMA permissao e concedida automaticamente.
CREATE OR REPLACE FUNCTION public.b2b_can_manage_store_access(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.has_role(auth.uid(), 'admin'), false)
    OR EXISTS (
         SELECT 1
           FROM public.memberships m
          WHERE m.company_id = p_company_id
            AND m.user_id = auth.uid()
            AND m.status = 'ACTIVE'
            AND (
                  m.role = 'OWNER'
               OR EXISTS (
                    SELECT 1
                      FROM public.member_permissions mp
                     WHERE mp.membership_id = m.id
                       AND mp.permission_key IN ('customize_storefront', 'manage_access_requests')
                       AND mp.allowed
                  )
            )
       );
$$;
REVOKE ALL ON FUNCTION public.b2b_can_manage_store_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_can_manage_store_access(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.b2b_can_manage_store_access(uuid) IS
  'Pode definir o modo de acesso da loja virtual: OWNER, administrador da plataforma ou membro ativo com a permissao explicita customize_storefront / manage_access_requests.';

-- -----------------------------------------------------------------------------
-- 3) Gravacao do modo de acesso (RPC) + guarda do UPDATE direto
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_set_store_access_mode(
  p_company_id uuid,
  p_mode       text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mode text := lower(btrim(COALESCE(p_mode, '')));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'E necessario estar autenticado para alterar o acesso da loja virtual.'
      USING ERRCODE = '42501';
  END IF;

  IF v_mode NOT IN ('public', 'approval') THEN
    RAISE EXCEPTION 'Modo de acesso invalido: %. Use "public" (livre) ou "approval" (apenas com autorizacao).', p_mode
      USING ERRCODE = '22023';
  END IF;

  IF NOT public.b2b_can_manage_store_access(p_company_id) THEN
    RAISE EXCEPTION 'Apenas o dono da distribuidora ou um usuario autorizado pode alterar o acesso da loja virtual.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.companies
     SET store_access_mode = v_mode,
         updated_at = now()
   WHERE id = p_company_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Empresa nao encontrada.' USING ERRCODE = '22023';
  END IF;

  RETURN v_mode;
END;
$$;
REVOKE ALL ON FUNCTION public.b2b_set_store_access_mode(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_set_store_access_mode(uuid, text) TO authenticated, service_role;
COMMENT ON FUNCTION public.b2b_set_store_access_mode(uuid, text) IS
  'Define o modo de acesso da loja virtual (public | approval). Exige o dono da distribuidora ou um usuario explicitamente autorizado.';

-- 3.1) Gravacao do TIPO da loja virtual (RPC) — mesma regra de autorizacao
--      do modo de acesso (dono da distribuidora ou usuario autorizado).
CREATE OR REPLACE FUNCTION public.b2b_set_store_type(
  p_company_id uuid,
  p_type       text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_type text := lower(btrim(COALESCE(p_type, '')));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'E necessario estar autenticado para alterar o tipo da loja virtual.'
      USING ERRCODE = '42501';
  END IF;

  IF v_type NOT IN ('public', 'private') THEN
    RAISE EXCEPTION 'Tipo de loja virtual invalido: %. Use "public" (publica) ou "private" (privada).', p_type
      USING ERRCODE = '22023';
  END IF;

  IF NOT public.b2b_can_manage_store_access(p_company_id) THEN
    RAISE EXCEPTION 'Apenas o dono da distribuidora ou um usuario autorizado pode alterar o tipo da loja virtual.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.companies
     SET store_type = v_type,
         updated_at = now()
   WHERE id = p_company_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Empresa nao encontrada.' USING ERRCODE = '22023';
  END IF;

  RETURN v_type;
END;
$$;
REVOKE ALL ON FUNCTION public.b2b_set_store_type(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_set_store_type(uuid, text) TO authenticated, service_role;
COMMENT ON FUNCTION public.b2b_set_store_type(uuid, text) IS
  'Define o tipo da loja virtual (public | private). Exige o dono da distribuidora ou um usuario explicitamente autorizado.';

-- Guarda: ninguem grava o tipo por UPDATE direto sem ser autorizado.
CREATE OR REPLACE FUNCTION public.protect_company_store_type()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.store_type IS DISTINCT FROM OLD.store_type
     AND coalesce(auth.role(), 'service_role') <> 'service_role'
     AND NOT COALESCE(public.has_role(auth.uid(), 'admin'), false)
     AND NOT public.b2b_can_manage_store_access(NEW.id) THEN
    RAISE EXCEPTION 'Apenas o dono da distribuidora ou um usuario autorizado pode alterar o tipo da loja virtual.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.protect_company_store_type() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS protect_company_store_type ON public.companies;
CREATE TRIGGER protect_company_store_type
  BEFORE UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.protect_company_store_type();

-- 3.2) Preco protegido: em loja PRIVADA, o preco e liberado para qualquer
--      lojista CADASTRADO (perfil de lojista na plataforma, sem vinculo
--      bloqueado/rejeitado) — o visitante anonimo nunca chega aqui. Nas
--      demais lojas continua valendo a regra existente (vinculo APROVADO).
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
  v_approved boolean := false;
  v_private boolean := false;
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

  SELECT EXISTS (
    SELECT 1
      FROM public.distributor_customers dc
     WHERE dc.company_id = p_company_id
       AND dc.customer_id = v_profile
       AND dc.status = 'approved'
  ) INTO v_approved;

  v_private := public.b2b_store_type(p_company_id) = 'private';

  IF v_private THEN
    -- Loja PRIVADA: basta ter conta (cadastro de lojista) na plataforma —
    -- o vinculo com a distribuidora nao precisa estar aprovado.
    IF NOT public.b2b_store_private_access_granted(p_company_id) THEN
      RAISE EXCEPTION 'Acesso nao autorizado a esta distribuidora.'
        USING ERRCODE = '42501';
    END IF;
    -- Se a distribuidora nao publica precos, so o lojista com vinculo
    -- APROVADO (preco negociado) enxerga o valor.
    IF NOT v_approved AND NOT public.b2b_company_publishes_prices(p_company_id) THEN
      RAISE EXCEPTION 'Acesso nao autorizado a esta distribuidora.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF NOT v_approved THEN
    RAISE EXCEPTION 'Acesso nao autorizado a esta distribuidora.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT p.id,
         p.name,
         p.sku,
         p.stock,
         CASE
           WHEN v_private THEN public.b2b_effective_price(p_company_id, v_profile, p.id)
           ELSE public.b2b_effective_price_for_current(p_company_id, p.id)
         END
    FROM public.products p
   WHERE p.company_id = p_company_id
     AND p.hidden = false
     AND p.id = ANY(COALESCE(p_product_ids, ARRAY[]::uuid[]));
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_store_prices(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_store_prices(uuid, uuid[]) TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_store_prices(uuid, uuid[]) IS
  'Precos protegidos (negociados) dos produtos informados. Exige lojista autenticado com vinculo aprovado — ou, em loja PRIVADA, qualquer lojista cadastrado (conta na plataforma); nao aceita perfil vindo do navegador.';

-- Guarda: ninguem grava a coluna por UPDATE direto sem ser autorizado
-- (mesma logica de `protect_company_access_block`).
CREATE OR REPLACE FUNCTION public.protect_company_store_access_mode()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.store_access_mode IS DISTINCT FROM OLD.store_access_mode
     AND coalesce(auth.role(), 'service_role') <> 'service_role'
     AND NOT COALESCE(public.has_role(auth.uid(), 'admin'), false)
     AND NOT public.b2b_can_manage_store_access(NEW.id) THEN
    RAISE EXCEPTION 'Apenas o dono da distribuidora ou um usuario autorizado pode alterar o modo de acesso da loja virtual.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.protect_company_store_access_mode() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS protect_company_store_access_mode ON public.companies;
CREATE TRIGGER protect_company_store_access_mode
  BEFORE UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.protect_company_store_access_mode();

-- -----------------------------------------------------------------------------
-- 4) Catalogo publico: a view passa a respeitar o modo de acesso
--    (a view e o ponto exato de exposicao: roda com o privilegio do dono e
--     ignora o RLS de `products`).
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
       CASE
         WHEN COALESCE(c.show_prices, false) = true
          AND (
                public.b2b_store_type(p.company_id) <> 'private'
             OR public.b2b_store_private_access_granted(p.company_id)
               )
           THEN p.price
         ELSE NULL
       END AS price,
       p.image_url,
       p.image_thumbnail_url
  FROM public.products p
  JOIN public.companies c ON c.id = p.company_id
 WHERE p.hidden = false
   AND COALESCE(c.store_enabled, false) = true
   AND COALESCE(c.access_blocked, false) = false
   AND public.b2b_store_access_granted(p.company_id)
   AND NOT EXISTS (
         SELECT 1
           FROM public.brand_logos b
          WHERE b.company_id = p.company_id
            AND b.hidden_from_store = true
            AND public.brand_visibility_key(b.brand_name) = public.brand_visibility_key(p.brand)
       );

COMMENT ON VIEW public.store_catalog_public IS
  'Catalogo publico por loja: apenas dados publicos do produto. O preco vem como NULL quando a distribuidora nao publica precos (companies.show_prices = false) ou quando a loja e privada (store_type = private) e o visitante ainda nao entrou na conta. Em lojas com store_access_mode = approval, so lojistas com vinculo aprovado (e a equipe da distribuidora) enxergam as linhas; em lojas privadas as LINHAS continuam visiveis para todos — apenas o preco e mascarado.';

GRANT SELECT ON public.store_catalog_public TO anon, authenticated;
GRANT ALL ON public.store_catalog_public TO service_role;

-- -----------------------------------------------------------------------------
-- 5) Politicas de leitura (produtos, secoes, marcas, categorias, demandas)
-- -----------------------------------------------------------------------------
-- 5.1) products — visitante anonimo.
DROP POLICY IF EXISTS "b2b_visitantes_leem_catalogo_publico" ON public.products;
CREATE POLICY "b2b_visitantes_leem_catalogo_publico"
  ON public.products FOR SELECT TO anon
  USING (public.b2b_store_catalog_visible(company_id) AND hidden = false);

-- 5.2) products — usuario autenticado (catalogo publicado de outras lojas).
DROP POLICY IF EXISTS "b2b_usuarios_leem_catalogo_publico_com_preco_publicado" ON public.products;
CREATE POLICY "b2b_usuarios_leem_catalogo_publico_com_preco_publicado"
  ON public.products FOR SELECT TO authenticated
  USING (public.b2b_company_publishes_prices(company_id)
     AND public.b2b_store_access_granted(company_id)
     AND (
           public.b2b_store_type(company_id) <> 'private'
        OR public.b2b_store_private_access_granted(company_id)
     ));

-- 5.3) storefront_sections — secoes da vitrine.
DROP POLICY IF EXISTS "Read storefront sections of enabled stores" ON public.storefront_sections;
CREATE POLICY "Read storefront sections of enabled stores"
  ON public.storefront_sections FOR SELECT TO anon, authenticated
  USING (
    public.is_member_of(company_id)
    OR (
      EXISTS (
        SELECT 1
          FROM public.companies c
         WHERE c.id = company_id
           AND c.store_enabled
           AND NOT c.access_blocked
      )
      AND public.b2b_store_access_granted(company_id)
    )
  );

-- 5.4) brand_logos — marcas da loja.
DROP POLICY IF EXISTS "Read brand logos of active companies" ON public.brand_logos;
CREATE POLICY "Read brand logos of active companies"
  ON public.brand_logos FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
        FROM public.companies c
       WHERE c.id = company_id
         AND (NOT c.access_blocked OR public.is_member_of(c.id))
    )
    AND public.b2b_store_access_granted(company_id)
  );

-- 5.5) product_demands — avise-me / sugestao do visitante da loja.
--     (as policies permissivas sao combinadas por OR: TODAS as policies de
--      insercao precisam validar o modo de acesso).
DROP POLICY IF EXISTS "Store visitors register demands" ON public.product_demands;
CREATE POLICY "Store visitors register demands"
  ON public.product_demands FOR INSERT TO anon, authenticated
  WITH CHECK (
    source IN ('store', 'suggestion')
    AND EXISTS (
      SELECT 1
        FROM public.companies c
       WHERE c.id = company_id
         AND c.store_enabled
         AND NOT c.access_blocked
    )
    AND public.b2b_store_access_granted(company_id)
  );

DROP POLICY IF EXISTS "b2b_visitantes_registram_demanda_publica" ON public.product_demands;
CREATE POLICY "b2b_visitantes_registram_demanda_publica"
  ON public.product_demands FOR INSERT TO anon
  WITH CHECK (
    public.b2b_is_public_store(company_id)
    AND public.b2b_store_access_granted(company_id)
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

-- 5.6) product_categories / product_category_assignments — categorias da loja.
DROP POLICY IF EXISTS "Store visitors read active categories" ON public.product_categories;
CREATE POLICY "Store visitors read active categories"
ON public.product_categories
FOR SELECT
TO anon, authenticated
USING (
  is_active = true
  AND EXISTS (
    SELECT 1
    FROM public.companies company
    WHERE company.id = product_categories.company_id
      AND company.store_enabled = true
      AND company.access_blocked = false
  )
  AND public.b2b_store_access_granted(product_categories.company_id)
);

DROP POLICY IF EXISTS "Store visitors read category assignments" ON public.product_category_assignments;
CREATE POLICY "Store visitors read category assignments"
ON public.product_category_assignments
FOR SELECT
TO anon, authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.companies company
    WHERE company.id = product_category_assignments.company_id
      AND company.store_enabled = true
      AND company.access_blocked = false
  )
  AND EXISTS (
    SELECT 1
    FROM public.product_categories category
    WHERE category.id = product_category_assignments.category_id
      AND category.company_id = product_category_assignments.company_id
      AND category.is_active = true
  )
  AND public.b2b_store_access_granted(product_category_assignments.company_id)
);

-- -----------------------------------------------------------------------------
-- 6) Funcoes de categoria da loja (validam o modo de acesso no proprio SQL)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.store_category_facets(_company uuid)
RETURNS TABLE (
  category_id uuid,
  name text,
  parent_id uuid,
  path text,
  "position" integer,
  product_count bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH RECURSIVE category_tree AS (
    SELECT c.id, c.name, c.parent_id, c.position, c.name::text AS path, 1 AS depth
    FROM public.product_categories c
    JOIN public.companies company ON company.id = c.company_id
    WHERE c.company_id = _company
      AND c.is_active = true
      AND c.parent_id IS NULL
      AND company.store_enabled = true
      AND company.access_blocked = false
      AND public.b2b_store_access_granted(_company)

    UNION ALL

    SELECT child.id, child.name, child.parent_id, child.position,
      parent.path || ' / ' || child.name, parent.depth + 1
    FROM public.product_categories child
    JOIN category_tree parent ON parent.id = child.parent_id
    WHERE child.company_id = _company
      AND child.is_active = true
  ),
  products_by_category AS (
    SELECT assignment.category_id, COUNT(DISTINCT assignment.product_id) AS product_count
    FROM public.product_category_assignments assignment
    JOIN public.visible_products product
      ON product.id = assignment.product_id
      AND product.company_id = assignment.company_id
    WHERE assignment.company_id = _company
    GROUP BY assignment.category_id
  )
  SELECT tree.id, tree.name, tree.parent_id, tree.path, tree.position,
    COALESCE(counts.product_count, 0)
  FROM category_tree tree
  LEFT JOIN products_by_category counts ON counts.category_id = tree.id
  ORDER BY tree.path;
$$;

CREATE OR REPLACE FUNCTION public.store_product_ids_by_category(_company uuid, _category uuid)
RETURNS TABLE (product_id uuid)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH RECURSIVE selected_categories AS (
    SELECT category.id
    FROM public.product_categories category
    JOIN public.companies company ON company.id = category.company_id
    WHERE category.company_id = _company
      AND category.id = _category
      AND category.is_active = true
      AND company.store_enabled = true
      AND company.access_blocked = false
      AND public.b2b_store_access_granted(_company)

    UNION ALL

    SELECT child.id
    FROM public.product_categories child
    JOIN selected_categories parent ON child.parent_id = parent.id
    WHERE child.company_id = _company
      AND child.is_active = true
  )
  SELECT DISTINCT assignment.product_id
  FROM public.product_category_assignments assignment
  JOIN selected_categories selected ON selected.id = assignment.category_id
  JOIN public.visible_products product
    ON product.id = assignment.product_id
    AND product.company_id = assignment.company_id
  WHERE assignment.company_id = _company
  ORDER BY assignment.product_id;
$$;

REVOKE ALL ON FUNCTION public.store_category_facets(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.store_product_ids_by_category(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.store_category_facets(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.store_product_ids_by_category(uuid, uuid) TO anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 7) Facetas da loja a partir do catalogo publico (marcas e categorias)
--    Substitui a leitura de `company_catalog_facets` na loja virtual: a
--    agregacao roda no banco e enxerga exatamente o catalogo que o visitante
--    pode ver (inclusive no modo restrito).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.store_catalog_facets(_company uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'brands', COALESCE((SELECT jsonb_agg(b) FROM (
        SELECT DISTINCT p.brand AS b
          FROM public.store_catalog_public p
         WHERE p.company_id = _company
           AND NULLIF(btrim(p.brand), '') IS NOT NULL) x), '[]'::jsonb),
    'categories', COALESCE((SELECT jsonb_agg(c) FROM (
        SELECT DISTINCT p.category AS c
          FROM public.store_catalog_public p
         WHERE p.company_id = _company
           AND NULLIF(btrim(p.category), '') IS NOT NULL) y), '[]'::jsonb)
  );
$$;
REVOKE ALL ON FUNCTION public.store_catalog_facets(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.store_catalog_facets(uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.store_catalog_facets(uuid) IS
  'Marcas e categorias legadas do catalogo publico da loja (agregacao no banco, respeitando o modo de acesso da loja).';

-- -----------------------------------------------------------------------------
-- 8) Dedupe de demanda: tambem respeita o modo de acesso
-- -----------------------------------------------------------------------------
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

  IF NOT public.b2b_store_access_granted(p_company_id) THEN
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

-- -----------------------------------------------------------------------------
-- 9) Diagnostico (NOTICE): o modo de acesso e as politicas ficaram em pe
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_mode text;
  v_type text;
BEGIN
  SELECT store_access_mode INTO v_mode FROM public.companies LIMIT 1;
  SELECT store_type INTO v_type FROM public.companies LIMIT 1;

  RAISE NOTICE '[store-access] coluna companies.store_access_mode ativa (exemplo: %).', v_mode;
  RAISE NOTICE '[store-access] coluna companies.store_type ativa (exemplo: %).', v_type;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'products'
       AND policyname = 'b2b_visitantes_leem_catalogo_publico'
  ) THEN
    RAISE NOTICE '[store-access] ATENCAO: policy de leitura anonima de products nao encontrada.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
     WHERE tgname = 'protect_company_store_access_mode'
  ) THEN
    RAISE NOTICE '[store-access] ATENCAO: trigger de guarda do modo de acesso nao encontrado.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
     WHERE tgname = 'protect_company_store_type'
  ) THEN
    RAISE NOTICE '[store-access] ATENCAO: trigger de guarda do tipo de loja nao encontrado.';
  END IF;
END $$;
