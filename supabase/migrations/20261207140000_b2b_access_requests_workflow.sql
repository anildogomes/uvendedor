-- =====================================================================
-- PORTAL B2B MULTIDISTRIBUIDORA — ETAPA 4
-- Cadastro global do lojista + solicitação e aprovação de acesso
-- =====================================================================
--
-- OBJETIVO
--   1. CADASTRO GLOBAL: o lojista usa a conta do Supabase Auth que já
--      tem; o perfil global (`customer_profiles`) é criado **uma única
--      vez** e vinculado ao usuário autenticado. Nenhuma conta é criada
--      por distribuidora e nenhum usuário do Auth é duplicado.
--   2. SOLICITAÇÃO: o lojista solicita acesso à loja acessada; o banco
--      devolve sempre o MESMO vínculo (nunca duplica solicitação).
--   3. DECISÃO: a PRÓPRIA distribuidora aprova, rejeita, bloqueia ou
--      reativa o acesso. A aprovação é SEMPRE manual — não existe
--      aprovação automática nem convite.
--   4. INDEPENDÊNCIA: decidir na distribuidora A não altera o
--      relacionamento com a distribuidora B.
--   5. MENSAGENS: o lojista consulta o estado do vínculo
--      (`b2b_customer_access_state`) e recebe a mensagem correspondente
--      (solicitação enviada / aguardando aprovação / acesso aprovado /
--      solicitação rejeitada / acesso bloqueado).
--
-- FUNÇÕES NOVAS
--   b2b_update_distributor_access(uuid, text, text)      decisão unificada
--   b2b_customer_access_state(uuid)                       estado do lojista
--   b2b_list_access_requests(uuid, text, text, int, int) fila da distribuidora
--   b2b_access_request_history(uuid)                     histórico do vínculo
--
-- FUNÇÕES REDEFINIDAS (sem quebrar a API existente)
--   b2b_can_decide_customer_access(uuid)   OWNER OU chave explícita
--                                          `manage_access_requests`
--   b2b_request_distributor_access(uuid)   regra controlada de
--                                          re-solicitação (bloqueio não
--                                          reabre; rejeição reabre sem
--                                          apagar o histórico)
--   b2b_decide_distributor_access(uuid, boolean, text)
--                                          casa com a nova API
--   b2b_distributor_customers_guard()      preserva o motivo da reativação
--
-- PERMISSÃO NOVA (`member_permissions.permission_key`)
--   `manage_access_requests` — permite a um perfil administrativo
--   explicitamente autorizado da PRÓPRIA distribuidora decidir os acessos.
--   Vendedores (SELLER) NUNCA recebem a permissão automaticamente.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Autorização da decisão: OWNER ou chave explícita
--    `manage_access_requests` (membro ativo da PRÓPRIA distribuidora).
--    Mesma semântica do hook `usePermission` do front (dono ou linha
--    explícita em `member_permissions`) — sem concessão automática.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_can_decide_customer_access(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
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
                  AND mp.permission_key = 'manage_access_requests'
                  AND mp.allowed
             )
       )
  );
