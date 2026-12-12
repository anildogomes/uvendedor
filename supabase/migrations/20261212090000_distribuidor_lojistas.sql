-- =============================================================================
-- DISTRIBUIDOR x LOJISTA — vínculo multi-tenant + preço privado por aprovação
-- =============================================================================
--
-- OBJETIVO
--   Separar a autenticação do Painel CRM (distribuidores/colaboradores) da
--   autenticação da Loja Virtual Privada (lojistas clientes):
--   - a tabela `distribuidor_lojistas` registra o VÍNCULO entre a
--     distribuidora e o lojista, com estado próprio ('pendente' | 'aprovado' |
--     'bloqueado'). O mesmo e-mail pode comprar de DISTINTAS distribuidoras,
--     com aprovação individual em cada uma (unicidade composta
--     (distribuidor_id, usuario_id));
--   - o preço da loja privada só é liberado quando existe sessão ativa E
--     vínculo 'aprovado' com AQUELA distribuidora — a máscara é aplicada NO
--     BANCO (a vitrine devolve `price = NULL`), nunca só no frontend/CSS;
--   - a gestão do vínculo (aprovar/bloquear) acontece no CRM da
--     distribuidora, sempre por RPC SECURITY DEFINER (o navegador nunca
--     decide o estado).
--
-- O QUE ESTA MIGRATION ENTREGA
--   1) `companies.store_type` ('public' | 'private') — tipo da loja virtual;
--      o default 'public' não altera nenhuma loja existente.
--   2) Tabela `distribuidor_lojistas` + RLS + policies + GRANTs.
--   3) RPCs: `loja_meu_vinculo`, `loja_solicitar_vinculo`,
--      `loja_listar_lojistas`, `loja_decidir_lojista`,
--      `loja_possui_vinculo_lojista`, `b2b_store_type`, `b2b_set_store_type`.
--   4) Extensão da máscara de preço (`loja_precos_publicos` /
--      `loja_acesso_aprovado` / `loja_meu_acesso`).
--
-- COMO RODAR
--   SQL Editor → New query → cole o arquivo INTEIRO → Run.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Tipo da loja virtual (pública x privada)
-- -----------------------------------------------------------------------------
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS store_type text NOT NULL DEFAULT 'public';

-- Restrição de domínio sem DO block (índice de expressão): aceita apenas
-- 'public' ou 'private'.
CREATE UNIQUE INDEX IF NOT EXISTS companies_store_type_check
  ON public.companies (((store_type = 'public') OR (store_type = 'private'))));

COMMENT ON COLUMN public.companies.store_type IS
  'Tipo da loja virtual: public (visitante anonimo ve o catalogo e o preco) ou private (preco liberado apenas para vinculo de lojista aprovado).';

GRANT SELECT (store_type) ON public.companies TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2) Helpers de autorização (usados em policies e nas RPCs)
-- -----------------------------------------------------------------------------

-- 2.1) Quem pode GERENCIAR os lojistas de uma distribuidora: dono (OWNER),
--      administrador da plataforma ou membro ATIVO com a permissão explícita
--      `manage_access_requests`. Nenhuma permissão é concedida automaticamente.
CREATE OR REPLACE FUNCTION public.loja_pode_gerenciar_lojistas(p_empresa_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
           (SELECT p.role::text = 'admin' FROM public.profiles p WHERE p.id = auth.uid()),
           false)
      OR public.has_company_role(p_empresa_id, 'OWNER'::membership_role)
      OR public.member_can(p_empresa_id, 'manage_access_requests');
