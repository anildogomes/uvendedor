-- =========================================================
-- CRM Comercial (Agendamentos) — ETAPA 6
-- Central de alertas, notificações automáticas, painel gerencial
-- "Desempenho comercial" e auditoria comercial.
--
-- Migration ADITIVA e idempotente:
--   - nenhuma tabela nova: reaproveita `crm_notifications`,
--     `service_interactions`, `crm_prospects` e os históricos
--     duráveis (`service_interaction_history`,
--     `crm_prospect_history`);
--   - nenhuma função duplicada: os alertas usam a infraestrutura de
--     notificações já existente e as regras de negócio permanecem
--     nas RPCs das etapas anteriores;
--   - nenhum registro é removido ou reescrito — apenas colunas
--     novas são preenchidas e o histórico é preservado;
--   - toda operação é validada no banco (empresa + perfil).
-- =========================================================

-- ---------------------------------------------------------------
-- 1. Notificações internas: colunas da central de alertas
--    (sem duplicar tabela — apenas amplia a mesma estrutura de
--    notificações já usada desde a ETAPA 2).
-- ---------------------------------------------------------------
ALTER TABLE public.crm_notifications
  ADD COLUMN IF NOT EXISTS dedupe_key text,
  ADD COLUMN IF NOT EXISTS viewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS prospect_id uuid REFERENCES public.crm_prospects(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS scheduled_at timestamptz,
  ADD COLUMN IF NOT EXISTS seller_type text,
  ADD COLUMN IF NOT EXISTS seller_name text,
  ADD COLUMN IF NOT EXISTS client_name text,
  ADD COLUMN IF NOT EXISTS action_kind text,
  ADD COLUMN IF NOT EXISTS action_label text,
  ADD COLUMN IF NOT EXISTS severity text NOT NULL DEFAULT 'info';

-- Domínio ampliado de tipos (os tipos das etapas anteriores seguem válidos).
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.crm_notifications'::regclass
      AND conname = 'crm_notifications_type_check'
  ) THEN
    ALTER TABLE public.crm_notifications DROP CONSTRAINT crm_notifications_type_check;
  END IF;

  ALTER TABLE public.crm_notifications
    ADD CONSTRAINT crm_notifications_type_check
    CHECK (type IN (
      'reagendamento', 'retorno_agendado', 'atendimento_criado',
      'vencido', 'imediato', 'hoje',
      'proximo', 'prospec_aguardando_contato', 'prospec_sem_acompanhamento'
    ));
END $$;

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.crm_notifications'::regclass
      AND conname = 'crm_notifications_severity_check'
  ) THEN
    ALTER TABLE public.crm_notifications DROP CONSTRAINT crm_notifications_severity_check;
  END IF;

  ALTER TABLE public.crm_notifications
    ADD CONSTRAINT crm_notifications_severity_check
    CHECK (severity IN ('info', 'atencao', 'critico'));
END $$;