$$;
REVOKE ALL ON FUNCTION public.b2b_can_decide_customer_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_can_decide_customer_access(uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_can_decide_customer_access(uuid) IS
  'Pode decidir acessos da distribuidora: OWNER (dono/gerente) ou membro com a permissão explícita manage_access_requests. Vendedores não recebem a permissão automaticamente.';

-- ---------------------------------------------------------------------
-- 2. Guarda do relacionamento — único ajuste: a REATIVAÇÃO
--    (blocked -> pending) preserva o motivo informado pelo administrador;
--    a nova solicitação do lojista (rejected/approved -> pending) zera a
--    marcação da decisão anterior.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_distributor_customers_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_cust_company uuid;
  v_cust_profile  uuid;
  v_old_status    public.distributor_customer_status;
  v_new_status    public.distributor_customer_status;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN
      RAISE EXCEPTION 'A distribuidora do relacionamento não pode ser alterada.'
        USING ERRCODE = '22023';
    END IF;
    IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
      RAISE EXCEPTION 'O lojista do relacionamento não pode ser alterado.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  IF NEW.linked_customer_id IS NOT NULL THEN
    SELECT c.company_id, c.customer_profile_id
      INTO v_cust_company, v_cust_profile
      FROM public.customers c
     WHERE c.id = NEW.linked_customer_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Cadastro comercial inexistente.'
        USING ERRCODE = '22023';
    END IF;

    IF v_cust_company <> NEW.company_id THEN
      RAISE EXCEPTION 'O cadastro comercial informado pertence a outra distribuidora.'
        USING ERRCODE = '22023';
    END IF;

    IF v_cust_profile IS NOT NULL AND v_cust_profile <> NEW.customer_id THEN
      RAISE EXCEPTION 'O cadastro comercial já está associado a outro perfil global.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  v_new_status := NEW.status;

  IF TG_OP = 'INSERT' THEN
    -- Toda solicitação nasce PENDENTE: a aprovação é sempre manual.
    NEW.status := 'pending'::public.distributor_customer_status;
    NEW.requested_at := COALESCE(NEW.requested_at, now());
    NEW.approved_at  := NULL;
    NEW.rejected_at  := NULL;
    NEW.blocked_at   := NULL;
    NEW.decided_by   := NULL;
    NEW.decision_reason := NULL;
    RETURN NEW;
  END IF;

  v_old_status := OLD.status;

  IF v_new_status IS DISTINCT FROM v_old_status THEN
    IF NOT (
         (v_old_status = 'pending'  AND v_new_status IN ('approved', 'rejected', 'blocked'))
      OR (v_old_status = 'approved' AND v_new_status IN ('blocked', 'rejected', 'pending'))
      OR (v_old_status = 'rejected' AND v_new_status IN ('pending', 'approved', 'blocked'))
      OR (v_old_status = 'blocked'  AND v_new_status IN ('pending', 'approved', 'rejected'))
    ) THEN
      RAISE EXCEPTION 'Transição de status não permitida: % -> %.', v_old_status, v_new_status
        USING ERRCODE = '22023';
    END IF;

    IF v_new_status = 'pending' THEN
      -- Nova solicitação: renova a data da solicitação.
      NEW.requested_at := now();
      NEW.decided_by   := NULL;
      IF v_old_status = 'blocked' THEN
        -- REATIVAÇÃO: o motivo informado pelo administrador é preservado
        -- (vai para o histórico junto com a transição).
        NEW.decision_reason := NULLIF(btrim(COALESCE(NEW.decision_reason, '')), '');
      ELSE
        -- Nova solicitação do lojista: zera a marcação da decisão anterior
        -- (o histórico append-only preserva a decisão e o motivo antigos).
        NEW.decision_reason := NULL;
      END IF;
    ELSE
      NEW.decided_by := auth.uid();
      CASE v_new_status
        WHEN 'approved' THEN NEW.approved_at := now();
        WHEN 'rejected' THEN NEW.rejected_at := now();
        WHEN 'blocked'  THEN NEW.blocked_at  := now();
      END CASE;
    END IF;
  END IF;

  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.b2b_distributor_customers_guard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_distributor_customers_guard() TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. Solicitação de acesso pelo lojista (regra controlada)
--    - SEMPRE o mesmo vínculo (nunca cria solicitação duplicada);
--    - `blocked` NÃO reabre pelo lojista (só a distribuidora reativa);
--    - `rejected` reabre como `pending`, SEM apagar o histórico anterior
--      (`rejected_at` preservado + `distributor_customer_status_history`);
--    - `approved`/`pending` devolvem o vínculo existente.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_request_distributor_access(p_company_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_profile      uuid;
  v_id           uuid;
  v_status       public.distributor_customer_status;
  v_profile_state text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado para solicitar acesso.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.b2b_company_accepts_access_requests(p_company_id) THEN
    RAISE EXCEPTION 'Esta loja não está disponível para novas solicitações.'
      USING ERRCODE = '22023';
  END IF;

  -- Perfil global do lojista: criado UMA ÚNICA VEZ (idempotente por
  -- `customer_profiles.user_id`) e vinculado ao usuário autenticado.
  v_profile := public.b2b_ensure_customer_profile();

  SELECT cp.status INTO v_profile_state
    FROM public.customer_profiles cp
   WHERE cp.id = v_profile;

  IF v_profile_state = 'blocked' THEN
    RAISE EXCEPTION 'Seu acesso ao portal está bloqueado. Fale com a distribuidora.'
      USING ERRCODE = '42501';
  END IF;

  SELECT dc.id, dc.status INTO v_id, v_status
    FROM public.distributor_customers dc
   WHERE dc.company_id = p_company_id
     AND dc.customer_id = v_profile;

  IF v_id IS NOT NULL THEN
    IF v_status IN ('pending', 'approved') THEN
      -- Solicitação em curso (ou acesso já liberado): devolve o MESMO
      -- vínculo — nunca duplica.
      RETURN v_id;
    END IF;

    IF v_status = 'blocked' THEN
      -- Bloqueio comercial: a reativação é decisão da DISTRIBUIDORA.
      RAISE EXCEPTION 'Seu acesso a esta distribuidora está bloqueado. Fale com a distribuidora para reativá-lo.'
        USING ERRCODE = '42501';
    END IF;

    -- REJEITADO -> nova tentativa (regra controlada):
    --   * reabre o MESMO vínculo como `pending` (sem linha duplicada);
    --   * renova a data da solicitação;
    --   * a rejeição anterior NÃO é apagada: `rejected_at` é preservado e
    --     o histórico append-only mantém status, responsável e motivo;
    --   * a decisão continua MANUAL: a distribuidora precisa aprovar.
    UPDATE public.distributor_customers
       SET status = 'pending'::public.distributor_customer_status,
           decision_reason = NULL
     WHERE id = v_id;
    RETURN v_id;
  END IF;

  INSERT INTO public.distributor_customers (company_id, customer_id, status)
  VALUES (p_company_id, v_profile, 'pending'::public.distributor_customer_status)
  RETURNING id INTO v_id;

  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.b2b_request_distributor_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_request_distributor_access(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 4. Decisão unificada (aprovar / rejeitar / bloquear / reativar)
--    Executada pelo administrador da PRÓPRIA distribuidora.
--    - Aprovar: `pending` (ou `rejected`) -> `approved`;
--    - Rejeitar: `pending` (ou `rejected`) -> `rejected` (motivo obrigatório);
--    - Bloquear: qualquer situação -> `blocked` (motivo obrigatório);
--    - Reativar: `blocked` -> `pending` (NUNCA aprovação automática:
--      o lojista volta para a fila e depende de uma nova aprovação).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_update_distributor_access(
  p_link_id uuid,
  p_action  text,
  p_reason  text DEFAULT NULL
)
RETURNS public.distributor_customer_status
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_company uuid;
  v_status  public.distributor_customer_status;
  v_action  text := lower(btrim(COALESCE(p_action, '')));
  v_reason  text := NULLIF(btrim(COALESCE(p_reason, '')), '');
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado para decidir um acesso.'
      USING ERRCODE = '42501';
  END IF;

  SELECT dc.company_id, dc.status INTO v_company, v_status
    FROM public.distributor_customers dc
   WHERE dc.id = p_link_id
     FOR UPDATE;

  IF v_company IS NULL THEN
    RAISE EXCEPTION 'Relacionamento inexistente.' USING ERRCODE = '22023';
  END IF;

  IF NOT public.b2b_can_decide_customer_access(v_company) THEN
    RAISE EXCEPTION 'Apenas o administrador desta distribuidora pode decidir o acesso.'
      USING ERRCODE = '42501';
  END IF;

  IF v_action NOT IN ('approve', 'reject', 'block', 'reactivate') THEN
    RAISE EXCEPTION 'Ação inválida. Use approve, reject, block ou reactivate.'
      USING ERRCODE = '22023';
  END IF;

  IF v_action = 'approve' THEN
    IF v_status NOT IN ('pending', 'rejected') THEN
      RAISE EXCEPTION 'Este relacionamento não está em análise (situação atual: %).', v_status
        USING ERRCODE = '22023';
    END IF;
  ELSIF v_action = 'reject' THEN
    IF v_status NOT IN ('pending', 'rejected') THEN
      RAISE EXCEPTION 'Só é possível rejeitar uma solicitação em análise (situação atual: %).', v_status
        USING ERRCODE = '22023';
    END IF;
    IF v_reason IS NULL THEN
      RAISE EXCEPTION 'Informe o motivo da rejeição.' USING ERRCODE = '22023';
    END IF;
  ELSIF v_action = 'block' THEN
    IF v_status = 'blocked' THEN
      RAISE EXCEPTION 'Este lojista já está bloqueado nesta distribuidora.'
        USING ERRCODE = '22023';
    END IF;
    IF v_reason IS NULL THEN
      RAISE EXCEPTION 'Informe o motivo do bloqueio.' USING ERRCODE = '22023';
    END IF;
  ELSIF v_action = 'reactivate' THEN
    IF v_status <> 'blocked' THEN
      RAISE EXCEPTION 'Só é possível reativar um lojista bloqueado (situação atual: %).', v_status
        USING ERRCODE = '22023';
    END IF;
    IF v_reason IS NULL THEN
      RAISE EXCEPTION 'Informe o motivo da reativação.' USING ERRCODE = '22023';
    END IF;
  END IF;

  UPDATE public.distributor_customers
     SET status = CASE
                     WHEN v_action = 'approve'     THEN 'approved'::public.distributor_customer_status
                     WHEN v_action = 'reject'     THEN 'rejected'::public.distributor_customer_status
                     WHEN v_action = 'block'      THEN 'blocked'::public.distributor_customer_status
                     WHEN v_action = 'reactivate' THEN 'pending'::public.distributor_customer_status
                   END,
         decision_reason = v_reason
   WHERE id = p_link_id
  RETURNING status INTO v_status;

  RETURN v_status;
END $$;
REVOKE ALL ON FUNCTION public.b2b_update_distributor_access(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_update_distributor_access(uuid, text, text) TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_update_distributor_access(uuid, text, text) IS
  'Decisão comercial sobre o acesso de um lojista: approve, reject, block ou reactivate. Exige OWNER ou a permissão explícita manage_access_requests da PRÓPRIA distribuidora.';

-- ---------------------------------------------------------------------
-- 5. Compatibilidade: a API antiga (aprovar/rejeitar) delega para a
--    nova, sem duplicar regra de negócio.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_decide_distributor_access(
  p_link_id uuid,
  p_approved boolean,
  p_reason  text DEFAULT NULL
)
RETURNS public.distributor_customer_status
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
BEGIN
  IF p_approved IS NULL THEN
    RAISE EXCEPTION 'Informe a decisão (aprovar ou rejeitar).'
      USING ERRCODE = '22023';
  END IF;

  RETURN public.b2b_update_distributor_access(
    p_link_id,
    CASE WHEN p_approved THEN 'approve' ELSE 'reject' END,
    p_reason
  );
END $$;
REVOKE ALL ON FUNCTION public.b2b_decide_distributor_access(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_decide_distributor_access(uuid, boolean, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 6. Estado do vínculo visto pelo lojista (loja virtual)
--    Devolve o estado + o motivo da decisão + o motivo da rejeição
--    anterior + se o lojista PODE solicitar (regra no banco).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_customer_access_state(p_company_id uuid)
RETURNS TABLE (
  status                   text,
  decision_reason          text,
  previous_reason          text,
  requested_at             timestamptz,
  decided_at               timestamptz,
  attempts                 integer,
  can_request              boolean,
  company_name             text,
  company_accepts_requests boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_profile        uuid;
  v_link           uuid;
  v_status         public.distributor_customer_status;
  v_reason         text;
  v_requested_at   timestamptz;
  v_approved_at    timestamptz;
  v_rejected_at    timestamptz;
  v_blocked_at     timestamptz;
  v_attempts       integer := 0;
  v_previous_reason text;
  v_profile_state  text;
  v_company_name   text;
  v_accepts        boolean := false;
  v_can_request    boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado para consultar o acesso.'
      USING ERRCODE = '42501';
  END IF;

  SELECT c.name INTO v_company_name
    FROM public.companies c
   WHERE c.id = p_company_id;

  v_accepts := public.b2b_company_accepts_access_requests(p_company_id);

  v_profile := public.b2b_current_customer_profile();

  IF v_profile IS NOT NULL THEN
    SELECT cp.status INTO v_profile_state
      FROM public.customer_profiles cp
     WHERE cp.id = v_profile;

    SELECT dc.id, dc.status, dc.decision_reason, dc.requested_at,
           dc.approved_at, dc.rejected_at, dc.blocked_at
      INTO v_link, v_status, v_reason, v_requested_at,
           v_approved_at, v_rejected_at, v_blocked_at
      FROM public.distributor_customers dc
     WHERE dc.company_id = p_company_id
       AND dc.customer_id = v_profile
     LIMIT 1;

    IF v_link IS NOT NULL THEN
      SELECT count(*)::integer INTO v_attempts
        FROM public.distributor_customer_status_history h
       WHERE h.distributor_customer_id = v_link
         AND h.new_status = 'pending';

      SELECT h.reason INTO v_previous_reason
        FROM public.distributor_customer_status_history h
       WHERE h.distributor_customer_id = v_link
         AND h.new_status = 'rejected'
       ORDER BY h.created_at DESC
       LIMIT 1;
    END IF;
  END IF;

  -- Regra de solicitação (no banco): só pede quem ainda não tem
  -- solicitação em curso nem acesso liberado; rejeitado pode tentar de
  -- novo; bloqueado depende da distribuidora.
  IF v_accepts AND COALESCE(v_profile_state, 'active') <> 'blocked' THEN
    IF v_status IS NULL OR v_status = 'rejected' THEN
      v_can_request := true;
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    COALESCE(v_status::text, 'none'),
    v_reason,
    v_previous_reason,
    v_requested_at,
    COALESCE(v_approved_at, v_rejected_at, v_blocked_at),
    v_attempts,
    v_can_request,
    v_company_name,
    v_accepts;
END $$;
REVOKE ALL ON FUNCTION public.b2b_customer_access_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_customer_access_state(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 7. Fila de solicitações da distribuidora
--    Filtro e paginação RODAM NO BANCO (regra do projeto).
--    Retorna também o total de linhas do filtro (`total_count`).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_list_access_requests(
  p_company_id uuid,
  p_status     text   DEFAULT NULL,
  p_search    text   DEFAULT NULL,
  p_limit     integer DEFAULT 25,
  p_offset    integer DEFAULT 0
)
RETURNS TABLE (
  link_id              uuid,
  customer_profile_id  uuid,
  customer_name        text,
  customer_email       text,
  customer_company     text,
  customer_phone       text,
  customer_document    text,
  status               public.distributor_customer_status,
  requested_at         timestamptz,
  approved_at          timestamptz,
  rejected_at          timestamptz,
  blocked_at           timestamptz,
  decided_at           timestamptz,
  decision_reason      text,
  linked_customer_id   uuid,
  linked_customer_name text,
  attempts             integer,
  history_count        bigint,
  total_count          bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_status public.distributor_customer_status := NULL;
  v_search text := NULLIF(btrim(COALESCE(p_search, '')), '');
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado para ver as solicitações.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.b2b_is_distributor_member(p_company_id) THEN
    RAISE EXCEPTION 'Você não faz parte desta distribuidora.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.b2b_can_decide_customer_access(p_company_id) THEN
    RAISE EXCEPTION 'Apenas o administrador desta distribuidora pode gerenciar as solicitações de acesso.'
      USING ERRCODE = '42501';
  END IF;

  IF p_status IS NOT NULL AND btrim(p_status) <> '' THEN
    BEGIN
      v_status := btrim(p_status)::public.distributor_customer_status;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'Situação inválida: %. Use pending, approved, rejected ou blocked.', p_status
        USING ERRCODE = '22023';
    END;
  END IF;

  RETURN QUERY
  SELECT
    dc.id,
    dc.customer_id,
    COALESCE(cp.name, ''),
    COALESCE(cp.email, ''),
    COALESCE(cp.company_name, ''),
    COALESCE(cp.phone, ''),
    COALESCE(cp.document, ''),
    dc.status,
    dc.requested_at,
    dc.approved_at,
    dc.rejected_at,
    dc.blocked_at,
    COALESCE(dc.approved_at, dc.rejected_at, dc.blocked_at),
    dc.decision_reason,
    dc.linked_customer_id,
    c.name,
    (SELECT count(*)::integer
       FROM public.distributor_customer_status_history h
      WHERE h.distributor_customer_id = dc.id
        AND h.new_status = 'pending'),
    (SELECT count(*)::bigint
       FROM public.distributor_customer_status_history h
      WHERE h.distributor_customer_id = dc.id),
    count(*) OVER ()::bigint
  FROM public.distributor_customers dc
  JOIN public.customer_profiles cp ON cp.id = dc.customer_id
  LEFT JOIN public.customers c ON c.id = dc.linked_customer_id
  WHERE dc.company_id = p_company_id
    AND (v_status IS NULL OR dc.status = v_status)
    AND (
         v_search IS NULL
      OR cp.name ILIKE '%' || v_search || '%'
      OR cp.email ILIKE '%' || v_search || '%'
      OR COALESCE(cp.company_name, '') ILIKE '%' || v_search || '%'
      OR COALESCE(cp.document, '') ILIKE '%' || v_search || '%'
      OR COALESCE(cp.phone, '') ILIKE '%' || v_search || '%'
    )
  ORDER BY
    CASE dc.status
      WHEN 'pending'  THEN 0
      WHEN 'approved' THEN 1
      WHEN 'rejected' THEN 2
      ELSE 3
    END,
    dc.requested_at DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 25), 1), 200)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
END $$;
REVOKE ALL ON FUNCTION public.b2b_list_access_requests(uuid, text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_list_access_requests(uuid, text, text, integer, integer) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 8. Histórico de um vínculo (visão da distribuidora)
--    Leitura pelo administrador da própria distribuidora.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_access_request_history(p_link_id uuid)
RETURNS TABLE (
  id              uuid,
  previous_status text,
  new_status      text,
  reason          text,
  customer_name   text,
  customer_email  text,
  decided_by_name text,
  created_at      timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_company uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado.' USING ERRCODE = '42501';
  END IF;

  SELECT dc.company_id INTO v_company
    FROM public.distributor_customers dc
   WHERE dc.id = p_link_id;

  IF v_company IS NULL THEN
    RAISE EXCEPTION 'Relacionamento inexistente.' USING ERRCODE = '22023';
  END IF;

  IF NOT public.b2b_can_decide_customer_access(v_company) THEN
    RAISE EXCEPTION 'Apenas o administrador desta distribuidora pode ver o histórico.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    h.id,
    h.previous_status::text,
    h.new_status::text,
    h.reason,
    h.customer_name,
    h.customer_email,
    h.decided_by_name,
    h.created_at
  FROM public.distributor_customer_status_history h
  WHERE h.distributor_customer_id = p_link_id
  ORDER BY h.created_at DESC;
END $$;
REVOKE ALL ON FUNCTION public.b2b_access_request_history(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_access_request_history(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 9. Índice de apoio à fila de solicitações (ordem por situação e data)
-- ---------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_distributor_customers_company_requested
  ON public.distributor_customers (company_id, requested_at DESC);
