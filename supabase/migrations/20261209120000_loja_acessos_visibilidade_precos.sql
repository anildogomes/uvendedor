-- =========================================================
-- Uvendedor — Loja virtual: visibilidade de precos + acessos
--
-- Objetivo:
--   1) companies.visibilidade_precos ('publica' | 'privada', padrao 'publica')
--   2) tabela public.acessos_loja (pedidos de acesso a loja virtual)
--   3) RLS em acessos_loja (cliente, gestor/owner da empresa, admin do SaaS)
--   4) RPC seguro public.obter_produtos_loja(p_empresa_id uuid)
--      -> preco so volta quando a loja e publica ou quando o usuario
--         autenticado tem acesso APROVADO para aquela empresa.
--   5) validacao de CNPJ (14 digitos) no servidor (trigger).
--
-- Observacoes:
--   - Nenhuma tabela/politica existente e alterada: apenas acrescimos.
--   - A migration e AUTOCONTIDA: nao depende das funcoes da migration
--     20261208130000_store_access_mode.sql (que ainda nao foi aplicada).
--     Os helpers abaixo sao criados localmente e prefixed com `loja_`.
--   - `companies.store_type` pode ou nao existir no banco; por isso a
--     verificacao e feita em tempo de execucao (information_schema).
-- =========================================================

-- -------------------------------------------------------------
-- 1) companies.visibilidade_precos
-- -------------------------------------------------------------
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS visibilidade_precos text NOT NULL DEFAULT 'publica';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'companies_visibilidade_precos_check'
       AND conrelid = 'public.companies'::regclass
  ) THEN
    ALTER TABLE public.companies
      ADD CONSTRAINT companies_visibilidade_precos_check
      CHECK (visibilidade_precos IN ('publica', 'privada'));
  END IF;
END $$;

COMMENT ON COLUMN public.companies.visibilidade_precos IS
  'Visibilidade de precos na loja virtual: publica (mostra o preco) ou privada (preco so para acessos aprovados).';

-- -------------------------------------------------------------
-- 2) Tabela public.acessos_loja
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.acessos_loja (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id     uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id        uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  cnpj           text NOT NULL,
  razao_social   text,
  nome_contato   text NOT NULL,
  email          text NOT NULL,
  telefone       text,
  status         text NOT NULL DEFAULT 'pendente',
  criado_em      timestamptz NOT NULL DEFAULT now(),
  analisado_em   timestamptz,
  analisado_por  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT acessos_loja_status_check
    CHECK (status IN ('pendente', 'aprovado', 'recusado', 'bloqueado')),
  CONSTRAINT acessos_loja_empresa_cnpj_unico
    UNIQUE (empresa_id, cnpj)
);

COMMENT ON TABLE public.acessos_loja IS
  'Pedidos de acesso a loja virtual: cliente solicita, gestor da distribuidora analisa.';

CREATE INDEX IF NOT EXISTS acessos_loja_empresa_idx
  ON public.acessos_loja (empresa_id);
CREATE INDEX IF NOT EXISTS acessos_loja_user_idx
  ON public.acessos_loja (user_id);
CREATE INDEX IF NOT EXISTS acessos_loja_empresa_status_idx
  ON public.acessos_loja (empresa_id, status);

-- -------------------------------------------------------------
-- 3) Validacao de CNPJ no servidor (14 digitos)
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loja_validar_cnpj()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cnpj text;
BEGIN
  v_cnpj := regexp_replace(COALESCE(NEW.cnpj, ''), '\D', '', 'g');

  IF length(v_cnpj) <> 14 THEN
    RAISE EXCEPTION 'CNPJ invalido: deve conter 14 digitos (recebido: % digitos).', length(v_cnpj)
      USING ERRCODE = '22023';
  END IF;

  NEW.cnpj := v_cnpj;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.loja_validar_cnpj() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.loja_validar_cnpj() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_acessos_loja_validar_cnpj ON public.acessos_loja;
