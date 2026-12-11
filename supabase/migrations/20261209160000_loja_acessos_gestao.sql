-- -------------------------------------------------------------
-- Gestao das solicitacoes de acesso (acessos_loja) pelo gestor
--
-- Complementa `20261209120000_loja_acessos_visibilidade_precos.sql`
-- (tabela `acessos_loja`) e `20261209150000_loja_acesso_cnpj.sql`
-- (RPC de solicitacao do visitante).
--
--  - `loja_pode_gerenciar_acessos` -> o usuario atual e gestor da
--    distribuidora (OWNER, membro ATIVO com permissao de gestao ou
--    admin do SaaS);
--  - `loja_listar_acessos` -> lista as solicitacoes da PROPRIA empresa,
--    com filtro por status e busca por CNPJ / razao social / contato,
--    ja paginadas no banco;
--  - `loja_analisar_acesso` -> aprova / recusa / bloqueia / reativa uma
--    solicitacao, gravando `status`, `analisado_em` e `analisado_por`;
--  - `loja_contar_acessos_pendentes` -> contagem para o badge do menu.
--
-- Regra central: o gestor so enxerga e altera solicitacoes da PROPRIA
-- empresa, e essa verificacao acontece NO BANCO (RLS + RPC), nunca
-- apenas no frontend.
-- -------------------------------------------------------------

-- -------------------------------------------------------------
-- 1) Quem pode gerenciar as solicitacoes da empresa
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loja_pode_gerenciar_acessos(p_empresa_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_r boolean := false;
BEGIN
  IF p_empresa_id IS NULL THEN
    RETURN false;
  END IF;

  -- Administrador do SaaS (perfil com papel 'admin').
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'role'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM public.profiles p
       WHERE p.id = auth.uid() AND p.role::text = 'admin'
    ) THEN
      RETURN true;
    END IF;
  END IF;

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

COMMENT ON FUNCTION public.loja_pode_gerenciar_acessos(uuid) IS
  'Informa se o usuario atual pode gerenciar as solicitacoes de acesso da empresa informada.';

REVOKE ALL ON FUNCTION public.loja_pode_gerenciar_acessos(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.loja_pode_gerenciar_acessos(uuid) TO authenticated, service_role;

-- -------------------------------------------------------------
-- 2) Listagem das solicitacoes da propria empresa
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loja_listar_acessos(
  p_empresa_id uuid,
  p_status     text   DEFAULT NULL,
  p_busca      text   DEFAULT NULL,
  p_limite     integer DEFAULT 50,
  p_offset     integer DEFAULT 0
)
RETURNS TABLE (
  id            uuid,
  cnpj          text,
  razao_social  text,
  nome_contato  text,
  email         text,
  telefone      text,
  status        text,
  criado_em     timestamptz,
  analisado_em  timestamptz,
  total_count   bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limite  integer := LEAST(GREATEST(COALESCE(p_limite, 50), 1), 200);
  v_offset  integer := GREATEST(COALESCE(p_offset, 0), 0);
  v_busca   text    := btrim(COALESCE(p_busca, ''));
  v_digitos text    := regexp_replace(COALESCE(p_busca, ''), '\D', '', 'g');
BEGIN
  IF p_empresa_id IS NULL THEN
    RAISE EXCEPTION 'Empresa invalida.' USING ERRCODE = '22023';
  END IF;

  IF NOT public.loja_pode_gerenciar_acessos(p_empresa_id) THEN
    RAISE EXCEPTION 'Voce nao pode gerenciar as solicitacoes de acesso desta empresa.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.tables
                  WHERE table_schema = 'public' AND table_name = 'acessos_loja') THEN
    RETURN;
  END IF;

  RETURN QUERY EXECUTE $q$
    SELECT a.id,
           a.cnpj,
           a.razao_social,
           a.nome_contato,
           a.email,
           a.telefone,
           a.status,
           a.criado_em,
           a.analisado_em,
           (
             SELECT count(*)
               FROM public.acessos_loja x
              WHERE x.empresa_id = a.empresa_id
                AND ($1::text IS NULL OR x.status = $1::text)
                AND (
                     $2::text = ''
                  OR ($3::text <> ''
                      AND regexp_replace(COALESCE(x.cnpj, ''), '\D', '', 'g')
                          LIKE '%' || $3::text || '%')
                  OR COALESCE(x.razao_social, '') ILIKE '%' || $2::text || '%'
                  OR COALESCE(x.nome_contato, '') ILIKE '%' || $2::text || '%'
                )
           ) AS total_count
      FROM public.acessos_loja a
     WHERE a.empresa_id = $4
       AND ($1::text IS NULL OR a.status = $1::text)
       AND (
            $2::text = ''
         OR ($3::text <> ''
             AND regexp_replace(COALESCE(a.cnpj, ''), '\D', '', 'g')
                 LIKE '%' || $3::text || '%')
         OR COALESCE(a.razao_social, '') ILIKE '%' || $2::text || '%'
         OR COALESCE(a.nome_contato, '') ILIKE '%' || $2::text || '%'
       )
     ORDER BY (a.status = 'pendente') DESC, a.criado_em DESC
     LIMIT $5
     OFFSET $6
  $q$ USING p_status, v_busca, v_digitos, p_empresa_id, v_limite, v_offset;
