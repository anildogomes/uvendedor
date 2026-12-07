-- =========================================================
-- CRM Comercial — ATENDIMENTO, AGENDAMENTO e FOLLOW-UP como
-- conceitos independentes.
--
-- Conceitos (§2 do módulo):
--   ATENDIMENTO  : interação comercial que aconteceu.
--   AGENDAMENTO : compromisso futuro a ser realizado.
--   FOLLOW-UP   : próximo contato programado como consequência de
--                  um atendimento ou prospecção.
--
-- Regras:
--   - Um atendimento pode existir sem gerar novo agendamento.
--   - Um agendamento pode estar vinculado a um atendimento anterior.
--   - O histórico nunca é perdido em reagendamento/cancelamento.
--
-- Implementação: `service_interactions` continua sendo a ÚNICA
-- agenda (nenhuma tabela duplicada). O conceito é gravado em
-- `record_kind` e o vínculo com o registro de origem é feito em
-- `follow_up_of` (auto-FK), cuja origem depende do conceito:
--   follow_up   -> o atendimento (ou retorno anterior) que originou
--   agendamento -> o atendimento anterior ao qual está vinculado
--   atendimento -> o agendamento que originou a execução
-- =========================================================

-- ---------------------------------------------------------------
-- 1. Coluna discriminadora do conceito
-- ---------------------------------------------------------------
ALTER TABLE public.service_interactions
  ADD COLUMN IF NOT EXISTS record_kind text;

-- Backfill: registros legados passam a ter conceito explícito
-- (nenhum registro é apagado ou alterado além do novo campo).
UPDATE public.service_interactions
   SET record_kind = CASE
         WHEN follow_up_of IS NOT NULL THEN 'follow_up'
         WHEN status IN ('concluido', 'cancelado') OR completed_at IS NOT NULL THEN 'atendimento'
         WHEN scheduled_at IS NOT NULL AND scheduled_at > now() THEN 'agendamento'
         ELSE 'atendimento'
       END
 WHERE record_kind IS NULL;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.service_interactions'::regclass
      AND conname = 'service_interactions_record_kind_check'
  ) THEN
    ALTER TABLE public.service_interactions
      ADD CONSTRAINT service_interactions_record_kind_check
      CHECK (record_kind IN ('atendimento', 'agendamento', 'follow_up'));
  END IF;
END $$;

ALTER TABLE public.service_interactions ALTER COLUMN record_kind SET NOT NULL;

-- Índice dos filtros por conceito (KPIs e abas da interface).
CREATE INDEX IF NOT EXISTS idx_service_interactions_company_kind_sched
  ON public.service_interactions(company_id, record_kind, scheduled_at);

-- ---------------------------------------------------------------
-- 2. Triggers de integridade do conceito
--    - na inserção: define o conceito quando não informado e
--      recusa follow-up sem registro de origem;
--    - na atualização: recusa a promoção de um registro para
--      follow-up sem origem (o ON DELETE SET NULL do vínculo não
--      é afetado, pois o conceito não muda).
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.service_interactions_set_record_kind()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.record_kind IS NULL THEN
    NEW.record_kind := CASE
      WHEN NEW.follow_up_of IS NOT NULL THEN 'follow_up'
      WHEN NEW.status IN ('concluido', 'cancelado') OR NEW.completed_at IS NOT NULL THEN 'atendimento'
      WHEN NEW.scheduled_at IS NOT NULL AND NEW.scheduled_at > now() THEN 'agendamento'
      ELSE 'atendimento'
    END;
  END IF;

  IF NEW.record_kind = 'follow_up' AND NEW.follow_up_of IS NULL THEN
    RAISE EXCEPTION 'Um follow-up precisa estar vinculado a um atendimento de origem.'
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.service_interactions_set_record_kind() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.service_interactions_set_record_kind() TO authenticated, service_role;

DROP TRIGGER IF EXISTS service_interactions_set_record_kind_trigger ON public.service_interactions;
CREATE TRIGGER service_interactions_set_record_kind_trigger
  BEFORE INSERT ON public.service_interactions
  FOR EACH ROW EXECUTE FUNCTION public.service_interactions_set_record_kind();

CREATE OR REPLACE FUNCTION public.service_interactions_guard_record_kind()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.record_kind = 'follow_up'
     AND OLD.record_kind IS DISTINCT FROM 'follow_up'
     AND NEW.follow_up_of IS NULL THEN
    RAISE EXCEPTION 'Um follow-up precisa estar vinculado a um atendimento de origem.'
      USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.service_interactions_guard_record_kind() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.service_interactions_guard_record_kind() TO authenticated, service_role;