-- Deduplicação: um alerta por compromisso/prospecção/ocorrência.
-- O índice é PARCIAL (apenas linhas com dedupe_key) para não afetar
-- as notificações históricas que não têm chave de deduplicação.
CREATE UNIQUE INDEX IF NOT EXISTS crm_notifications_dedupe_idx
  ON public.crm_notifications(company_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS crm_notifications_viewed_idx
  ON public.crm_notifications(company_id, viewed_at);
CREATE INDEX IF NOT EXISTS crm_notifications_user_idx
  ON public.crm_notifications(company_id, user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS crm_notifications_prospect_idx
  ON public.crm_notifications(prospect_id);

-- Leitura da central de alertas sempre filtrada por empresa e limitada
-- (§10 — consultas sem carregar o histórico integral).
CREATE INDEX IF NOT EXISTS crm_notifications_company_created_idx
  ON public.crm_notifications(company_id, created_at DESC);

-- ---------------------------------------------------------------
-- 2. Índices de desempenho dos indicadores gerenciais (§3, §4, §5, §7, §10)
--    As consultas são agregadas e sempre filtradas por empresa.
-- ---------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_service_interactions_company_kind_status_sched
  ON public.service_interactions(company_id, record_kind, status, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_service_interactions_company_assigned_completed
  ON public.service_interactions(company_id, assigned_to, completed_at DESC)
  WHERE record_kind = 'atendimento';

CREATE INDEX IF NOT EXISTS idx_service_interactions_company_assigned_kind
  ON public.service_interactions(company_id, assigned_to, record_kind, status);

CREATE INDEX IF NOT EXISTS idx_crm_prospects_company_owner_created
  ON public.crm_prospects(company_id, owner_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_crm_prospects_company_converted
  ON public.crm_prospects(company_id, converted_at DESC)
  WHERE status = 'convertido';

CREATE INDEX IF NOT EXISTS idx_crm_prospects_company_lost
  ON public.crm_prospects(company_id, lost_at DESC)
  WHERE status IN ('perdido', 'sem_interesse');

CREATE INDEX IF NOT EXISTS idx_crm_prospects_company_stage
  ON public.crm_prospects(company_id, status, owner_id);

-- ---------------------------------------------------------------
-- 3. Sincronização da central de alertas (§1 e §2)
--
--    Materializa os alertas a partir dos dados REAIS do banco:
--      - próximo compromisso (janela de proximidade);
--      - compromisso vencido (horário ultrapassado);
--      - retorno do dia;
--      - prospect aguardando contato;
--      - prospect sem acompanhamento recente (7 dias).
--
--    Regras:
--      - deduplicação por `dedupe_key` (um alerta por compromisso);
--      - o prospect NUNCA muda de status automaticamente — a falta
--        de acompanhamento é apenas um alerta gerencial;
--      - nada é enviado por WhatsApp/e-mail (sem integração autorizada).
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_sync_alerts(
  p_company uuid,
  p_minutes integer DEFAULT 15
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tz text;
  v_window integer := LEAST(GREATEST(COALESCE(p_minutes, 15), 1), 240);
  v_inserted integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.is_member_of(p_company) THEN
    RAISE EXCEPTION 'Sem acesso a esta empresa.' USING ERRCODE = '42501';
  END IF;

  SELECT co.timezone INTO v_tz FROM public.companies co WHERE co.id = p_company;
  v_tz := COALESCE(v_tz, 'America/Fortaleza');

  -- 3.1 Compromissos (agendamentos e retornos) — um alerta por
  --     compromisso, cujo tipo reflete a fase atual.
  INSERT INTO public.crm_notifications (
    company_id, user_id, interaction_id, type, title, body, dedupe_key,
    scheduled_at, seller_type, seller_name, client_name,
    action_kind, action_label, severity
  )
  SELECT
    p_company,
    COALESCE(si.assigned_to, si.created_by),
    si.id,
    CASE
      WHEN si.scheduled_at <= now() THEN 'vencido'
      WHEN si.scheduled_at <= now() + (v_window || ' minutes')::interval THEN 'proximo'
      ELSE 'hoje'
    END,
    CASE
      WHEN si.scheduled_at <= now() THEN 'Compromisso vencido'
      WHEN si.scheduled_at <= now() + (v_window || ' minutes')::interval THEN 'Próximo compromisso'
      ELSE 'Retorno do dia'
    END,
    COALESCE(cust.name, prospect.company_name, si.prospect_name, si.subject, 'Compromisso comercial'),
    -- Chave ESTÁVEL por compromisso: um reagendamento atualiza o
    -- mesmo alerta (não cria uma nova notificação duplicada).
    'compromisso:' || si.id::text,
    si.scheduled_at,
    si.seller_type,
    prof.name,
    COALESCE(cust.name, prospect.company_name, si.prospect_name),
    CASE WHEN si.record_kind = 'follow_up' THEN 'registrar_retorno' ELSE 'abrir_compromisso' END,
    CASE WHEN si.record_kind = 'follow_up' THEN 'Registrar retorno' ELSE 'Ver compromisso' END,
    CASE
      WHEN si.scheduled_at <= now() THEN 'critico'
      WHEN si.scheduled_at <= now() + (v_window || ' minutes')::interval THEN 'atencao'
      ELSE 'info'
    END
  FROM public.service_interactions si
  LEFT JOIN public.customers cust
    ON cust.id = si.customer_id AND cust.company_id = si.company_id
  LEFT JOIN public.crm_prospects prospect
    ON prospect.id = si.prospect_id
  LEFT JOIN public.profiles prof
    ON prof.id = si.assigned_to
  WHERE si.company_id = p_company
    AND si.record_kind IN ('agendamento', 'follow_up')
    AND si.status NOT IN ('concluido', 'cancelado')
    AND si.scheduled_at IS NOT NULL
    AND (
      si.scheduled_at <= now()
      OR si.scheduled_at <= now() + (v_window || ' minutes')::interval
      OR (si.scheduled_at AT TIME ZONE v_tz)::date = (now() AT TIME ZONE v_tz)::date
    )
  ON CONFLICT (company_id, dedupe_key) WHERE dedupe_key IS NOT NULL
  DO UPDATE SET
    -- O responsável e o tipo são reavaliados a cada sincronização
    -- (§2): transferência de responsabilidade e mudança de fase
    -- precisam refletir o estado atual do banco.
    user_id = EXCLUDED.user_id,
    type = EXCLUDED.type,
    title = EXCLUDED.title,
    body = EXCLUDED.body,
    scheduled_at = EXCLUDED.scheduled_at,
    seller_type = EXCLUDED.seller_type,
    seller_name = EXCLUDED.seller_name,
    client_name = EXCLUDED.client_name,
    action_kind = EXCLUDED.action_kind,
    action_label = EXCLUDED.action_label,
    severity = EXCLUDED.severity,
    viewed_at = CASE
      WHEN crm_notifications.type IS DISTINCT FROM EXCLUDED.type
        OR crm_notifications.scheduled_at IS DISTINCT FROM EXCLUDED.scheduled_at
      THEN NULL
      ELSE crm_notifications.viewed_at
    END;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  -- 3.2 Prospecções: aguardando contato e sem acompanhamento recente.
  --     Alerta gerencial — NUNCA altera a etapa do funil.
  INSERT INTO public.crm_notifications (
    company_id, user_id, prospect_id, type, title, body, dedupe_key,
    scheduled_at, seller_type, seller_name, client_name,
    action_kind, action_label, severity
  )
  SELECT
    p_company,
    COALESCE(p.owner_id, p.created_by),
    p.id,
    CASE
      WHEN p.first_contact_at IS NULL THEN 'prospec_aguardando_contato'
      ELSE 'prospec_sem_acompanhamento'
    END,
    CASE
      WHEN p.first_contact_at IS NULL THEN 'Prospecção aguardando contato'
      ELSE 'Prospecção sem acompanhamento recente'
    END,
    CASE
      WHEN p.first_contact_at IS NULL
        THEN 'Cadastrada há ' || (EXTRACT(DAY FROM (now() - p.created_at))::int)::text
             || ' dia(s) sem nenhum contato registrado.'
      -- COALESCE: quando ainda não há atendimento concluído, o
      -- "último contato" é o próprio primeiro contato (§3.2).
      ELSE 'Último contato há '
           || (EXTRACT(DAY FROM (now() - COALESCE(last_contact.contact_at, p.first_contact_at)))::int)::text
           || ' dia(s).'
    END,
    -- Chave ESTÁVEL por prospecção: um novo contato atualiza o mesmo
    -- alerta gerencial (nunca duplica a notificação).
    'prospec:' || p.id::text,
    p.next_contact_at,
    COALESCE(p.seller_type, sp.seller_type),
    prof.name,
    p.company_name,
    'abrir_prospec',
    'Abrir prospecção',
    'atencao'
  FROM public.crm_prospects p
  LEFT JOIN public.crm_seller_profiles sp
    ON sp.user_id = p.owner_id
  LEFT JOIN public.profiles prof
    ON prof.id = p.owner_id
  LEFT JOIN LATERAL (
    SELECT max(si.completed_at) AS contact_at
    FROM public.service_interactions si
    WHERE si.company_id = p.company_id
      AND si.prospect_id = p.id
      AND si.status = 'concluido'
      AND si.completed_at IS NOT NULL
  ) last_contact ON true
  WHERE p.company_id = p_company
    AND p.status IN ('novo', 'primeiro_contato', 'em_negociacao', 'aguardando_retorno')
    AND (
      -- aguardando contato: nunca houve contato em 7 dias
      (p.first_contact_at IS NULL AND p.created_at <= now() - interval '7 days')
      -- sem acompanhamento: último contato há mais de 7 dias
      OR (
        p.first_contact_at IS NOT NULL
        AND COALESCE(last_contact.contact_at, p.first_contact_at) <= now() - interval '7 days'
      )
    )
  ON CONFLICT (company_id, dedupe_key) WHERE dedupe_key IS NOT NULL
  DO UPDATE SET
    -- Responsável e tipo reavaliados (§2): a mudança de etapa do
    -- funil precisa refletir o estado atual do banco.
    user_id = EXCLUDED.user_id,
    type = EXCLUDED.type,
    title = EXCLUDED.title,
    body = EXCLUDED.body,
    scheduled_at = EXCLUDED.scheduled_at,
    seller_type = EXCLUDED.seller_type,
    seller_name = EXCLUDED.seller_name,
    client_name = EXCLUDED.client_name,
    action_kind = EXCLUDED.action_kind,
    action_label = EXCLUDED.action_label,
    severity = EXCLUDED.severity,
    viewed_at = CASE
      WHEN crm_notifications.type IS DISTINCT FROM EXCLUDED.type THEN NULL
      ELSE crm_notifications.viewed_at
    END;

  -- 3.3 Enriquece as notificações já existentes (criadas pelas RPCs das
  --     etapas anteriores) sem duplicá-las: dedupe_key + dados de
  --     cliente, vendedor e horário.
  UPDATE public.crm_notifications n
     SET client_name = COALESCE(n.client_name, cust.name, prospect.company_name, si.prospect_name),
         seller_name = COALESCE(n.seller_name, prof.name),
         seller_type = COALESCE(n.seller_type, si.seller_type),
         scheduled_at = COALESCE(n.scheduled_at, si.scheduled_at),
         action_kind = COALESCE(n.action_kind, 'abrir_compromisso'),
         action_label = COALESCE(n.action_label, 'Ver compromisso'),
         severity = COALESCE(n.severity, 'info'),
         dedupe_key = COALESCE(n.dedupe_key, 'notificacao:' || n.id::text)
    FROM public.service_interactions si
    LEFT JOIN public.customers cust
      ON cust.id = si.customer_id AND cust.company_id = si.company_id
    LEFT JOIN public.crm_prospects prospect
      ON prospect.id = si.prospect_id
    LEFT JOIN public.profiles prof
      ON prof.id = si.assigned_to
   WHERE n.interaction_id = si.id
     AND n.company_id = p_company
     AND (
       n.client_name IS NULL OR n.seller_name IS NULL
       OR n.scheduled_at IS NULL OR n.dedupe_key IS NULL
     );

  RETURN v_inserted;
END $$;
REVOKE ALL ON FUNCTION public.crm_sync_alerts(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_sync_alerts(uuid, integer) TO authenticated, service_role;

-- ---------------------------------------------------------------
-- 4. Central de alertas (§1)
--    Leitura única: tipo, cliente/prospect, vendedor responsável,
--    data/hora, descrição e ação correspondente.
--
--    Regras de visibilidade:
--      - gestor (OWNER/gerente/manage_crm): toda a empresa;
--      - vendedor: apenas os alertas que lhe são responsáveis;
--      - alertas de compromissos concluídos/cancelados e de
--        prospecções encerradas são ocultados (a visualização do
--        alerta NÃO conclui o compromisso).
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_alerts_center(p_company uuid)
RETURNS TABLE (
  id uuid,
  type text,
  title text,
  body text,
  client_name text,
  seller_name text,
  seller_type text,
  scheduled_at timestamptz,
  created_at timestamptz,
  viewed_at timestamptz,
  severity text,
  action_kind text,
  action_label text,
  interaction_id uuid,
  prospect_id uuid,
  status_derived text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public AS $$
  WITH cfg AS (
    SELECT COALESCE(
      (SELECT co.timezone FROM public.companies co WHERE co.id = p_company),
      'America/Fortaleza'
    ) AS tz
  ),
  base AS (
    SELECT
      n.id,
      n.type,
      n.title,
      n.body,
      n.client_name,
      n.seller_name,
      n.seller_type,
      n.scheduled_at,
      n.created_at,
      n.viewed_at,
      n.severity,
      n.action_kind,
      n.action_label,
      n.interaction_id,
      n.prospect_id,
      n.user_id,
      si.status::text AS interaction_status,
      si.scheduled_at AS interaction_scheduled_at,
      p.status::text AS prospect_status,
      p.first_contact_at AS prospect_first_contact_at,
      p.created_at AS prospect_created_at,
      lc.last_contact_at
    FROM public.crm_notifications n
    LEFT JOIN public.service_interactions si
      ON si.id = n.interaction_id AND si.company_id = n.company_id
    LEFT JOIN public.crm_prospects p
      ON p.id = n.prospect_id AND p.company_id = n.company_id
    LEFT JOIN LATERAL (
      SELECT max(si2.completed_at) AS last_contact_at
        FROM public.service_interactions si2
       WHERE si2.company_id = p.company_id
         AND si2.prospect_id = p.id
         AND si2.status = 'concluido'
         AND si2.completed_at IS NOT NULL
    ) lc ON p.id IS NOT NULL
    WHERE n.company_id = p_company
  )
  SELECT
    b.id, b.type, b.title, b.body, b.client_name, b.seller_name, b.seller_type,
    COALESCE(b.interaction_scheduled_at, b.scheduled_at) AS scheduled_at,
    b.created_at, b.viewed_at, b.severity, b.action_kind,
    b.action_label, b.interaction_id, b.prospect_id,
    CASE
      WHEN b.interaction_id IS NULL THEN NULL
      WHEN b.interaction_status IN ('concluido', 'cancelado') THEN b.interaction_status
      WHEN b.interaction_scheduled_at IS NOT NULL AND b.interaction_scheduled_at <= now() THEN 'vencido'
      ELSE b.interaction_status
    END AS status_derived
  FROM base b
  CROSS JOIN cfg
  WHERE (
      public.crm_can_manage_company(p_company)
      OR b.user_id = auth.uid()
      OR EXISTS (
        SELECT 1 FROM public.service_interactions si2
        WHERE si2.id = b.interaction_id
          AND (si2.assigned_to = auth.uid() OR si2.created_by = auth.uid())
      )
      OR EXISTS (
        SELECT 1 FROM public.crm_prospects p2
        WHERE p2.id = b.prospect_id
          AND (p2.owner_id = auth.uid() OR p2.created_by = auth.uid())
      )
    )
    AND (
      (b.interaction_id IS NOT NULL AND b.interaction_status NOT IN ('concluido', 'cancelado'))
      OR (b.prospect_id IS NOT NULL
          AND b.prospect_status IN ('novo', 'primeiro_contato', 'em_negociacao', 'aguardando_retorno'))
      OR (b.interaction_id IS NULL AND b.prospect_id IS NULL)
    )
    -- Alertas materializados pela sincronização só valem enquanto o
    -- registro VIVO ainda exigiria atenção (§13 — alertas obsoletos):
    --   - compromisso reagendado para fora da janela deixa de aparecer;
    --   - prospecção que recebeu contato deixa de "sem acompanhamento";
    --   - os demais tipos (eventos: reagendamento, atendimento criado,
    --     retorno agendado) continuam visíveis normalmente.
    AND (
      (
        b.type IN ('vencido', 'proximo', 'hoje')
        AND b.interaction_id IS NOT NULL
        AND b.interaction_status NOT IN ('concluido', 'cancelado')
        AND b.interaction_scheduled_at IS NOT NULL
        AND (
          b.interaction_scheduled_at <= now()
          OR b.interaction_scheduled_at <= now() + interval '240 minutes'
          OR (b.interaction_scheduled_at AT TIME ZONE cfg.tz)::date = (now() AT TIME ZONE cfg.tz)::date
        )
      )
      OR (
        b.type = 'prospec_aguardando_contato'
        AND b.prospect_id IS NOT NULL
        AND b.prospect_first_contact_at IS NULL
        AND b.prospect_created_at <= now() - interval '7 days'
      )
      OR (
        b.type = 'prospec_sem_acompanhamento'
        AND b.prospect_id IS NOT NULL
        AND b.prospect_first_contact_at IS NOT NULL
        AND COALESCE(b.last_contact_at, b.prospect_first_contact_at) <= now() - interval '7 days'
      )
      OR b.type NOT IN (
        'vencido', 'proximo', 'hoje',
        'prospec_aguardando_contato', 'prospec_sem_acompanhamento'
      )
    )
  ORDER BY
    CASE b.severity WHEN 'critico' THEN 1 WHEN 'atencao' THEN 2 ELSE 3 END,
    COALESCE(b.interaction_scheduled_at, b.scheduled_at) NULLS LAST,
    b.created_at DESC
  LIMIT 300;
$$;
REVOKE ALL ON FUNCTION public.crm_alerts_center(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_alerts_center(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------
-- 5. Marcar alerta como visto (§1)
--    "Visto" é apenas estado de leitura: não conclui o compromisso
--    nem altera a etapa da prospecção.
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_set_alert_viewed(
  p_company uuid,
  p_notification uuid,
  p_viewed boolean DEFAULT true
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.crm_notifications%ROWTYPE;
  v_at timestamptz;
BEGIN
  IF v_uid IS NULL OR NOT public.is_member_of(p_company) THEN
    RAISE EXCEPTION 'Sem acesso a esta empresa.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM public.crm_notifications
   WHERE id = p_notification AND company_id = p_company FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Alerta não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    public.crm_can_manage_company(p_company)
    OR v_row.user_id = v_uid
    OR EXISTS (
      SELECT 1 FROM public.service_interactions si
      WHERE si.id = v_row.interaction_id
        AND (si.assigned_to = v_uid OR si.created_by = v_uid)
    )
    OR EXISTS (
      SELECT 1 FROM public.crm_prospects p
      WHERE p.id = v_row.prospect_id
        AND (p.owner_id = v_uid OR p.created_by = v_uid)
    )
  ) THEN
    RAISE EXCEPTION 'Sem permissão para marcar este alerta como visto.' USING ERRCODE = '42501';
  END IF;

  v_at := CASE WHEN COALESCE(p_viewed, true) THEN now() ELSE NULL END;

  UPDATE public.crm_notifications
     SET viewed_at = v_at
   WHERE id = p_notification;

  RETURN v_at;
END $$;
REVOKE ALL ON FUNCTION public.crm_set_alert_viewed(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_set_alert_viewed(uuid, uuid, boolean) TO authenticated, service_role;

-- ---------------------------------------------------------------
-- 6. Painel gerencial "Desempenho comercial" (§3, §4, §5 e §7)
--
--    Uma única função agregada devolve:
--      - KPIs do período;
--      - ranking por vendedor;
--      - índices de qualidade;
--      - séries dos gráficos.
--
--    Todos os dados vêm de consultas agregadas no banco (sem
--    carregar atendimentos/históricos integrais).
--
--    Permissões (§8): quem não é gestor tem o escopo FORÇADO para
--    os próprios registros (vendedor = auth.uid()).
--
--    Fórmulas (documentadas no relatório técnico):
--      taxa de conversão      = convertidos / (convertidos + perdidas) * 100
--      índice de conversão    = convertidos / (convertidos + perdidas) * 100
--      cumprimento dos retornos = follow-ups concluídos no prazo /
--                                 follow-ups concluídos no período * 100
--      índice de pendências vencidas = compromissos vencidos /
--                                      compromissos do período * 100
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_management_dashboard(
  p_company uuid,
  p_start timestamptz,
  p_end timestamptz,
  p_seller uuid DEFAULT NULL,
  p_seller_type text DEFAULT NULL,
  p_channel text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_stage text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tz text;
  v_seller uuid;
  v_seller_type text := NULLIF(btrim(COALESCE(p_seller_type, '')), '');
  v_channel text := NULLIF(btrim(COALESCE(p_channel, '')), '');
  v_status text := NULLIF(btrim(COALESCE(p_status, '')), '');
  v_stage text := NULLIF(btrim(COALESCE(p_stage, '')), '');
  v_start timestamptz := COALESCE(p_start, now() - interval '30 days');
  v_end timestamptz := COALESCE(p_end, now());
  v_atendimentos integer := 0;
  v_prospeccoes integer := 0;
  v_convertidos integer := 0;
  v_perdidas integer := 0;
  v_vencidos integer := 0;
  v_compromissos integer := 0;
  v_fu_concluidos integer := 0;
  v_fu_cumpridos integer := 0;
  v_fu_pendentes integer := 0;
  v_kpis jsonb;
  v_qualidade jsonb;
  v_ranking jsonb;
  v_series jsonb;
  v_produtividade jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_member_of(p_company) THEN
    RAISE EXCEPTION 'Sem acesso a esta empresa.' USING ERRCODE = '42501';
  END IF;

  -- Escopo: gestor vê a empresa; vendedor comum vê apenas o próprio.
  v_seller := p_seller;
  IF NOT public.crm_can_manage_company(p_company) THEN
    v_seller := v_uid;
  END IF;

  SELECT co.timezone INTO v_tz FROM public.companies co WHERE co.id = p_company;
  v_tz := COALESCE(v_tz, 'America/Fortaleza');

  -- 6.1 Atendimentos realizados (record_kind = 'atendimento' concluído).
  SELECT count(*)::int INTO v_atendimentos
    FROM public.service_interactions si
   WHERE si.company_id = p_company
     AND si.record_kind = 'atendimento'
     AND si.status = 'concluido'
     AND si.completed_at >= v_start AND si.completed_at < v_end
     AND (v_seller IS NULL OR si.assigned_to = v_seller)
     AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
     AND (v_channel IS NULL OR si.channel::text = v_channel);

  -- 6.2 Prospecções realizadas (cadastros criados no período).
  SELECT count(*)::int INTO v_prospeccoes
    FROM public.crm_prospects p
    LEFT JOIN public.crm_seller_profiles sp ON sp.user_id = p.owner_id
   WHERE p.company_id = p_company
     AND p.created_at >= v_start AND p.created_at < v_end
     AND (v_seller IS NULL OR p.owner_id = v_seller)
     AND (v_seller_type IS NULL OR COALESCE(p.seller_type, sp.seller_type) = v_seller_type)
     AND (
       v_stage IS NULL
       OR (v_stage = 'perdidas' AND p.status IN ('perdido', 'sem_interesse'))
       OR p.status::text = v_stage
     );

  -- 6.3 Clientes convertidos (atribuição: responsável pela oportunidade).
  SELECT count(*)::int INTO v_convertidos
    FROM public.crm_prospects p
    LEFT JOIN public.crm_seller_profiles sp ON sp.user_id = p.owner_id
   WHERE p.company_id = p_company
     AND p.status = 'convertido'
     AND p.converted_at >= v_start AND p.converted_at < v_end
     AND (v_seller IS NULL OR p.owner_id = v_seller)
     AND (v_seller_type IS NULL OR COALESCE(p.seller_type, sp.seller_type) = v_seller_type);

  -- 6.4 Oportunidades perdidas.
  SELECT count(*)::int INTO v_perdidas
    FROM public.crm_prospects p
    LEFT JOIN public.crm_seller_profiles sp ON sp.user_id = p.owner_id
   WHERE p.company_id = p_company
     AND p.status IN ('perdido', 'sem_interesse')
     AND p.lost_at >= v_start AND p.lost_at < v_end
     AND (v_seller IS NULL OR p.owner_id = v_seller)
     AND (v_seller_type IS NULL OR COALESCE(p.seller_type, sp.seller_type) = v_seller_type);

  -- 6.5 Compromissos do período (denominador do índice de pendências).
  SELECT count(*)::int INTO v_compromissos
    FROM public.service_interactions si
   WHERE si.company_id = p_company
     AND si.record_kind IN ('agendamento', 'follow_up')
     AND si.scheduled_at >= v_start AND si.scheduled_at < v_end
     AND (v_seller IS NULL OR si.assigned_to = v_seller)
     AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
     AND (v_channel IS NULL OR si.channel::text = v_channel)
     AND (
       v_status IS NULL
       OR (v_status = 'pendente' AND si.status NOT IN ('concluido', 'cancelado')
           AND (si.scheduled_at IS NULL OR si.scheduled_at > now()))
       OR (v_status = 'vencido' AND si.status NOT IN ('concluido', 'cancelado')
           AND si.scheduled_at <= now())
       OR (v_status = 'concluido' AND si.status = 'concluido')
       OR (v_status = 'cancelado' AND si.status = 'cancelado')
       OR si.status::text = v_status
     );

  -- 6.6 Compromissos vencidos (horário ultrapassado, ainda pendentes).
  SELECT count(*)::int INTO v_vencidos
    FROM public.service_interactions si
   WHERE si.company_id = p_company
     AND si.record_kind IN ('agendamento', 'follow_up')
     AND si.scheduled_at >= v_start AND si.scheduled_at < v_end
     AND si.scheduled_at <= now()
     AND si.status NOT IN ('concluido', 'cancelado')
     AND (v_seller IS NULL OR si.assigned_to = v_seller)
     AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
     AND (v_channel IS NULL OR si.channel::text = v_channel)
     AND (
       v_status IS NULL
       OR v_status IN ('pendente', 'vencido')
       OR si.status::text = v_status
     );

  -- 6.7 Follow-ups concluídos no período.
  SELECT count(*)::int INTO v_fu_concluidos
    FROM public.service_interactions si
   WHERE si.company_id = p_company
     AND si.record_kind = 'follow_up'
     AND si.status = 'concluido'
     AND si.completed_at >= v_start AND si.completed_at < v_end
     AND (v_seller IS NULL OR si.assigned_to = v_seller)
     AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
     AND (v_channel IS NULL OR si.channel::text = v_channel);

  -- 6.8 Follow-ups concluídos no prazo (realizados no dia previsto).
  SELECT count(*)::int INTO v_fu_cumpridos
    FROM public.service_interactions si
   WHERE si.company_id = p_company
     AND si.record_kind = 'follow_up'
     AND si.status = 'concluido'
     AND si.completed_at >= v_start AND si.completed_at < v_end
     AND si.scheduled_at IS NOT NULL
     AND (si.completed_at AT TIME ZONE v_tz)::date <= (si.scheduled_at AT TIME ZONE v_tz)::date
     AND (v_seller IS NULL OR si.assigned_to = v_seller)
     AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
     AND (v_channel IS NULL OR si.channel::text = v_channel);

  -- 6.9 Follow-ups pendentes (agendados no período e em aberto).
  SELECT count(*)::int INTO v_fu_pendentes
    FROM public.service_interactions si
   WHERE si.company_id = p_company
     AND si.record_kind = 'follow_up'
     AND si.scheduled_at >= v_start AND si.scheduled_at < v_end
     AND si.status NOT IN ('concluido', 'cancelado')
     AND (v_seller IS NULL OR si.assigned_to = v_seller)
     AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
     AND (v_channel IS NULL OR si.channel::text = v_channel)
     AND (
       v_status IS NULL
       OR v_status IN ('pendente', 'vencido')
       OR si.status::text = v_status
     );

  -- 6.10 Ranking por vendedor (§4).
  SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.nome), '[]'::jsonb) INTO v_ranking
  FROM (
    WITH att AS (
      SELECT si.assigned_to AS user_id, count(*)::int AS n
        FROM public.service_interactions si
       WHERE si.company_id = p_company
         AND si.record_kind = 'atendimento'
         AND si.status = 'concluido'
         AND si.completed_at >= v_start AND si.completed_at < v_end
         AND (v_seller IS NULL OR si.assigned_to = v_seller)
         AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
         AND (v_channel IS NULL OR si.channel::text = v_channel)
       GROUP BY 1
    ),
    fu AS (
      SELECT si.assigned_to AS user_id, count(*)::int AS n
        FROM public.service_interactions si
       WHERE si.company_id = p_company
         AND si.record_kind = 'follow_up'
         AND si.status = 'concluido'
         AND si.completed_at >= v_start AND si.completed_at < v_end
         AND (v_seller IS NULL OR si.assigned_to = v_seller)
         AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
         AND (v_channel IS NULL OR si.channel::text = v_channel)
       GROUP BY 1
    ),
    venc AS (
      SELECT si.assigned_to AS user_id, count(*)::int AS n
        FROM public.service_interactions si
       WHERE si.company_id = p_company
         AND si.record_kind IN ('agendamento', 'follow_up')
         AND si.scheduled_at >= v_start AND si.scheduled_at < v_end
         AND si.scheduled_at <= now()
         AND si.status NOT IN ('concluido', 'cancelado')
         AND (v_seller IS NULL OR si.assigned_to = v_seller)
         AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
         AND (v_channel IS NULL OR si.channel::text = v_channel)
       GROUP BY 1
    ),
    pr AS (
      SELECT p.owner_id AS user_id, count(*)::int AS n
        FROM public.crm_prospects p
        LEFT JOIN public.crm_seller_profiles sp ON sp.user_id = p.owner_id
       WHERE p.company_id = p_company
         AND p.created_at >= v_start AND p.created_at < v_end
         AND (v_seller IS NULL OR p.owner_id = v_seller)
         AND (v_seller_type IS NULL OR COALESCE(p.seller_type, sp.seller_type) = v_seller_type)
       GROUP BY 1
    ),
    cv AS (
      SELECT p.owner_id AS user_id, count(*)::int AS n
        FROM public.crm_prospects p
        LEFT JOIN public.crm_seller_profiles sp ON sp.user_id = p.owner_id
       WHERE p.company_id = p_company
         AND p.status = 'convertido'
         AND p.converted_at >= v_start AND p.converted_at < v_end
         AND (v_seller IS NULL OR p.owner_id = v_seller)
         AND (v_seller_type IS NULL OR COALESCE(p.seller_type, sp.seller_type) = v_seller_type)
       GROUP BY 1
    ),
    pd AS (
      SELECT p.owner_id AS user_id, count(*)::int AS n
        FROM public.crm_prospects p
        LEFT JOIN public.crm_seller_profiles sp ON sp.user_id = p.owner_id
       WHERE p.company_id = p_company
         AND p.status IN ('perdido', 'sem_interesse')
         AND p.lost_at >= v_start AND p.lost_at < v_end
         AND (v_seller IS NULL OR p.owner_id = v_seller)
         AND (v_seller_type IS NULL OR COALESCE(p.seller_type, sp.seller_type) = v_seller_type)
       GROUP BY 1
    )
    SELECT
      s.user_id,
      s.name AS nome,
      COALESCE(s.seller_type, 'interno') AS tipo,
      COALESCE(att.n, 0) AS atendimentos_realizados,
      COALESCE(pr.n, 0) AS prospeccoes_realizadas,
      COALESCE(fu.n, 0) AS followups_realizados,
      COALESCE(cv.n, 0) AS clientes_convertidos,
      COALESCE(pd.n, 0) AS oportunidades_perdidas,
      COALESCE(venc.n, 0) AS compromissos_vencidos,
      CASE
        WHEN (COALESCE(cv.n, 0) + COALESCE(pd.n, 0)) > 0
          THEN round((100.0 * COALESCE(cv.n, 0)) / (COALESCE(cv.n, 0) + COALESCE(pd.n, 0)), 1)
        ELSE 0
      END AS taxa_conversao
    FROM public.crm_company_sellers(p_company) s
    LEFT JOIN att ON att.user_id = s.user_id
    LEFT JOIN fu ON fu.user_id = s.user_id
    LEFT JOIN venc ON venc.user_id = s.user_id
    LEFT JOIN pr ON pr.user_id = s.user_id
    LEFT JOIN cv ON cv.user_id = s.user_id
    LEFT JOIN pd ON pd.user_id = s.user_id
    WHERE (v_seller IS NULL OR s.user_id = v_seller)
      AND (v_seller_type IS NULL OR s.seller_type = v_seller_type)
  ) x;

  -- 6.11 Séries dos gráficos (§7).
  SELECT jsonb_build_object(
    'atendimentos_por_dia', COALESCE((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.dia)
        FROM (
          SELECT (si.completed_at AT TIME ZONE v_tz)::date::text AS dia, count(*)::int AS total
            FROM public.service_interactions si
           WHERE si.company_id = p_company
             AND si.record_kind = 'atendimento'
             AND si.status = 'concluido'
             AND si.completed_at >= v_start AND si.completed_at < v_end
             AND (v_seller IS NULL OR si.assigned_to = v_seller)
             AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
             AND (v_channel IS NULL OR si.channel::text = v_channel)
           GROUP BY 1
        ) x
      ), '[]'::jsonb),
    'prospeccoes_por_dia', COALESCE((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.dia)
        FROM (
          SELECT (p.created_at AT TIME ZONE v_tz)::date::text AS dia, count(*)::int AS total
            FROM public.crm_prospects p
            LEFT JOIN public.crm_seller_profiles sp ON sp.user_id = p.owner_id
           WHERE p.company_id = p_company
             AND p.created_at >= v_start AND p.created_at < v_end
             AND (v_seller IS NULL OR p.owner_id = v_seller)
             AND (v_seller_type IS NULL OR COALESCE(p.seller_type, sp.seller_type) = v_seller_type)
           GROUP BY 1
        ) x
      ), '[]'::jsonb),
    'conversoes_por_dia', COALESCE((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.dia)
        FROM (
          SELECT (p.converted_at AT TIME ZONE v_tz)::date::text AS dia, count(*)::int AS total
            FROM public.crm_prospects p
            LEFT JOIN public.crm_seller_profiles sp ON sp.user_id = p.owner_id
           WHERE p.company_id = p_company
             AND p.status = 'convertido'
             AND p.converted_at >= v_start AND p.converted_at < v_end
             AND (v_seller IS NULL OR p.owner_id = v_seller)
             AND (v_seller_type IS NULL OR COALESCE(p.seller_type, sp.seller_type) = v_seller_type)
           GROUP BY 1
        ) x
      ), '[]'::jsonb),
    'atendimentos_por_canal', COALESCE((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.total DESC, x.canal)
        FROM (
          SELECT si.channel::text AS canal, count(*)::int AS total
            FROM public.service_interactions si
           WHERE si.company_id = p_company
             AND si.record_kind = 'atendimento'
             AND si.status = 'concluido'
             AND si.completed_at >= v_start AND si.completed_at < v_end
             AND (v_seller IS NULL OR si.assigned_to = v_seller)
             AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
             AND (v_channel IS NULL OR si.channel::text = v_channel)
           GROUP BY 1
        ) x
      ), '[]'::jsonb),
    'vencidos_versus_concluidos', COALESCE((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.dia)
        FROM (
          SELECT (si.scheduled_at AT TIME ZONE v_tz)::date::text AS dia,
                 count(*) FILTER (WHERE si.status = 'concluido')::int AS concluidos,
                 count(*) FILTER (
                   WHERE si.status NOT IN ('concluido', 'cancelado')
                     AND si.scheduled_at <= now()
                 )::int AS vencidos
            FROM public.service_interactions si
           WHERE si.company_id = p_company
             AND si.record_kind IN ('agendamento', 'follow_up')
             AND si.scheduled_at >= v_start AND si.scheduled_at < v_end
             AND (v_seller IS NULL OR si.assigned_to = v_seller)
             AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
             AND (v_channel IS NULL OR si.channel::text = v_channel)
           GROUP BY 1
        ) x
      ), '[]'::jsonb)
  ) INTO v_series;

  -- 6.12 Produtividade por vendedor (atendimentos + follow-ups).
  SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.nome), '[]'::jsonb) INTO v_produtividade
  FROM (
    SELECT
      r->>'nome' AS nome,
      COALESCE((r->>'atendimentos_realizados')::int, 0) AS atendimentos,
      COALESCE((r->>'followups_realizados')::int, 0) AS followups
    FROM jsonb_array_elements(v_ranking) r
  ) x;

  v_kpis := jsonb_build_object(
    'total_atendimentos', v_atendimentos,
    'total_prospeccoes', v_prospeccoes,
    'clientes_convertidos', v_convertidos,
    'oportunidades_perdidas', v_perdidas,
    'compromissos_vencidos', v_vencidos,
    'followups_concluidos', v_fu_concluidos,
    'followups_pendentes', v_fu_pendentes,
    'taxa_conversao', CASE
      WHEN (v_convertidos + v_perdidas) > 0
        THEN round((100.0 * v_convertidos) / (v_convertidos + v_perdidas), 1)
      ELSE 0
    END
  );

  v_qualidade := jsonb_build_object(
    'indice_conversao', CASE
      WHEN (v_convertidos + v_perdidas) > 0
        THEN round((100.0 * v_convertidos) / (v_convertidos + v_perdidas), 1)
      ELSE 0
    END,
    'indice_cumprimento_retornos', CASE
      WHEN v_fu_concluidos > 0
        THEN round((100.0 * v_fu_cumpridos) / v_fu_concluidos, 1)
      ELSE 0
    END,
    'indice_pendencias_vencidas', CASE
      WHEN v_compromissos > 0
        THEN round((100.0 * v_vencidos) / v_compromissos, 1)
      ELSE 0
    END,
    'base_calculo', jsonb_build_object(
      'oportunidades_encerradas', v_convertidos + v_perdidas,
      'followups_concluidos', v_fu_concluidos,
      'followups_concluidos_no_prazo', v_fu_cumpridos,
      'compromissos_periodo', v_compromissos,
      'compromissos_vencidos', v_vencidos
    )
  );

  RETURN jsonb_build_object(
    'periodo', jsonb_build_object('inicio', v_start, 'fim', v_end),
    'filtros', jsonb_build_object(
      'vendedor', v_seller,
      'tipo_vendedor', v_seller_type,
      'canal', v_channel,
      'situacao', v_status,
      'etapa', v_stage
    ),
    'kpis', v_kpis,
    'qualidade', v_qualidade,
    'ranking', v_ranking,
    'series', v_series || jsonb_build_object('produtividade_por_vendedor', v_produtividade)
  );
END $$;
REVOKE ALL ON FUNCTION public.crm_management_dashboard(uuid, timestamptz, timestamptz, uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_management_dashboard(uuid, timestamptz, timestamptz, uuid, text, text, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------
-- 7. Auditoria comercial (§9)
--
--    O histórico durável já existente é APROVEITADO:
--      - `service_interaction_history`: criado, atualizado,
--        reagendado, concluído, cancelado, resultado registrado,
--        follow-up criado/cancelado;
--      - `crm_prospect_history`: criação, alteração de etapa,
--        perda e conversão.
--
--    Aqui são acrescentados:
--      - valores anteriores e novos (JSON) nas duas trilhas;
--      - alteração de responsável (transferência de atendimento e
--        de prospecção), restrita ao gestor;
--      - auditoria de alterações de permissões (reaproveitando a
--        tabela `audit_log` já existente no projeto).
-- ---------------------------------------------------------------
ALTER TABLE public.service_interaction_history
  ADD COLUMN IF NOT EXISTS previous_values jsonb,
  ADD COLUMN IF NOT EXISTS new_values jsonb;

ALTER TABLE public.crm_prospect_history
  ADD COLUMN IF NOT EXISTS previous_values jsonb,
  ADD COLUMN IF NOT EXISTS new_values jsonb;

-- 7.1 Edição do atendimento — agora registra valores anteriores/novos e
--     permite a alteração de responsável (somente gestor).
CREATE OR REPLACE FUNCTION public.crm_update_appointment(p_interaction uuid, p_payload jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.service_interactions%ROWTYPE;
  v_after public.service_interactions%ROWTYPE;
  v_assigned uuid;
BEGIN
  SELECT * INTO v_row FROM public.service_interactions WHERE id = p_interaction FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Atendimento não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.crm_can_edit_interaction(v_row.company_id, v_row.assigned_to, v_row.created_by) THEN
    RAISE EXCEPTION 'Sem permissão para editar este atendimento.' USING ERRCODE = '42501';
  END IF;

  -- Alteração de responsável: apenas gestores (§8).
  IF p_payload ? 'assigned_to' THEN
    v_assigned := NULLIF(p_payload->>'assigned_to', '')::uuid;
    IF v_assigned IS DISTINCT FROM v_row.assigned_to THEN
      IF NOT public.crm_can_manage_company(v_row.company_id) THEN
        RAISE EXCEPTION 'Somente gestores podem alterar o responsável do atendimento.' USING ERRCODE = '42501';
      END IF;
      IF v_assigned IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.memberships m
        WHERE m.user_id = v_assigned AND m.company_id = v_row.company_id AND m.status = 'ACTIVE'
      ) THEN
        RAISE EXCEPTION 'Responsável inválido para esta empresa.' USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;

  UPDATE public.service_interactions SET
    customer_id = CASE WHEN p_payload ? 'customer_id'
      THEN NULLIF(p_payload->>'customer_id', '')::uuid ELSE customer_id END,
    prospect_name = CASE WHEN p_payload ? 'prospect_name'
      THEN NULLIF(p_payload->>'prospect_name', '') ELSE prospect_name END,
    prospect_phone = CASE WHEN p_payload ? 'prospect_phone'
      THEN NULLIF(p_payload->>'prospect_phone', '') ELSE prospect_phone END,
    type = COALESCE(public.crm_enum_label(p_payload->>'type', 'service_type', NULL)::public.service_type, type),
    channel = COALESCE(public.crm_enum_label(p_payload->>'channel', 'service_channel', NULL)::public.service_channel, channel),
    subject = CASE WHEN p_payload ? 'subject' THEN NULLIF(p_payload->>'subject', '') ELSE subject END,
    description = CASE WHEN p_payload ? 'description' THEN NULLIF(p_payload->>'description', '') ELSE description END,
    seller_type = COALESCE(p_payload->>'seller_type', seller_type),
    visit_location = CASE WHEN p_payload ? 'visit_location'
      THEN NULLIF(p_payload->>'visit_location', '') ELSE visit_location END,
    objective = CASE WHEN p_payload ? 'objective' THEN NULLIF(p_payload->>'objective', '') ELSE objective END,
    visit_address = CASE WHEN p_payload ? 'visit_address' THEN NULLIF(p_payload->>'visit_address', '') ELSE visit_address END,
    assigned_to = CASE WHEN p_payload ? 'assigned_to' THEN v_assigned ELSE assigned_to END,
    updated_at = now()
  WHERE id = p_interaction;

  SELECT * INTO v_after FROM public.service_interactions WHERE id = p_interaction;

  INSERT INTO public.service_interaction_history (
    interaction_id, action, from_status, to_status, notes, actor_id, previous_values, new_values
  ) VALUES (
    p_interaction, 'atualizado', v_row.status::text, v_after.status::text,
    CASE
      WHEN v_row.assigned_to IS DISTINCT FROM v_after.assigned_to
        THEN 'Responsável alterado.'
      ELSE 'Registro editado.'
    END,
    v_uid,
    jsonb_build_object(
      'responsavel', v_row.assigned_to,
      'assunto', v_row.subject,
      'canal', v_row.channel::text,
      'situacao', v_row.status::text,
      'tipo_vendedor', v_row.seller_type
    ),
    jsonb_build_object(
      'responsavel', v_after.assigned_to,
      'assunto', v_after.subject,
      'canal', v_after.channel::text,
      'situacao', v_after.status::text,
      'tipo_vendedor', v_after.seller_type
    )
  );
END $$;
REVOKE ALL ON FUNCTION public.crm_update_appointment(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_update_appointment(uuid, jsonb) TO authenticated, service_role;

-- 7.2 Edição da prospecção — registra valores anteriores/novos e
--     restringe a transferência de responsável ao gestor.
CREATE OR REPLACE FUNCTION public.crm_update_prospect(p_prospect uuid, p_payload jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.crm_prospects%ROWTYPE;
  v_after public.crm_prospects%ROWTYPE;
  v_owner uuid;
BEGIN
  SELECT * INTO v_row FROM public.crm_prospects WHERE id = p_prospect FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Prospect não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (public.crm_can_manage_company(v_row.company_id) OR v_row.owner_id = v_uid OR v_row.created_by = v_uid) THEN
    RAISE EXCEPTION 'Sem permissão para editar este prospect.' USING ERRCODE = '42501';
  END IF;

  IF p_payload ? 'owner_id' THEN
    v_owner := NULLIF(p_payload->>'owner_id', '')::uuid;
    IF v_owner IS DISTINCT FROM v_row.owner_id THEN
      IF NOT public.crm_can_manage_company(v_row.company_id) THEN
        RAISE EXCEPTION 'Somente gestores podem transferir a responsabilidade da prospecção.' USING ERRCODE = '42501';
      END IF;
      IF v_owner IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.memberships m
        WHERE m.user_id = v_owner AND m.company_id = v_row.company_id AND m.status = 'ACTIVE'
      ) THEN
        RAISE EXCEPTION 'Responsável inválido para esta empresa.' USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;

  UPDATE public.crm_prospects SET
    company_name = COALESCE(p_payload->>'company_name', company_name),
    contact_name = CASE WHEN p_payload ? 'contact_name' THEN NULLIF(p_payload->>'contact_name', '') ELSE contact_name END,
    phone = CASE WHEN p_payload ? 'phone' THEN NULLIF(p_payload->>'phone', '') ELSE phone END,
    whatsapp = CASE WHEN p_payload ? 'whatsapp' THEN NULLIF(p_payload->>'whatsapp', '') ELSE whatsapp END,
    city = CASE WHEN p_payload ? 'city' THEN NULLIF(p_payload->>'city', '') ELSE city END,
    owner_id = CASE WHEN p_payload ? 'owner_id' THEN v_owner ELSE owner_id END,
    origin = CASE WHEN p_payload ? 'origin' THEN NULLIF(p_payload->>'origin', '') ELSE origin END,
    first_contact_at = CASE WHEN p_payload ? 'first_contact_at'
      THEN NULLIF(p_payload->>'first_contact_at', '')::timestamptz ELSE first_contact_at END,
    opportunity = CASE WHEN p_payload ? 'opportunity' THEN NULLIF(p_payload->>'opportunity', '') ELSE opportunity END,
    status = COALESCE(public.crm_enum_label(p_payload->>'status', 'crm_prospect_status', NULL)::public.crm_prospect_status, status),
    next_contact_at = CASE WHEN p_payload ? 'next_contact_at'
      THEN NULLIF(p_payload->>'next_contact_at', '')::timestamptz ELSE next_contact_at END,
    notes = CASE WHEN p_payload ? 'notes' THEN NULLIF(p_payload->>'notes', '') ELSE notes END,
    updated_at = now()
  WHERE id = p_prospect;

  SELECT * INTO v_after FROM public.crm_prospects WHERE id = p_prospect;

  INSERT INTO public.crm_prospect_history (
    prospect_id, action, from_status, to_status, notes, actor_id, previous_values, new_values
  ) VALUES (
    p_prospect, 'atualizado', v_row.status::text, v_after.status::text,
    CASE
      WHEN v_row.owner_id IS DISTINCT FROM v_after.owner_id
        THEN 'Responsável alterado.'
      ELSE 'Prospecção editada.'
    END,
    v_uid,
    jsonb_build_object(
      'responsavel', v_row.owner_id,
      'etapa', v_row.status::text,
      'empresa', v_row.company_name,
      'proximo_contato', v_row.next_contact_at
    ),
    jsonb_build_object(
      'responsavel', v_after.owner_id,
      'etapa', v_after.status::text,
      'empresa', v_after.company_name,
      'proximo_contato', v_after.next_contact_at
    )
  );
END $$;
REVOKE ALL ON FUNCTION public.crm_update_prospect(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_update_prospect(uuid, jsonb) TO authenticated, service_role;

-- 7.3 Auditoria das alterações de permissões (reaproveita `audit_log`).
CREATE OR REPLACE FUNCTION public.crm_log_permission_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_company uuid;
  v_user_id uuid;
  v_user_name text;
  v_permission text;
  v_allowed boolean;
  v_membership uuid;
BEGIN
  v_company := NULL;
  v_permission := NULL;
  v_allowed := NULL;
  v_membership := NULL;

  IF TG_OP = 'DELETE' THEN
    v_membership := OLD.membership_id;
    v_permission := OLD.permission_key;
    v_allowed := OLD.allowed;
  ELSE
    v_membership := NEW.membership_id;
    v_permission := NEW.permission_key;
    v_allowed := NEW.allowed;
  END IF;

  SELECT m.company_id, m.user_id INTO v_company, v_user_id
    FROM public.memberships m WHERE m.id = v_membership;

  IF v_company IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  BEGIN
    SELECT p.name::text INTO v_user_name FROM public.profiles p WHERE p.id = auth.uid();
  EXCEPTION WHEN OTHERS THEN
    v_user_name := NULL;
  END IF;

  INSERT INTO public.audit_log (
    company_id, user_id, user_name, action, entity_type, entity_id, entity_name, metadata
  ) VALUES (
    v_company,
    auth.uid(),
    v_user_name,
    CASE TG_OP
      WHEN 'INSERT' THEN 'permission.create'
      WHEN 'UPDATE' THEN 'permission.update'
      ELSE 'permission.delete'
    END,
    'member_permissions',
    COALESCE(NEW.id, OLD.id),
    v_permission,
    jsonb_build_object(
      'membership_id', v_membership,
      'permission_key', v_permission,
      'allowed', v_allowed,
      'allowed_anterior', CASE WHEN TG_OP = 'UPDATE' THEN OLD.allowed ELSE NULL END
    )
  );

  RETURN COALESCE(NEW, OLD);
END $$;
REVOKE ALL ON FUNCTION public.crm_log_permission_change() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_log_permission_change() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_crm_member_permissions_audit ON public.member_permissions;
CREATE TRIGGER trg_crm_member_permissions_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.member_permissions
  FOR EACH ROW EXECUTE FUNCTION public.crm_log_permission_change();

-- ---------------------------------------------------------------
-- 8. Permissões (§8) — conferência final das políticas da agenda
--    (as políticas permanecem as mesmas das etapas anteriores; a
--    validação continua no banco, nunca só no front-end).
-- ---------------------------------------------------------------
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'crm_notifications' AND policyname = 'Members view company notifications'
  ) THEN
    CREATE POLICY "Members view company notifications"
      ON public.crm_notifications FOR SELECT TO authenticated
      USING (
        public.is_member_of(company_id)
        AND (
          public.crm_can_manage_company(company_id)
          OR user_id = auth.uid()
        )
      );
  END IF;
END $$;