CREATE TRIGGER trg_acessos_loja_validar_cnpj
  BEFORE INSERT OR UPDATE OF cnpj ON public.acessos_loja
  FOR EACH ROW EXECUTE FUNCTION public.loja_validar_cnpj();

-- -------------------------------------------------------------
-- 4) Helpers de permissao (autocontidos)
-- -------------------------------------------------------------

-- Membro ATIVO da empresa (qualquer papel).
CREATE OR REPLACE FUNCTION public.loja_usuario_membro_empresa(p_empresa_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_r boolean := false;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'memberships'
  ) THEN
    RETURN false;
  END IF;

  EXECUTE $q$
    SELECT EXISTS (
      SELECT 1 FROM public.memberships m
       WHERE m.company_id = $1
         AND m.user_id = auth.uid()
         AND m.status::text = 'ACTIVE'
    )
  $q$ INTO v_r USING p_empresa_id;

  RETURN COALESCE(v_r, false);
END $$;

-- Gestor/owner da empresa: OWNER ou membro ATIVO com permissao de
-- gestao de acessos / personalizacao da loja.
CREATE OR REPLACE FUNCTION public.loja_usuario_gestor_empresa(p_empresa_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_r boolean := false;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'memberships'
  ) THEN
    RETURN false;
  END IF;

  EXECUTE $q$
    SELECT EXISTS (
      SELECT 1
        FROM public.memberships m
       WHERE m.company_id = $1
         AND m.user_id = auth.uid()
         AND m.status::text = 'ACTIVE'
         AND (
           m.role::text = 'OWNER'
           OR EXISTS (
             SELECT 1 FROM public.member_permissions mp
              WHERE mp.membership_id = m.id
                AND mp.allowed = true
                AND mp.permission_key IN (
                  'manage_access_requests',
                  'manage_store_access',
                  'customize_storefront'
                )
           )
         )
    )
  $q$ INTO v_r USING p_empresa_id;

  RETURN COALESCE(v_r, false);
END $$;

-- Administrador do SaaS (perfil com papel 'admin').
CREATE OR REPLACE FUNCTION public.loja_admin_saas()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_r boolean := false;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'role'
  ) THEN
    RETURN false;
  END IF;

  EXECUTE $q$
    SELECT EXISTS (
      SELECT 1 FROM public.profiles p
       WHERE p.id = auth.uid() AND p.role::text = 'admin'
    )
  $q$ INTO v_r;

  RETURN COALESCE(v_r, false);
END $$;

-- A loja mostra precos? (publica + companies.show_prices).
CREATE OR REPLACE FUNCTION public.loja_precos_publicos(p_empresa_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_vis text;
  v_tipo text;
  v_show boolean;
BEGIN
  SELECT c.visibilidade_precos, COALESCE(c.show_prices, true)
    INTO v_vis, v_show
    FROM public.companies c
   WHERE c.id = p_empresa_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF COALESCE(v_vis, 'publica') = 'privada' THEN
    RETURN false;
  END IF;

  -- Compatibilidade: se `companies.store_type` existir e marcar a loja como
  -- privada, mantemos o preco escondido (a regra mais restritiva vence).
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'store_type'
  ) THEN
    EXECUTE 'SELECT store_type FROM public.companies WHERE id = $1' INTO v_tipo USING p_empresa_id;
    IF LOWER(COALESCE(v_tipo, 'public')) IN ('private', 'privada') THEN
      RETURN false;
    END IF;
  END IF;

  RETURN COALESCE(v_show, true);
END $$;