DROP TRIGGER IF EXISTS service_interactions_guard_record_kind_trigger ON public.service_interactions;
CREATE TRIGGER service_interactions_guard_record_kind_trigger
  BEFORE UPDATE ON public.service_interactions
  FOR EACH ROW EXECUTE FUNCTION public.service_interactions_guard_record_kind();

-- ---------------------------------------------------------------
-- 3. Histórico: nova ação "vinculado" (agendamento -> atendimento)
-- ---------------------------------------------------------------
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.service_interaction_history'::regclass
      AND conname = 'service_interaction_history_action_check'
  ) THEN
    ALTER TABLE public.service_interaction_history
      DROP CONSTRAINT service_interaction_history_action_check;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.service_interaction_history'::regclass
      AND conname = 'service_interaction_history_action_check'
  ) THEN
    ALTER TABLE public.service_interaction_history
      ADD CONSTRAINT service_interaction_history_action_check
      CHECK (action IN (
        'criado', 'atualizado', 'reagendado', 'concluido', 'cancelado',
        'resultado_registrado', 'follow_up_criado', 'follow_up_cancelado',
        'vinculado'
      ));
  END IF;
END $$;

-- ---------------------------------------------------------------
-- 4. View da agenda — recriada com o conceito e o registro de
--    origem (o nome da coluna é preservado; a view é recalculada
--    a cada leitura, nada é materializado).
-- ---------------------------------------------------------------
DROP VIEW IF EXISTS public.crm_appointments;

CREATE VIEW public.crm_appointments WITH (security_invoker = true) AS
SELECT
  si.id,
  si.company_id,
  si.customer_id,
  si.prospect_name,
  si.prospect_phone,
  si.type,
  si.channel,
  si.status,
  si.result,
  si.subject,
  si.description,
  si.assigned_to,
  si.created_by,
  si.last_contact_at,
  si.scheduled_at,
  si.completed_at,
  si.visit_address,
  si.check_in_at,
  si.check_out_at,
  si.visit_notes,
  si.seller_type,
  si.visit_location,
  si.follow_up_of,
  si.objective,
  si.result_notes,
  si.cancel_reason,
  si.rescheduled_at,
  si.rescheduled_by,
  si.record_kind,
  si.created_at,
  si.updated_at,
  cust.name AS customer_name,
  cust.phone AS customer_phone,
  cust.document AS customer_document,
  cust.city AS customer_city,
  prof.name AS seller_name,
  co.timezone AS company_timezone,
  CASE
    WHEN si.status IN ('concluido', 'cancelado') THEN si.status::text
    WHEN si.scheduled_at IS NOT NULL AND si.scheduled_at <= now() THEN 'vencido'
    ELSE si.status::text
  END AS status_derived,
  (si.scheduled_at AT TIME ZONE co.timezone) AS scheduled_local,
  (si.completed_at AT TIME ZONE co.timezone) AS completed_local,
  (now() AT TIME ZONE co.timezone)::date AS company_today,
  origin.record_kind AS origin_kind,
  origin.subject AS origin_subject,
  origin.scheduled_at AS origin_scheduled_at,
  origin.status AS origin_status,
  origin.completed_at AS origin_completed_at
FROM public.service_interactions si
LEFT JOIN public.customers cust
  ON cust.id = si.customer_id AND cust.company_id = si.company_id
LEFT JOIN public.profiles prof
  ON prof.id = si.assigned_to
LEFT JOIN public.service_interactions origin
  ON origin.id = si.follow_up_of
JOIN public.companies co
  ON co.id = si.company_id;

GRANT SELECT ON public.crm_appointments TO authenticated, anon;
GRANT ALL ON public.crm_appointments TO service_role;

-- ---------------------------------------------------------------
-- 5. Escritas: criação, registro de contato e vínculo de origem
-- ---------------------------------------------------------------

-- 5.1 Inserção (base de todas as criações) — agora recebe o
--     conceito e as notas de resultado.
DROP FUNCTION IF EXISTS public.crm_insert_interaction(
  uuid, uuid, uuid, text, text, public.service_type, public.service_channel,
  public.service_status, public.service_result, text, text, timestamptz, text,
  text, text, text, uuid
);