$$;
REVOKE ALL ON FUNCTION public.loja_pode_gerenciar_lojistas(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_pode_gerenciar_lojistas(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.loja_pode_gerenciar_lojistas(uuid) IS
  'Pode listar e decidir o vinculo de lojistas da distribuidora: OWNER, admin da plataforma ou membro ativo com a permissao manage_access_requests.';

-- 2.2) O preço desta loja está liberado para o solicitante atual?
--      - equipe da distribuidora / administrador da plataforma: sempre;
--      - lojista com vinculo 'aprovado' em `distribuidor_lojistas`: sim;
--      - vinculo legado em `acessos_loja` com status 'aprovado': sim.
CREATE OR REPLACE FUNCTION public.loja_preco_liberado(p_empresa_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
           (SELECT p.role::text = 'admin' FROM public.profiles p WHERE p.id = auth.uid()),
           false)
      OR public.is_member_of(p_empresa_id)
      OR EXISTS (
           SELECT 1
             FROM public.distribuidor_lojistas dl
            WHERE dl.distribuidor_id = p_empresa_id
              AND dl.usuario_id = auth.uid()
              AND dl.status = 'aprovado'
         )
      OR EXISTS (
           SELECT 1
             FROM public.acessos_loja a
            WHERE a.empresa_id = p_empresa_id
              AND a.user_id = auth.uid()
              AND a.status = 'aprovado'
         )
      OR EXISTS (
           -- Legado: lojista já vinculado pela tabela `distributor_customers`
           -- (aprovado pela distribuidora).
           SELECT 1
             FROM public.customer_profiles cp
            WHERE cp.user_id = auth.uid()
              AND EXISTS (
                   SELECT 1
                     FROM public.distributor_customers dc
                    WHERE dc.company_id = p_empresa_id
                      AND dc.customer_id = cp.id
                      AND dc.status = 'approved'
                 )
         );
$$;
REVOKE ALL ON FUNCTION public.loja_preco_liberado(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_preco_liberado(uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.loja_preco_liberado(uuid) IS
  'O preco da loja pode ser exibido ao solicitante atual: equipe/admin ou lojista com vinculo aprovado (distribuidor_lojistas ou acessos_loja).';

-- -----------------------------------------------------------------------------
-- 3) Tabela de vinculo distribuidora x lojista
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.distribuidor_lojistas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  distribuidor_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  usuario_id uuid NOT NULL,
  nome_loja text,
  cnpj text,
  telefone text,
  status text NOT NULL DEFAULT 'pendente'
    CHECK (status IN ('pendente', 'aprovado', 'bloqueado')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT distribuidor_lojistas_unq UNIQUE (distribuidor_id, usuario_id)
);

COMMENT ON TABLE public.distribuidor_lojistas IS
  'Vinculo entre a distribuidora (empresa) e o lojista (usuario autenticado). Unico por (distribuidor_id, usuario_id): o mesmo e-mail pode comprar de varias distribuidoras, com aprovacao individual em cada uma.';

CREATE INDEX IF NOT EXISTS distribuidor_lojistas_distribuidor_idx
  ON public.distribuidor_lojistas (distribuidor_id);
CREATE INDEX IF NOT EXISTS distribuidor_lojistas_usuario_idx
  ON public.distribuidor_lojistas (usuario_id);
CREATE INDEX IF NOT EXISTS distributor_lojistas_status_idx
  ON public.distribuidor_lojistas (distribuidor_id, status);

ALTER TABLE public.distribuidor_lojistas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "lojista le o proprio vinculo" ON public.distribuidor_lojistas;
CREATE POLICY "lojista le o proprio vinculo"
  ON public.distribuidor_lojistas FOR SELECT TO authenticated
  USING (usuario_id = auth.uid());

DROP POLICY IF EXISTS "distribuidora le os lojistas vinculados" ON public.distribuidor_lojistas;
CREATE POLICY "distribuidora le os lojistas vinculados"
  ON public.distribuidor_lojistas FOR SELECT TO authenticated
  USING (public.loja_pode_gerenciar_lojistas(distribuidor_id));

GRANT SELECT ON public.distribuidor_lojistas TO authenticated;
GRANT ALL ON public.distribuidor_lojistas TO service_role;

-- -----------------------------------------------------------------------------
-- 4) RPCs do vinculo
-- -----------------------------------------------------------------------------

-- 4.1) Status do vinculo do lojista logado com a distribuidora.
CREATE OR REPLACE FUNCTION public.loja_meu_vinculo(p_distribuidor_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT dl.status
    FROM public.distribuidor_lojistas dl
   WHERE dl.distribuidor_id = p_distribuidor_id
     AND dl.usuario_id = auth.uid()
   LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.loja_meu_vinculo(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_meu_vinculo(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.loja_meu_vinculo(uuid) IS
  'Status do vinculo do lojista logado com a distribuidora: pendente | aprovado | bloqueado (null quando nao existe vinculo).';

-- 4.2) Detalhe do vinculo (status + dados da distribuidora) — usado pela tela
--      de acesso negado do CRM para o lojista.
CREATE OR REPLACE FUNCTION public.loja_meu_vinculo_detalhes()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    SELECT jsonb_build_object(
      'status', dl.status,
      'nome_loja', dl.nome_loja,
      'distribuidor_id', dl.distribuidor_id,
      'distribuidor_nome', c.store_display_name,
      'distribuidor_slug', c.slug,
      'distribuidor_logo_url', c.logo_url
    )
      FROM public.distribuidor_lojistas dl
      JOIN public.companies c ON c.id = dl.distribuidor_id
     WHERE dl.usuario_id = auth.uid()
     ORDER BY dl.updated_at DESC
     LIMIT 1
  ), 'null'::jsonb);