-- O usuario autenticado tem acesso APROVADO para a empresa?
CREATE OR REPLACE FUNCTION public.loja_acesso_aprovado(p_empresa_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(auth.role(), 'service_role') = 'service_role'
      OR EXISTS (
           SELECT 1
             FROM public.acessos_loja a
            WHERE a.empresa_id = p_empresa_id
              AND a.status = 'aprovado'
              AND a.user_id = auth.uid()
         )
$$;

REVOKE ALL ON FUNCTION public.loja_usuario_membro_empresa(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.loja_usuario_gestor_empresa(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.loja_admin_saas() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.loja_precos_publicos(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.loja_acesso_aprovado(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.loja_usuario_membro_empresa(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.loja_usuario_gestor_empresa(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.loja_admin_saas() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.loja_precos_publicos(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.loja_acesso_aprovado(uuid) TO authenticated, service_role;

-- -------------------------------------------------------------
-- 5) RLS + politicas de public.acessos_loja
-- -------------------------------------------------------------
ALTER TABLE public.acessos_loja ENABLE ROW LEVEL SECURITY;

-- Cliente autenticado insere o proprio pedido (sempre 'pendente').
DROP POLICY IF EXISTS "acessos_loja cliente insere pedido" ON public.acessos_loja;
CREATE POLICY "acessos_loja cliente insere pedido"
  ON public.acessos_loja
  FOR INSERT TO authenticated
  WITH CHECK (
    status = 'pendente'
    AND (user_id = auth.uid() OR user_id IS NULL)
  );

-- Cliente autenticado le apenas os proprios pedidos.
DROP POLICY IF EXISTS "acessos_loja cliente le proprios" ON public.acessos_loja;
CREATE POLICY "acessos_loja cliente le proprios"
  ON public.acessos_loja
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- Gestor/owner da empresa le os pedidos da propria empresa.
DROP POLICY IF EXISTS "acessos_loja gestor le da propria empresa" ON public.acessos_loja;
CREATE POLICY "acessos_loja gestor le da propria empresa"
  ON public.acessos_loja
  FOR SELECT TO authenticated
  USING (public.loja_usuario_gestor_empresa(empresa_id));

-- Administrador do SaaS le todos os pedidos.
DROP POLICY IF EXISTS "acessos_loja admin le todos" ON public.acessos_loja;
CREATE POLICY "acessos_loja admin le todos"
  ON public.acessos_loja
  FOR SELECT TO authenticated
  USING (public.loja_admin_saas());

-- Gestor/owner analisa (atualiza) os pedidos da propria empresa.
DROP POLICY IF EXISTS "acessos_loja gestor atualiza da propria empresa" ON public.acessos_loja;
CREATE POLICY "acessos_loja gestor atualiza da propria empresa"
  ON public.acessos_loja
  FOR UPDATE TO authenticated
  USING (public.loja_usuario_gestor_empresa(empresa_id))
  WITH CHECK (public.loja_usuario_gestor_empresa(empresa_id));

-- Administrador do SaaS pode analizar qualquer pedido.
DROP POLICY IF EXISTS "acessos_loja admin atualiza todos" ON public.acessos_loja;
CREATE POLICY "acessos_loja admin atualiza todos"
  ON public.acessos_loja
  FOR UPDATE TO authenticated
  USING (public.loja_admin_saas())
  WITH CHECK (public.loja_admin_saas());

-- Sem DELETE: os pedidos ficam como historico (auditoria).
-- O trigger de CNPJ tambem protege o INSERT/UPDATE feito por qualquer via.

GRANT SELECT, INSERT, UPDATE ON public.acessos_loja TO authenticated;
GRANT ALL ON public.acessos_loja TO service_role;
REVOKE ALL ON public.acessos_loja FROM anon;

-- -------------------------------------------------------------
-- 6) RPC seguro: obter_produtos_loja(p_empresa_id)
--    Retorna os produtos em estoque da empresa. O preco vem NULL
--    quando a loja e privada e o usuario nao tem acesso aprovado,
--    de modo que o preco NUNCA e enviado ao navegador sem autorizacao.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.obter_produtos_loja(p_empresa_id uuid)
RETURNS TABLE (
  id                 uuid,
  company_id         uuid,
  name               text,
  brand              text,
  category           text,
  description        text,
  sku                text,
  stock              numeric,
  price              numeric,
  image_url          text,
  image_thumbnail_url text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mostrar_preco boolean;
  v_bloqueada     boolean;
  v_store_on      boolean;
BEGIN
  IF p_empresa_id IS NULL THEN
    RAISE EXCEPTION 'Empresa invalida.' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(c.access_blocked, false), COALESCE(c.store_enabled, true)
    INTO v_bloqueada, v_store_on
    FROM public.companies c
   WHERE c.id = p_empresa_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Empresa nao encontrada.' USING ERRCODE = 'P0002';
  END IF;

  -- Preco visivel: loja publica (e show_prices) OU acesso aprovado.
  v_mostrar_preco := public.loja_precos_publicos(p_empresa_id)
                     OR public.loja_acesso_aprovado(p_empresa_id);

  RETURN QUERY
  SELECT p.id,
         p.company_id,
         p.name,
         p.brand,
         p.category,
         p.description,
         p.sku,
         p.stock::numeric,
         CASE WHEN v_mostrar_preco THEN p.price::numeric ELSE NULL END,
         p.image_url,
         p.image_thumbnail_url
    FROM public.products p
   WHERE p.company_id = p_empresa_id
     AND p.hidden = false
     AND COALESCE(p.stock, 0) > 0
     AND (
       NOT v_bloqueada
       OR public.loja_usuario_membro_empresa(p_empresa_id)
       OR public.loja_admin_saas()
     )
   ORDER BY p.sku NULLS LAST, p.name;
END $$;

COMMENT ON FUNCTION public.obter_produtos_loja(uuid) IS
  'Catalogo da loja virtual com mascara de preco: preco NULL quando a loja e privada e o usuario nao tem acesso aprovado em acessos_loja.';

REVOKE ALL ON FUNCTION public.obter_produtos_loja(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.obter_produtos_loja(uuid) TO authenticated, service_role;

-- -------------------------------------------------------------
-- 7) Leitura/escrita da visibilidade de precos
--    (usadas pelo CRM → Personalizar loja)
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loja_get_visibilidade_precos(p_empresa_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_vis text;
BEGIN
  SELECT c.visibilidade_precos INTO v_vis
    FROM public.companies c
   WHERE c.id = p_empresa_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Empresa nao encontrada.' USING ERRCODE = 'P0002';
  END IF;

  RETURN COALESCE(v_vis, 'publica');
END $$;

CREATE OR REPLACE FUNCTION public.loja_set_visibilidade_precos(p_empresa_id uuid, p_visibilidade text)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_vis text;
BEGIN
  v_vis := LOWER(TRIM(COALESCE(p_visibilidade, '')));

  IF v_vis NOT IN ('publica', 'privada') THEN
    RAISE EXCEPTION 'Visibilidade invalida: use ''publica'' ou ''privada''.' USING ERRCODE = '22023';
  END IF;

  -- Somente o gestor/owner da empresa (ou o admin do SaaS) altera.
  IF NOT (
    public.loja_usuario_gestor_empresa(p_empresa_id)
    OR public.loja_admin_saas()
    OR COALESCE(auth.role(), 'service_role') = 'service_role'
  ) THEN
    RAISE EXCEPTION 'Somente o gestor da empresa pode alterar a visibilidade dos precos.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.companies
     SET visibilidade_precos = v_vis
   WHERE id = p_empresa_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Empresa nao encontrada.' USING ERRCODE = 'P0002';
  END IF;

  RETURN v_vis;
END $$;

REVOKE ALL ON FUNCTION public.loja_get_visibilidade_precos(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.loja_set_visibilidade_precos(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.loja_get_visibilidade_precos(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.loja_set_visibilidade_precos(uuid, text) TO authenticated, service_role;