CREATE OR REPLACE FUNCTION public.crm_insert_interaction(
  p_company uuid,
  p_assigned uuid,
  p_customer uuid,
  p_prospect_name text,
  p_prospect_phone text,
  p_type public.service_type,
  p_channel public.service_channel,
  p_status public.service_status,
  p_result public.service_result,
  p_subject text,
  p_description text,
  p_scheduled_at timestamptz,
  p_seller_type text,
  p_visit_location text,
  p_objective text,
  p_visit_address text,
  p_follow_up_of uuid,
  p_record_kind text DEFAULT NULL,
  p_result_notes text DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_id uuid;
  v_kind text := COALESCE(p_record_kind, 'atendimento');
BEGIN
  IF v_kind NOT IN ('atendimento', 'agendamento', 'follow_up') THEN
    RAISE EXCEPTION 'Conceito inválido.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.service_interactions (
    company_id, customer_id, prospect_name, prospect_phone, type, channel, status, result,
    subject, description, assigned_to, created_by, scheduled_at, seller_type, visit_location,
    objective, visit_address, follow_up_of, record_kind, result_notes
  ) VALUES (
    p_company, p_customer, p_prospect_name, p_prospect_phone, p_type, p_channel, p_status, p_result,
    p_subject, p_description, p_assigned, v_uid, p_scheduled_at, p_seller_type, p_visit_location,
    p_objective, p_visit_address, p_follow_up_of, v_kind, p_result_notes
  ) RETURNING id INTO v_id;

  INSERT INTO public.service_interaction_history (
    interaction_id, action, to_status, to_scheduled_at, result, notes, actor_id
  ) VALUES (
    v_id, 'criado', p_status::text, p_scheduled_at, p_result::text,
    COALESCE(p_objective, p_description), v_uid
  );

  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.crm_insert_interaction(
  uuid, uuid, uuid, text, text, public.service_type, public.service_channel,
  public.service_status, public.service_result, text, text, timestamptz, text,
  text, text, text, uuid, text, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_insert_interaction(
  uuid, uuid, uuid, text, text, public.service_type, public.service_channel,
  public.service_status, public.service_result, text, text, timestamptz, text,
  text, text, text, uuid, text, text
) TO authenticated, service_role;

-- 5.2 Criação de ATENDIMENTO ou AGENDAMENTO (com origem opcional)
--
-- Fluxos suportados pelo payload:
--   record_kind = 'atendimento'  -> interação que aconteceu.
--        pode ser criada sem gerar nenhum agendamento;
--        com origin_interaction_id -> atendimento executado a partir de
--        um agendamento anterior (o agendamento NÃO é duplicado nem
--        concluído automaticamente).
--   record_kind = 'agendamento'  -> compromisso futuro.
--        com origin_interaction_id -> agendamento vinculado a um
--        atendimento anterior.
--   next_contact.scheduled_at    -> cria um FOLLOW-UP vinculado à origem.
DROP FUNCTION IF EXISTS public.crm_create_appointment(uuid, jsonb);

CREATE OR REPLACE FUNCTION public.crm_create_appointment(p_company uuid, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_assigned uuid;
  v_id uuid;
  v_follow uuid;
  v_next jsonb;
  v_subject text;
  v_channel public.service_channel;
  v_type public.service_type;
  v_seller_type text;
  v_status public.service_status;
  v_kind text;
  v_origin uuid;
  v_origin_company uuid;
  v_follow_origin uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_member_of(p_company) THEN
    RAISE EXCEPTION 'Sem acesso a esta empresa.' USING ERRCODE = '42501';
  END IF;

  v_assigned := COALESCE(NULLIF(p_payload->>'assigned_to', '')::uuid, v_uid);
  IF v_assigned <> v_uid AND NOT public.crm_can_manage_company(p_company) THEN
    RAISE EXCEPTION 'Somente gestores podem atribuir atendimentos a outros vendedores.' USING ERRCODE = '42501';
  END IF;

  v_type := COALESCE(NULLIF(p_payload->>'type', '')::public.service_type, 'atendimento'::public.service_type);
  v_channel := COALESCE(NULLIF(p_payload->>'channel', '')::public.service_channel, 'telefone'::public.service_channel);
  v_seller_type := COALESCE(NULLIF(p_payload->>'seller_type', ''), 'interno');
  v_subject := COALESCE(NULLIF(p_payload->>'subject', ''), 'Contato comercial');
  v_status := COALESCE(NULLIF(p_payload->>'status', '')::public.service_status, 'aberto'::public.service_status);

  -- Conceito: ATENDIMENTO (o que aconteceu) ou AGENDAMENTO (compromisso futuro).
  v_kind := COALESCE(NULLIF(p_payload->>'record_kind', ''), 'atendimento');
  IF v_kind NOT IN ('atendimento', 'agendamento') THEN
    RAISE EXCEPTION 'Conceito inválido. Use "atendimento" ou "agendamento".' USING ERRCODE = '22023';
  END IF;

  -- Registro de origem (atendimento anterior / agendamento de origem).
  v_origin := NULLIF(p_payload->>'origin_interaction_id', '')::uuid;
  IF v_origin IS NOT NULL THEN
    SELECT company_id INTO v_origin_company FROM public.service_interactions WHERE id = v_origin;
    IF v_origin_company IS NULL OR v_origin_company <> p_company THEN
      RAISE EXCEPTION 'Registro de origem inválido.' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_id := public.crm_insert_interaction(
    p_company,
    v_assigned,
    NULLIF(p_payload->>'customer_id', '')::uuid,
    NULLIF(p_payload->>'prospect_name', ''),
    NULLIF(p_payload->>'prospect_phone', ''),
    v_type,
    v_channel,
    v_status,
    NULLIF(p_payload->>'result', '')::public.service_result,
    v_subject,
    NULLIF(p_payload->>'description', ''),
    NULLIF(p_payload->>'scheduled_at', '')::timestamptz,
    v_seller_type,
    NULLIF(p_payload->>'visit_location', ''),
    NULLIF(p_payload->>'objective', ''),
    NULLIF(p_payload->>'visit_address', ''),
    v_origin,
    v_kind,
    NULLIF(p_payload->>'result_notes', '')
  );

  INSERT INTO public.crm_notifications (company_id, user_id, interaction_id, type, title, body)
  VALUES (
    p_company, v_assigned, v_id, 'atendimento_criado',
    CASE WHEN v_kind = 'agendamento' THEN 'Novo agendamento criado' ELSE 'Novo atendimento registrado' END,
    v_subject
  );

  -- FOLLOW-UP: próximo contato programado como consequência.
  -- A origem do follow-up é o atendimento que o originou (ou o próprio
  -- registro criado, quando não há atendimento anterior na cadeia).
  v_follow_origin := CASE
    WHEN v_kind = 'atendimento' AND v_origin IS NOT NULL THEN v_id
    ELSE COALESCE(v_origin, v_id)
  END;

  v_next := p_payload->'next_contact';
  IF v_next IS NOT NULL AND NULLIF(v_next->>'scheduled_at', '') IS NOT NULL THEN
    v_follow := public.crm_insert_interaction(
      p_company,
      v_assigned,
      NULLIF(p_payload->>'customer_id', '')::uuid,
      NULLIF(p_payload->>'prospect_name', ''),
      NULLIF(p_payload->>'prospect_phone', ''),
      v_type,
      COALESCE(NULLIF(v_next->>'channel', '')::public.service_channel, v_channel),
      'aberto'::public.service_status,
      NULL,
      COALESCE(NULLIF(v_next->>'objective', ''), 'Retorno comercial'),
      NULLIF(v_next->>'notes', ''),
      (v_next->>'scheduled_at')::timestamptz,
      v_seller_type,
      NULLIF(v_next->>'visit_location', ''),
      NULLIF(v_next->>'objective', ''),
      NULL,
      v_follow_origin,
      'follow_up',
      NULL
    );

    INSERT INTO public.service_interaction_history (
      interaction_id, action, to_status, to_scheduled_at, notes, actor_id
    ) VALUES (
      v_follow, 'follow_up_criado', 'aberto', (v_next->>'scheduled_at')::timestamptz,
      'Retorno agendado a partir do registro de origem.', v_uid
    );

    INSERT INTO public.crm_notifications (company_id, user_id, interaction_id, type, title, body)
    VALUES (
      p_company, v_assigned, v_follow, 'retorno_agendado',
      'Retorno agendado',
      COALESCE(NULLIF(v_next->>'objective', ''), 'Retorno comercial')
    );

    -- O registro de origem passa a aguardar o retorno.
    UPDATE public.service_interactions
       SET status = 'aguardando_retorno', updated_at = now()
     WHERE id = v_id AND status IN ('aberto', 'em_andamento');

    INSERT INTO public.service_interaction_history (
      interaction_id, action, from_status, to_status, notes, actor_id
    ) VALUES (
      v_id, 'follow_up_criado', v_status::text, 'aguardando_retorno',
      'Retorno agendado.', v_uid
    );
  END IF;

  RETURN jsonb_build_object('id', v_id, 'follow_up_id', v_follow, 'record_kind', v_kind);
END $$;
REVOKE ALL ON FUNCTION public.crm_create_appointment(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_create_appointment(uuid, jsonb) TO authenticated, service_role;

-- 5.3 Registro de contato (o que aconteceu) — o follow-up gerado
--     é sempre um FOLLOW-UP vinculado ao registro de origem.
DROP FUNCTION IF EXISTS public.crm_register_contact(uuid, text, text, jsonb, boolean);

CREATE OR REPLACE FUNCTION public.crm_register_contact(
  p_interaction uuid,
  p_result text,
  p_notes text,
  p_next jsonb DEFAULT NULL,
  p_close boolean DEFAULT false
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.service_interactions%ROWTYPE;
  v_follow uuid;
  v_status public.service_status;
BEGIN
  SELECT * INTO v_row FROM public.service_interactions WHERE id = p_interaction FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Atendimento não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.crm_can_edit_interaction(v_row.company_id, v_row.assigned_to, v_row.created_by) THEN
    RAISE EXCEPTION 'Sem permissão para alterar este atendimento.' USING ERRCODE = '42501';
  END IF;

  v_status := CASE WHEN p_close THEN 'concluido'::public.service_status
                   WHEN v_row.status = 'aberto' THEN 'em_andamento'::public.service_status
                   ELSE v_row.status END;

  UPDATE public.service_interactions SET
    status = v_status,
    result = COALESCE(NULLIF(p_result, '')::public.service_result, result),
    result_notes = COALESCE(NULLIF(p_notes, ''), result_notes),
    last_contact_at = now(),
    completed_at = CASE WHEN p_close THEN now() ELSE completed_at END,
    updated_at = now()
  WHERE id = p_interaction;

  INSERT INTO public.service_interaction_history (
    interaction_id, action, from_status, to_status, result, notes, actor_id
  ) VALUES (
    p_interaction,
    CASE WHEN p_close THEN 'concluido' ELSE 'resultado_registrado' END,
    v_row.status::text,
    v_status::text,
    NULLIF(p_result, ''),
    p_notes,
    v_uid
  );

  IF p_next IS NOT NULL AND NULLIF(p_next->>'scheduled_at', '') IS NOT NULL THEN
    v_follow := public.crm_insert_interaction(
      v_row.company_id,
      v_row.assigned_to,
      v_row.customer_id,
      v_row.prospect_name,
      v_row.prospect_phone,
      v_row.type,
      COALESCE(NULLIF(v_next->>'channel', '')::public.service_channel, v_row.channel),
      'aberto'::public.service_status,
      NULL,
      COALESCE(NULLIF(p_next->>'objective', ''), 'Retorno comercial'),
      NULLIF(p_next->>'notes', ''),
      (p_next->>'scheduled_at')::timestamptz,
      v_row.seller_type,
      NULLIF(p_next->>'visit_location', ''),
      NULLIF(p_next->>'objective', ''),
      NULL,
      v_row.id,
      'follow_up',
      NULL
    );

    INSERT INTO public.service_interaction_history (
      interaction_id, action, to_status, to_scheduled_at, notes, actor_id
    ) VALUES (
      v_follow, 'follow_up_criado', 'aberto', (p_next->>'scheduled_at')::timestamptz,
      'Retorno agendado a partir do atendimento de origem.', v_uid
    );

    INSERT INTO public.crm_notifications (company_id, user_id, interaction_id, type, title, body)
    VALUES (
      v_row.company_id, v_row.assigned_to, v_follow, 'retorno_agendado',
      'Retorno agendado',
      COALESCE(NULLIF(p_next->>'objective', ''), 'Retorno comercial')
    );

    -- O atendimento passa a aguardar o retorno.
    IF NOT p_close THEN
      UPDATE public.service_interactions
         SET status = 'aguardando_retorno', updated_at = now()
       WHERE id = p_interaction AND status IN ('aberto', 'em_andamento');
    END IF;
  END IF;

  RETURN jsonb_build_object('id', p_interaction, 'follow_up_id', v_follow, 'record_kind', v_row.record_kind);
END $$;
REVOKE ALL ON FUNCTION public.crm_register_contact(uuid, text, text, jsonb, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_register_contact(uuid, text, text, jsonb, boolean) TO authenticated, service_role;

-- 5.4 Vínculo de origem: um agendamento pode ser ligado a um
--     atendimento anterior (sem perder histórico).
CREATE OR REPLACE FUNCTION public.crm_link_origin(p_interaction uuid, p_origin uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.service_interactions%ROWTYPE;
  v_origin_row public.service_interactions%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.service_interactions WHERE id = p_interaction FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registro não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.crm_can_edit_interaction(v_row.company_id, v_row.assigned_to, v_row.created_by) THEN
    RAISE EXCEPTION 'Sem permissão para vincular este registro.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_origin_row FROM public.service_interactions WHERE id = p_origin;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registro de origem não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF v_origin_row.company_id <> v_row.company_id THEN
    RAISE EXCEPTION 'O registro de origem deve pertencer à mesma empresa.' USING ERRCODE = '22023';
  END IF;
  IF v_origin_row.id = v_row.id THEN
    RAISE EXCEPTION 'Um registro não pode ser origem de si mesmo.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.service_interactions
     SET follow_up_of = p_origin, updated_at = now()
   WHERE id = p_interaction;

  INSERT INTO public.service_interaction_history (
    interaction_id, action, from_status, to_status, notes, actor_id
  ) VALUES (
    p_interaction, 'vinculado', v_row.status::text, v_row.status::text,
    'Vinculado a um registro anterior (' || v_origin_row.record_kind || ').', v_uid
  );
END $$;
REVOKE ALL ON FUNCTION public.crm_link_origin(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_link_origin(uuid, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------
-- 6. Alertas: passam a informar o conceito (a ação sugerida
--    depende dele: "registrar atendimento" ou "reagendar").
-- ---------------------------------------------------------------
DROP FUNCTION IF EXISTS public.crm_alerts(uuid);

CREATE OR REPLACE FUNCTION public.crm_alerts(p_company uuid)
RETURNS TABLE(
  id uuid,
  interaction_id uuid,
  record_kind text,
  type text,
  title text,
  body text,
  scheduled_at timestamptz,
  user_id uuid,
  delay_minutes integer
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tz text;
  v_manage boolean;
  v_today date;
BEGIN
  IF v_uid IS NULL OR NOT public.is_member_of(p_company) THEN
    RAISE EXCEPTION 'Sem acesso a esta empresa.' USING ERRCODE = '42501';
  END IF;

  SELECT c.timezone INTO v_tz FROM public.companies c WHERE c.id = p_company;
  v_tz := COALESCE(v_tz, 'America/Fortaleza');
  v_today := (now() AT TIME ZONE v_tz)::date;
  v_manage := public.crm_can_manage_company(p_company);

  RETURN QUERY
  SELECT
    si.id,
    si.id,
    si.record_kind,
    CASE
      WHEN si.scheduled_at <= now() THEN 'vencido'
      WHEN si.scheduled_at <= now() + interval '60 minutes' THEN 'imediato'
      ELSE 'hoje'
    END AS type,
    CASE
      WHEN si.scheduled_at <= now() THEN 'Compromisso vencido'
      WHEN si.scheduled_at <= now() + interval '60 minutes' THEN 'Compromisso próximo do horário'
      ELSE 'Retorno agendado para hoje'
    END AS title,
    COALESCE(cust.name, si.prospect_name, 'Cliente não informado') || ' — ' || COALESCE(si.subject, 'Compromisso') AS body,
    si.scheduled_at,
    si.assigned_to,
    GREATEST(0, (EXTRACT(EPOCH FROM (now() - si.scheduled_at)) / 60)::int) AS delay_minutes
  FROM public.service_interactions si
  LEFT JOIN public.customers cust ON cust.id = si.customer_id AND cust.company_id = si.company_id
  WHERE si.company_id = p_company
    AND si.status NOT IN ('concluido', 'cancelado')
    AND si.scheduled_at IS NOT NULL
    AND (
      si.scheduled_at <= now()
      OR si.scheduled_at <= now() + interval '60 minutes'
      OR (si.scheduled_at AT TIME ZONE v_tz)::date = v_today
    )
    AND (v_manage OR si.assigned_to = v_uid OR si.created_by = v_uid)
  ORDER BY si.scheduled_at ASC;
END $$;
REVOKE ALL ON FUNCTION public.crm_alerts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_alerts(uuid) TO authenticated, service_role;