$$;
REVOKE ALL ON FUNCTION public.loja_meu_vinculo_detalhes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_meu_vinculo_detalhes() TO authenticated, service_role;
COMMENT ON FUNCTION public.loja_meu_vinculo_detalhes() IS
  'Vinculo mais recente do lojista logado (status e dados da distribuidora) ou null.';

-- 4.3) O usuario logado e lojista (possui algum vinculo em qualquer distribuidora)?
CREATE OR REPLACE FUNCTION public.loja_possui_vinculo_lojista()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.distribuidor_lojistas dl
     WHERE dl.usuario_id = auth.uid()
  );
$$;
REVOKE ALL ON FUNCTION public.loja_possui_vinculo_lojista() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_possui_vinculo_lojista() TO authenticated, service_role;
COMMENT ON FUNCTION public.loja_possui_vinculo_lojista() IS
  'O usuario logado possui vinculo de lojista em alguma distribuidora (logo nao deve acessar o Painel CRM).';

-- 4.4) Solicitar / vincular acesso (sempre entra como 'pendente').
CREATE OR REPLACE FUNCTION public.loja_solicitar_vinculo(
  p_distribuidor_id uuid,
  p_nome_loja       text,
  p_cnpj            text,
  p_telefone        text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existente text;
  v_empresa   uuid;
  v_nome      text := btrim(COALESCE(p_nome_loja, ''));
  v_cnpj      text := regexp_replace(COALESCE(p_cnpj, ''), '\D', '', 'g');
  v_telefone  text := btrim(COALESCE(p_telefone, ''));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'E necessario entrar na conta para solicitar o acesso.'
      USING ERRCODE = '42501';
  END IF;

  IF p_distribuidor_id IS NULL THEN
    RAISE EXCEPTION 'Distribuidora invalida.' USING ERRCODE = '22023';
  END IF;

  SELECT c.id INTO v_empresa
    FROM public.companies c
   WHERE c.id = p_distribuidor_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Distribuidora nao encontrada.' USING ERRCODE = 'P0002';
  END IF;

  IF v_nome = '' THEN
    RAISE EXCEPTION 'Informe o nome da loja.' USING ERRCODE = '22023';
  END IF;

  IF v_cnpj <> '' AND length(v_cnpj) <> 14 THEN
    RAISE EXCEPTION 'CNPJ invalido: informe os 14 digitos do CNPJ.' USING ERRCODE = '22023';
  END IF;

  SELECT dl.status INTO v_existente
    FROM public.distribuidor_lojistas dl
   WHERE dl.distribuidor_id = p_distribuidor_id
     AND dl.usuario_id = auth.uid()
   LIMIT 1;

  IF v_existente IS NOT NULL THEN
    -- Ja aprovado: nao regride. Ja bloqueado: continua bloqueado (o
    -- lojista precisa falar com a distribuidora).
    IF v_existente IN ('aprovado', 'bloqueado') THEN
      RETURN jsonb_build_object('status', v_existente, 'criado', false);
    END IF;

    UPDATE public.distribuidor_lojistas
       SET nome_loja = v_nome,
           cnpj = NULLIF(v_cnpj, ''),
           telefone = NULLIF(v_telefone, ''),
           status = 'pendente',
           updated_at = now()
     WHERE distribuidor_id = p_distribuidor_id
       AND usuario_id = auth.uid();

    RETURN jsonb_build_object('status', 'pendente', 'criado', false);
  END IF;

  INSERT INTO public.distribuidor_lojistas (
    distribuidor_id, usuario_id, nome_loja, cnpj, telefone, status
  )
  VALUES (
    p_distribuidor_id, auth.uid(), v_nome, NULLIF(v_cnpj, ''), NULLIF(v_telefone, ''), 'pendente'
  );

  RETURN jsonb_build_object('status', 'pendente', 'criado', true);
END;
$$;
REVOKE ALL ON FUNCTION public.loja_solicitar_vinculo(uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_solicitar_vinculo(uuid, text, text, text) TO authenticated, service_role;
COMMENT ON FUNCTION public.loja_solicitar_vinculo(uuid, text, text, text) IS
  'Cria (ou atualiza) o vinculo do lojista logado com a distribuidora, sempre com status pendente. Vínculos aprovados ou bloqueados nao sao rebaixados.';

-- 4.5) Listagem dos lojistas da distribuidora (filtro por status).
CREATE OR REPLACE FUNCTION public.loja_listar_lojistas(
  p_distribuidor_id uuid,
  p_status          text DEFAULT NULL,
  p_busca           text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  usuario_id uuid,
  nome_loja text,
  cnpj text,
  telefone text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  usuario_nome text,
  usuario_email text,
  total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status text := lower(btrim(COALESCE(p_status, '')));
  v_busca  text := lower(btrim(COALESCE(p_busca, '')));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'E necessario estar autenticado.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.loja_pode_gerenciar_lojistas(p_distribuidor_id) THEN
    RAISE EXCEPTION 'Voce nao tem permissao para gerenciar os lojistas desta distribuidora.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT dl.id,
         dl.usuario_id,
         dl.nome_loja,
         dl.cnpj,
         dl.telefone,
         dl.status,
         dl.created_at,
         dl.updated_at,
         pr.name,
         pr.email,
         count(*) OVER ()::bigint
    FROM public.distribuidor_lojistas dl
    LEFT JOIN public.profiles pr ON pr.id = dl.usuario_id
   WHERE dl.distribuidor_id = p_distribuidor_id
     AND (v_status = '' OR dl.status = v_status)
     AND (
           v_busca = ''
        OR COALESCE(dl.nome_loja, '') ILIKE '%' || v_busca || '%'
        OR COALESCE(dl.cnpj, '') ILIKE '%' || v_busca || '%'
        OR COALESCE(dl.telefone, '') ILIKE '%' || v_busca || '%'
        OR COALESCE(pr.name, '') ILIKE '%' || v_busca || '%'
        OR COALESCE(pr.email, '') ILIKE '%' || v_busca || '%'
     )
   ORDER BY CASE dl.status WHEN 'pendente' THEN 0 WHEN 'aprovado' THEN 1 ELSE 2 END,
            dl.updated_at DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.loja_listar_lojistas(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_listar_lojistas(uuid, text, text) TO authenticated, service_role;
COMMENT ON FUNCTION public.loja_listar_lojistas(uuid, text, text) IS
  'Lista os lojistas vinculados a distribuidora, com filtro por status e busca. Exige OWNER, admin ou permissao manage_access_requests.';

-- 4.6) Decidir o vinculo (aprovar / bloquear / voltar para pendente).
CREATE OR REPLACE FUNCTION public.loja_decidir_lojista(
  p_id     uuid,
  p_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status text := lower(btrim(COALESCE(p_status, '')));
  v_empresa uuid;
  v_atual  text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'E necessario estar autenticado.' USING ERRCODE = '42501';
  END IF;

  IF v_status NOT IN ('pendente', 'aprovado', 'bloqueado') THEN
    RAISE EXCEPTION 'Status invalido: %. Use pendente, aprovado ou bloqueado.', p_status
      USING ERRCODE = '22023';
  END IF;

  SELECT dl.distribuidor_id, dl.status INTO v_empresa, v_atual
    FROM public.distribuidor_lojistas dl
   WHERE dl.id = p_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vinculo nao encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.loja_pode_gerenciar_lojistas(v_empresa) THEN
    RAISE EXCEPTION 'Voce nao tem permissao para gerenciar os lojistas desta distribuidora.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.distribuidor_lojistas
     SET status = v_status,
         updated_at = now()
   WHERE id = p_id;

  RETURN jsonb_build_object('status', v_status, 'status_anterior', v_atual);
END;
$$;
REVOKE ALL ON FUNCTION public.loja_decidir_lojista(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_decidir_lojista(uuid, text) TO authenticated, service_role;
COMMENT ON FUNCTION public.loja_decidir_lojista(uuid, text) IS
  'Aprova, bloqueia ou devolve para pendente o vinculo de um lojista da distribuidora.';

-- -----------------------------------------------------------------------------
-- 5) Tipo da loja virtual — leitura e gravacao por RPC
-- -----------------------------------------------------------------------------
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
  'Tipo da loja virtual da empresa: public ou private.';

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
    RAISE EXCEPTION 'Tipo de loja virtual invalido: %. Use public ou private.', p_type
      USING ERRCODE = '22023';
  END IF;

  IF NOT public.loja_pode_gerenciar_lojistas(p_company_id) THEN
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
  'Define o tipo da loja virtual (public | private). Exige OWNER, admin ou a permissao manage_access_requests.';

-- -----------------------------------------------------------------------------
-- 6) Máscara de preço — a loja privada libera o preço só com vínculo aprovado
-- -----------------------------------------------------------------------------

-- 6.1) Acesso aprovado (equipe, admin ou vinculo de lojista aprovado).
CREATE OR REPLACE FUNCTION public.loja_acesso_aprovado(p_empresa_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.loja_preco_liberado(p_empresa_id);
$$;
REVOKE ALL ON FUNCTION public.loja_acesso_aprovado(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_acesso_aprovado(uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.loja_acesso_aprovado(uuid) IS
  'O solicitante atual tem acesso aprovado a loja (equipe, admin ou vinculo de lojista aprovado).';

-- 6.2) O preço é exibido?
--     - loja PRIVADA (store_type = 'private'): somente com vinculo aprovado;
--     - loja com precos privados (visibilidade_precos = 'privada'): somente
--       com vinculo aprovado;
--     - demais lojas: `companies.show_prices` decide.
CREATE OR REPLACE FUNCTION public.loja_precos_publicos(p_empresa_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_show boolean;
  v_vis  text;
  v_type text;
BEGIN
  IF p_empresa_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT COALESCE(c.show_prices, false),
         COALESCE(c.visibilidade_precos, 'publica'),
         COALESCE(c.store_type, 'public')
    INTO v_show, v_vis, v_type
    FROM public.companies c
   WHERE c.id = p_empresa_id;

  -- Loja PRIVADA (`store_type = 'private'`) ou preços privados
  -- (`visibilidade_precos = 'privada'`): só a equipe da distribuidora e o
  -- lojista com VÍNCULO APROVADO enxergam o preço.
  IF LOWER(COALESCE(v_type, 'public')) = 'private' THEN
    RETURN public.loja_preco_liberado(p_empresa_id);
  END IF;

  IF lower(btrim(COALESCE(v_vis, 'publica'))) = 'privada' THEN
    RETURN public.loja_preco_liberado(p_empresa_id);
  END IF;

  -- Demais lojas: a distribuidora não publica preço de tabela quando
  -- `show_prices = false` (o preço do lojista vem do canal PROTEGIDO
  -- `b2b_store_prices`, que aplica o preço negociado).
  IF NOT COALESCE(v_show, false) THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.loja_precos_publicos(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_precos_publicos(uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.loja_precos_publicos(uuid) IS
  'O preco da loja pode ser enviado ao solicitante: loja privada ou com precos privados exigem vinculo de lojista aprovado; demais lojas seguem companies.show_prices.';

-- 6.3) Status do acesso do visitante: considera o vinculo novo
--      (distribuidor_lojistas) e o legado (acessos_loja).
CREATE OR REPLACE FUNCTION public.loja_meu_acesso(p_empresa_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status text;
BEGIN
  IF p_empresa_id IS NULL OR auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT dl.status INTO v_status
    FROM public.distribuidor_lojistas dl
   WHERE dl.distribuidor_id = p_empresa_id
     AND dl.usuario_id = auth.uid()
   LIMIT 1;

  IF v_status IS NOT NULL THEN
    RETURN v_status;
  END IF;

  SELECT a.status INTO v_status
    FROM public.acessos_loja a
   WHERE a.empresa_id = p_empresa_id
     AND a.user_id = auth.uid()
   LIMIT 1;

  RETURN v_status;
END;
$$;
REVOKE ALL ON FUNCTION public.loja_meu_acesso(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_meu_acesso(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.loja_meu_acesso(uuid) IS
  'Status de acesso do visitante na loja (pendente | aprovado | recusado | bloqueado).';

-- -----------------------------------------------------------------------------
-- 7) Redefine a MÁSCARA REAL do catálogo (`loja_preco_visivel`)
--    Esta é a função usada por `obter_produtos_loja_pagina`,
--    `obter_produtos_loja_por_ids` e `b2b_cart_get`: é ela que decide se o
--    preço viaja ao navegador. Agora ela também reconhece o vínculo novo
--    (`distribuidor_lojistas.status = 'aprovado'`), mantendo o legado
--    (`acessos_loja` / `acessos_loja_cnpj_links`) e a liberação para a
--    equipe da distribuidora.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loja_preco_visivel(p_empresa_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_vis    text;
  v_show   boolean;
  v_tipo   text;
  v_acesso boolean := false;
  v_novo   boolean := false;
BEGIN
  IF p_empresa_id IS NULL THEN
    RETURN false;
  END IF;

  v_vis := NULL;
  v_show := true;
  v_tipo := NULL;
  BEGIN
    EXECUTE $q$
      SELECT c.visibilidade_precos, c.show_prices, c.store_type
        FROM public.companies c
       WHERE c.id = $1
    $q$ INTO v_vis, v_show, v_tipo USING p_empresa_id;
  EXCEPTION WHEN undefined_column THEN
    BEGIN
      EXECUTE 'SELECT c.show_prices, c.store_type FROM public.companies c WHERE c.id = $1'
        INTO v_show, v_tipo USING p_empresa_id;
    EXCEPTION WHEN undefined_column OR undefined_table THEN
      v_show := true;
      v_tipo := NULL;
    END;
  END;

  -- service_role vê tudo.
  IF COALESCE(auth.role(), 'service_role') = 'service_role' THEN
    RETURN true;
  END IF;

  -- Vínculo NOVO (distribuidor_lojistas) aprovado com esta distribuidora.
  BEGIN
    EXECUTE $q$
      SELECT EXISTS (
               SELECT 1
                 FROM public.distribuidor_lojistas dl
                WHERE dl.distribuidor_id = $1
                  AND dl.usuario_id = auth.uid()
                  AND dl.status = 'aprovado'
             )
    $q$ INTO v_novo USING p_empresa_id;
  EXCEPTION WHEN undefined_table THEN
    v_novo := false;
  END;
  v_novo := COALESCE(v_novo, false);

  -- Acesso legado aprovado (proprio ou via CNPJ aprovado).
  BEGIN
    EXECUTE $q$
      SELECT EXISTS (
               SELECT 1
                 FROM public.acessos_loja a
                WHERE a.empresa_id = $1
                  AND a.status = 'aprovado'
                  AND (
                       a.user_id = auth.uid()
                    OR EXISTS (
                         SELECT 1
                           FROM public.acessos_loja_cnpj_links l
                          WHERE l.empresa_id = a.empresa_id
                            AND l.cnpj = a.cnpj
                            AND l.user_id = auth.uid()
                       )
                  )
             )
    $q$ INTO v_acesso USING p_empresa_id;
  EXCEPTION WHEN undefined_table THEN
    v_acesso := false;
  END;
  v_acesso := COALESCE(v_acesso, false);

  -- Equipe da distribuidora / admin da plataforma.
  IF public.loja_pode_gerenciar_lojistas(p_empresa_id) THEN
    RETURN true;
  END IF;
  IF COALESCE(public.is_member_of(p_empresa_id), false) THEN
    RETURN true;
  END IF;

  -- Vínculo APROVADO (novo ou legado): o preço é liberado.
  IF v_novo OR v_acesso THEN
    RETURN true;
  END IF;

  -- Preços privados (`visibilidade_precos = 'privada'`): sem vínculo
  -- aprovado o preço NÃO viaja ao navegador.
  IF COALESCE(v_vis, 'publica') = 'privada' THEN
    RETURN false;
  END IF;

  -- A distribuidora não publica preços (`show_prices = false`).
  IF NOT COALESCE(v_show, true) THEN
    RETURN false;
  END IF;

  -- Loja PRIVADA (`store_type = 'private'`): o preço só é liberado para quem
  -- tem vínculo APROVADO com ESTA distribuidora. Não basta ter conta.
  IF LOWER(COALESCE(v_tipo, 'public')) IN ('private', 'privada') THEN
    RETURN false;
  END IF;

  RETURN true;
END $$;

COMMENT ON FUNCTION public.loja_preco_visivel(uuid) IS
  'Informa se o preco da loja pode ser exibido para o visitante atual (mascara de preco no banco, aplicada no catalogo e no carrinho).';

REVOKE ALL ON FUNCTION public.loja_preco_visivel(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_preco_visivel(uuid) TO anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 8) Canal do preço PROTEGIDO (`b2b_store_prices`)
--    Antes, na loja privada bastava ter conta de lojista para puxar o preço
--    negociado. Agora o preço protegido da loja privada exige vínculo
--    APROVADO com a distribuidora (`distribuidor_lojistas`), mantendo o
--    legado (`distributor_customers` aprovado) e a equipe da distribuidora.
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
  v_vinculo boolean := false;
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

  -- Vinculo NOVO aprovado com esta distribuidora.
  BEGIN
    EXECUTE $q$
      SELECT EXISTS (
               SELECT 1
                 FROM public.distribuidor_lojistas dl
                WHERE dl.distribuidor_id = $1
                  AND dl.usuario_id = auth.uid()
                  AND dl.status = 'aprovado'
             )
    $q$ INTO v_vinculo USING p_company_id;
  EXCEPTION WHEN undefined_table THEN
    v_vinculo := false;
  END;
  v_vinculo := COALESCE(v_vinculo, false);

  v_private := public.b2b_store_type(p_company_id) = 'private';

  IF v_private THEN
    -- Loja PRIVADA: o preço exige vinculo APROVADO com a distribuidora.
    IF NOT (v_vinculo OR v_approved) THEN
      RAISE EXCEPTION 'Acesso nao autorizado a esta distribuidora.'
        USING ERRCODE = '42501';
    END IF;
    -- Nota: mesmo quando a distribuidora nao publica precos (preco
    -- negociado por lista), o vinculo APROVADO (novo ou legado) enxerga o
    -- valor — o vinculo novo conta como aprovacao.
  ELSIF NOT (v_approved OR v_vinculo) THEN
    -- Loja COM precos privados (`visibilidade_precos = 'privada'`): o vinculo
    -- novo aprovado tambem libera o preco protegido.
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
  'Precos protegidos dos produtos informados. Exige lojista autenticado com vinculo aprovado (distribuidor_lojistas ou distributor_customers); nao aceita perfil vindo do navegador.';

-- -----------------------------------------------------------------------------
-- 9) Acesso à LOJA PRIVADA: o vínculo novo passa a valer
--    `b2b_store_private_access_granted` liberava a loja inteira (e a leitura
--    direta das linhas de `products`, com o preço de tabela) para qualquer
--    conta de lojista cadastrada. Agora a loja privada exige vínculo
--    APROVADO com a distribuidora — é o que fecha a leitura direta da
--    tabela de produtos para quem ainda não tem acesso.
-- -----------------------------------------------------------------------------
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
             FROM public.distribuidor_lojistas dl
            WHERE dl.distribuidor_id = p_company_id
              AND dl.usuario_id = auth.uid()
              AND dl.status = 'aprovado'
         )
    )
    OR (
      auth.uid() IS NOT NULL
      AND EXISTS (
           SELECT 1
             FROM public.customer_profiles cp
            WHERE cp.user_id = auth.uid()
              AND COALESCE(cp.status, 'active') <> 'blocked'
              AND EXISTS (
                   SELECT 1
                     FROM public.distributor_customers dc
                    WHERE dc.company_id = p_company_id
                      AND dc.customer_id = cp.id
                      AND dc.status = 'approved'
               )
         )
    );
$$;
REVOKE ALL ON FUNCTION public.b2b_store_private_access_granted(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_store_private_access_granted(uuid) TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.b2b_store_private_access_granted(uuid) IS
  'Acesso a loja privada: equipe da distribuidora, admin ou lojista com vinculo aprovado (distribuidor_lojistas ou distributor_customers).';

-- -----------------------------------------------------------------------------
-- 10) A VIEW do catálogo público NÃO é recriada aqui de propósito.
--     A view `store_catalog_public` (criada em migrations anteriores) tem
--     formatos diferentes conforme a versão aplicada, e um
--     `CREATE OR REPLACE VIEW` com colunas/tipos divergentes faria a
--     migration falhar. A segurança do preço não depende dela: todas as
--     variantes da view calculam a máscara do preço por FUNÇÃO, e essas
--     funções já foram redefinidas acima:
--       - `loja_precos_publicos` (seção 6.2) → usa `loja_preco_liberado`,
--         que reconhece `distribuidor_lojistas.status = 'aprovado'`;
--       - `b2b_store_private_access_granted` (seção 9) → exige vínculo
--         aprovado (ou equipe/admin) na loja privada;
--       - `loja_preco_visivel` (seção 7) → máscara única do carrinho e do
--         catálogo, também ciente do vínculo novo.
--     A RPC `obter_produtos_loja_pagina` / `obter_produtos_loja_por_ids`
--     (usadas pela vitrine) também passam por `loja_precos_publicos`.
-- -----------------------------------------------------------------------------
COMMENT ON VIEW public.store_catalog_public IS
  'Catalogo publico por loja: apenas dados publicos do produto. O preco vem como NULL quando a distribuidora nao publica precos, quando a loja e privada (store_type = private) ou quando os precos sao privados (visibilidade_precos = privada) e o visitante nao tem vinculo aprovado (distribuidor_lojistas / distributor_customers). Em lojas com store_access_mode = approval, so lojistas com vinculo aprovado (e a equipe da distribuidora) enxergam as linhas; em lojas privadas as LINHAS continuam visiveis para todos — apenas o preco e mascarado.';