END $$;

COMMENT ON FUNCTION public.loja_listar_acessos(uuid, text, text, integer, integer) IS
  'Lista as solicitacoes de acesso da propria empresa, com filtro por status e busca por CNPJ/razao social/contato.';

REVOKE ALL ON FUNCTION public.loja_listar_acessos(uuid, text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.loja_listar_acessos(uuid, text, text, integer, integer) TO authenticated, service_role;

-- -------------------------------------------------------------
-- 3) Analise da solicitacao (aprovar / recusar / bloquear / reativar)
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loja_analisar_acesso(
  p_acesso_id uuid,
  p_status    text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_empresa  uuid;
  v_atual    text;
  v_cnpj     text;
  v_usuario  uuid;
  v_destino  text := LOWER(TRIM(COALESCE(p_status, '')));
BEGIN
  IF p_acesso_id IS NULL THEN
    RAISE EXCEPTION 'Solicitacao invalida.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.tables
                  WHERE table_schema = 'public' AND table_name = 'acessos_loja') THEN
    RAISE EXCEPTION 'Solicitacoes de acesso ainda nao disponiveis no banco.'
      USING ERRCODE = '42883';
  END IF;

  SELECT a.empresa_id, a.status, a.cnpj, a.user_id
    INTO v_empresa, v_atual, v_cnpj, v_usuario
    FROM public.acessos_loja a
   WHERE a.id = p_acesso_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Solicitacao nao encontrada.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.loja_pode_gerenciar_acessos(v_empresa) THEN
    RAISE EXCEPTION 'Voce nao pode gerenciar as solicitacoes de acesso desta empresa.'
      USING ERRCODE = '42501';
  END IF;

  IF v_destino NOT IN ('aprovado', 'recusado', 'bloqueado', 'pendente') THEN
    RAISE EXCEPTION 'Situacao invalida: use aprovado, recusado, bloqueado ou pendente.'
      USING ERRCODE = '22023';
  END IF;

  -- Transicoes permitidas: as aprovacoes/decisoes partem de um pedido em
  -- aberto; a reativacao devolve um acesso recusado/bloqueado para a fila.
  IF v_destino IN ('aprovado', 'recusado', 'bloqueado') AND v_atual NOT IN ('pendente', 'aprovado', 'recusado', 'bloqueado') THEN
    RAISE EXCEPTION 'Situacao atual invalida.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.acessos_loja a
     SET status        = v_destino,
         analisado_em  = now(),
         analisado_por = auth.uid()
   WHERE a.id = p_acesso_id;

  -- Ao aprovar, o vinculo do solicitante com o CNPJ aprovado e garantir
  -- (outros usuarios da mesma empresa passam a ver os precos).
  IF v_destino = 'aprovado' AND v_usuario IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.tables
                  WHERE table_schema = 'public' AND table_name = 'acessos_loja_cnpj_links') THEN
    INSERT INTO public.acessos_loja_cnpj_links (empresa_id, cnpj, user_id)
    VALUES (v_empresa, v_cnpj, v_usuario)
    ON CONFLICT (empresa_id, cnpj, user_id) DO NOTHING;
  END IF;

  RETURN jsonb_build_object(
    'status', v_destino,
    'mensagem', CASE v_destino
      WHEN 'aprovado'   THEN 'Solicitacao aprovada: o lojista ja pode ver os precos da sua loja.'
      WHEN 'recusado'   THEN 'Solicitacao recusada.'
      WHEN 'bloqueado'  THEN 'Solicitacao bloqueada nesta distribuidora.'
      ELSE 'Solicitacao reativada e devolvida para a fila de aprovacao.'
    END
  );
END $$;

COMMENT ON FUNCTION public.loja_analisar_acesso(uuid, text) IS
  'Aprova, recusa, bloqueia ou reativa uma solicitacao de acesso da propria empresa (grava status, analisado_em e analisado_por).';

REVOKE ALL ON FUNCTION public.loja_analisar_acesso(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.loja_analisar_acesso(uuid, text) TO authenticated, service_role;

-- -------------------------------------------------------------
-- 4) Contagem de pendentes (badge do menu do gestor)
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loja_contar_acessos_pendentes(p_empresa_id uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total integer := 0;
BEGIN
  IF p_empresa_id IS NULL THEN
    RETURN 0;
  END IF;

  IF NOT public.loja_pode_gerenciar_acessos(p_empresa_id) THEN
    RETURN 0;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.tables
                  WHERE table_schema = 'public' AND table_name = 'acessos_loja') THEN
    RETURN 0;
  END IF;

  SELECT count(*) INTO v_total
    FROM public.acessos_loja a
   WHERE a.empresa_id = p_empresa_id
     AND a.status = 'pendente';

  RETURN COALESCE(v_total, 0);
END $$;

COMMENT ON FUNCTION public.loja_contar_acessos_pendentes(uuid) IS
  'Numero de solicitacoes de acesso pendentes da propria empresa (badge do menu).';

REVOKE ALL ON FUNCTION public.loja_contar_acessos_pendentes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.loja_contar_acessos_pendentes(uuid) TO authenticated, service_role;
