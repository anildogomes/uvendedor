-- =========================================================
-- CRM Comercial — Regras de negócio no banco
--
--  - View crm_appointments: agenda enriquecida (cliente, vendedor,
--    fuso da empresa) com situação DERIVADA ("vencido") e data/hora
--    local. Filtros e paginação passam a ser feitos no banco.
--  - crm_period_bounds: limites de período (dia/semana/mês) no fuso
--    configurado da empresa (padrão America/Fortaleza).
--  - Funções de escrita (uma transação, histórico garantido):
--      crm_create_appointment   (cria atendimento + follow-up encadeado)
--      crm_register_contact     (registra contato / conclui + follow-up)
--      crm_reschedule_appointment
--      crm_cancel_appointment
--      crm_update_appointment
--      crm_create_prospect / crm_update_prospect / crm_convert_prospect
--  - crm_notifications + trigger: alertas internos (reagendamento e
--    retorno agendado) vinculados ao vendedor responsável.
-- =========================================================

-- ---------------------------------------------------------------
-- 1. Limites de período no fuso da empresa
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_period_bounds(
  p_company uuid,
  p_period text,
  p_anchor date DEFAULT NULL
)
RETURNS TABLE(start_at timestamptz, end_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_tz text;
  v_day date;
  v_start date;
  v_end date;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_member_of(p_company) THEN
    RAISE EXCEPTION 'Sem acesso a esta empresa.' USING ERRCODE = '42501';
  END IF;

  SELECT c.timezone INTO v_tz FROM public.companies c WHERE c.id = p_company;
  v_tz := COALESCE(v_tz, 'America/Fortaleza');
  v_day := COALESCE(p_anchor, (now() AT TIME ZONE v_tz)::date);

  IF p_period = 'dia' THEN
    v_start := v_day;
    v_end := v_day + 1;
  ELSIF p_period = 'semana' THEN
    v_start := v_day - ((EXTRACT(ISODOW FROM v_day)::int) - 1);
    v_end := v_start + 7;
  ELSIF p_period = 'mes' THEN
    v_start := date_trunc('month', v_day)::date;
    v_end := (date_trunc('month', v_day) + interval '1 month')::date;
  ELSIF p_period = 'concluidos_mes' THEN
    v_start := date_trunc('month', v_day)::date;
    v_end := (date_trunc('month', v_day) + interval '1 month')::date;
  ELSE
    v_start := '-infinity'::date;
    v_end := 'infinity'::date;
  END IF;

  RETURN QUERY SELECT
    (v_start::timestamp AT TIME ZONE v_tz),
    (v_end::timestamp AT TIME ZONE v_tz);
END $$;
REVOKE ALL ON FUNCTION public.crm_period_bounds(uuid, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_period_bounds(uuid, text, date) TO authenticated, service_role;

-- ---------------------------------------------------------------
-- 2. View da agenda
-- ---------------------------------------------------------------
CREATE OR REPLACE VIEW public.crm_appointments WITH (security_invoker = true) AS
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
  (now() AT TIME ZONE co.timezone)::date AS company_today
FROM public.service_interactions si
LEFT JOIN public.customers cust
  ON cust.id = si.customer_id AND cust.company_id = si.company_id
LEFT JOIN public.profiles prof
  ON prof.id = si.assigned_to
JOIN public.companies co
  ON co.id = si.company_id;

GRANT SELECT ON public.crm_appointments TO authenticated, anon;
GRANT ALL ON public.crm_appointments TO service_role;

-- ---------------------------------------------------------------
-- 3. Notificações internas
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.crm_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  interaction_id uuid REFERENCES public.service_interactions(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('reagendamento', 'retorno_agendado', 'atendimento_criado')),
  title text NOT NULL,
  body text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS crm_notifications_company_user_idx
  ON public.crm_notifications(company_id, user_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_notifications TO authenticated;
GRANT ALL ON public.crm_notifications TO service_role;

ALTER TABLE public.crm_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members view company notifications" ON public.crm_notifications;
CREATE POLICY "Members view company notifications"
  ON public.crm_notifications FOR SELECT TO authenticated
  USING (public.is_member_of(company_id) AND (user_id = auth.uid() OR public.crm_can_manage_company(company_id)));

DROP POLICY IF EXISTS "Members update own notifications" ON public.crm_notifications;
CREATE POLICY "Members update own notifications"
  ON public.crm_notifications FOR UPDATE TO authenticated
  USING (public.is_member_of(company_id) AND (user_id = auth.uid() OR public.crm_can_manage_company(company_id)))
  WITH CHECK (public.is_member_of(company_id) AND (user_id = auth.uid() OR public.crm_can_manage_company(company_id)));

DROP POLICY IF EXISTS "Members delete own notifications" ON public.crm_notifications;
CREATE POLICY "Members delete own notifications"
  ON public.crm_notifications FOR DELETE TO authenticated
  USING (public.is_member_of(company_id) AND (user_id = auth.uid() OR public.crm_can_manage_company(company_id)));

-- ---------------------------------------------------------------
-- 4. Helpers de escrita
-- ---------------------------------------------------------------

-- Verifica se o usuário pode alterar o atendimento informado.
CREATE OR REPLACE FUNCTION public.crm_can_edit_interaction(p_company uuid, p_assigned uuid, p_created uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_member_of(p_company)
    AND (
      public.crm_can_manage_company(p_company)
      OR p_assigned = auth.uid()
      OR p_created = auth.uid()
    )
$$;
REVOKE ALL ON FUNCTION public.crm_can_edit_interaction(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_can_edit_interaction(uuid, uuid, uuid) TO authenticated, service_role;

-- Cria um atendimento encadeado a partir de um atendimento anterior.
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
  p_follow_up_of uuid
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_id uuid;
BEGIN
  INSERT INTO public.service_interactions (
    company_id, customer_id, prospect_name, prospect_phone, type, channel, status, result,
    subject, description, assigned_to, created_by, scheduled_at, seller_type, visit_location,
    objective, visit_address, follow_up_of
  ) VALUES (
    p_company, p_customer, p_prospect_name, p_prospect_phone, p_type, p_channel, p_status, p_result,
    p_subject, p_description, p_assigned, v_uid, p_scheduled_at, p_seller_type, p_visit_location,
    p_objective, p_visit_address, p_follow_up_of
  ) RETURNING id INTO v_id;

  INSERT INTO public.service_interaction_history (
    interaction_id, action, to_status, to_scheduled_at, result, notes, actor_id
  ) VALUES (
    v_id, 'criado', p_status::text, p_scheduled_at, p_result::text, p_description, v_uid
  );

  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.crm_insert_interaction(uuid, uuid, uuid, text, text, public.service_type, public.service_channel, public.service_status, public.service_result, text, text, timestamptz, text, text, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_insert_interaction(uuid, uuid, uuid, text, text, public.service_type, public.service_channel, public.service_status, public.service_result, text, text, timestamptz, text, text, text, text, uuid) TO authenticated, service_role;

-- Cria o atendimento e, se informado, o retorno encadeado.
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
BEGIN
  IF v_uid IS NULL OR NOT public.is_member_of(p_company) THEN
    RAISE EXCEPTION 'Sem acesso a esta empresa.' USING ERRCODE = '42501';
  END IF;

  v_assigned := COALESCE(NULLIF(p_payload->>'assigned_to', '')::uuid, v_uid);
  IF v_assigned <> v_uid AND NOT public.crm_can_manage_company(p_company) THEN
    RAISE EXCEPTION 'Somente gestores podem atribuir atendimentos a outros vendedores.' USING ERRCODE = '42501';
  END IF;

  v_type := COALESCE((p_payload->>'type')::public.service_type, 'atendimento'::public.service_type);
  v_channel := COALESCE((p_payload->>'channel')::public.service_channel, 'telefone'::public.service_channel);
  v_seller_type := COALESCE(p_payload->>'seller_type', 'interno');
  v_subject := COALESCE(NULLIF(p_payload->>'subject', ''), 'Contato comercial');
  v_status := COALESCE((p_payload->>'status')::public.service_status, 'aberto'::public.service_status);

  v_id := public.crm_insert_interaction(
    p_company,
    v_assigned,
    NULLIF(p_payload->>'customer_id', '')::uuid,
    NULLIF(p_payload->>'prospect_name', ''),
    NULLIF(p_payload->>'prospect_phone', ''),
    v_type,
    v_channel,
    v_status,
    (p_payload->>'result')::public.service_result,
    v_subject,
    NULLIF(p_payload->>'description', ''),
    NULLIF(p_payload->>'scheduled_at', '')::timestamptz,
    v_seller_type,
    NULLIF(p_payload->>'visit_location', ''),
    NULLIF(p_payload->>'objective', ''),
    NULLIF(p_payload->>'visit_address', ''),
    NULL
  );

  INSERT INTO public.crm_notifications (company_id, user_id, interaction_id, type, title, body)
  VALUES (
    p_company, v_assigned, v_id, 'atendimento_criado',
    'Novo atendimento registrado',
    v_subject
  );

  -- Retorno encadeado (§4: "se houver novo contato, criar novo atendimento vinculado")
  v_next := p_payload->'next_contact';
  IF v_next IS NOT NULL AND NULLIF(v_next->>'scheduled_at', '') IS NOT NULL THEN
    v_follow := public.crm_insert_interaction(
      p_company,
      v_assigned,
      NULLIF(p_payload->>'customer_id', '')::uuid,
      NULLIF(p_payload->>'prospect_name', ''),
      NULLIF(p_payload->>'prospect_phone', ''),
      v_type,
      COALESCE((v_next->>'channel')::public.service_channel, v_channel),
      'aberto'::public.service_status,
      NULL,
      COALESCE(NULLIF(v_next->>'objective', ''), 'Retorno comercial'),
      NULLIF(v_next->>'notes', ''),
      (v_next->>'scheduled_at')::timestamptz,
      v_seller_type,
      NULLIF(v_next->>'visit_location', ''),
      NULLIF(v_next->>'objective', ''),
      NULL,
      v_id
    );

    INSERT INTO public.service_interaction_history (
      interaction_id, action, to_status, to_scheduled_at, notes, actor_id
    ) VALUES (
      v_follow, 'follow_up_criado', 'aberto', (v_next->>'scheduled_at')::timestamptz,
      'Retorno agendado a partir do atendimento de origem.', v_uid
    );

    INSERT INTO public.crm_notifications (company_id, user_id, interaction_id, type, title, body)
    VALUES (
      p_company, v_assigned, v_follow, 'retorno_agendado',
      'Retorno agendado',
      COALESCE(NULLIF(v_next->>'objective', ''), 'Retorno comercial')
    );

    -- O atendimento de origem passa a aguardar o retorno.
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

  RETURN jsonb_build_object('id', v_id, 'follow_up_id', v_follow);
END $$;
REVOKE ALL ON FUNCTION public.crm_create_appointment(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_create_appointment(uuid, jsonb) TO authenticated, service_role;

-- Registra o contato (e opcionalmente conclui + cria retorno).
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
    result = COALESCE((p_result)::public.service_result, result),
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
    p_result,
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
      COALESCE((p_next->>'channel')::public.service_channel, v_row.channel),
      'aberto'::public.service_status,
      NULL,
      COALESCE(NULLIF(p_next->>'objective', ''), 'Retorno comercial'),
      NULLIF(p_next->>'notes', ''),
      (p_next->>'scheduled_at')::timestamptz,
      v_row.seller_type,
      NULLIF(p_next->>'visit_location', ''),
      NULLIF(p_next->>'objective', ''),
      NULL,
      v_row.id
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

    -- O atendimento de origem passa a aguardar o retorno.
    IF NOT p_close THEN
      UPDATE public.service_interactions
         SET status = 'aguardando_retorno', updated_at = now()
       WHERE id = p_interaction AND status IN ('aberto', 'em_andamento');
    END IF;
  END IF;

  RETURN jsonb_build_object('id', p_interaction, 'follow_up_id', v_follow);
END $$;
REVOKE ALL ON FUNCTION public.crm_register_contact(uuid, text, text, jsonb, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_register_contact(uuid, text, text, jsonb, boolean) TO authenticated, service_role;

-- Reagendamento: guarda data original no histórico e registra quem alterou.
CREATE OR REPLACE FUNCTION public.crm_reschedule_appointment(
  p_interaction uuid,
  p_scheduled_at timestamptz,
  p_reason text
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.service_interactions%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.service_interactions WHERE id = p_interaction FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Atendimento não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.crm_can_edit_interaction(v_row.company_id, v_row.assigned_to, v_row.created_by) THEN
    RAISE EXCEPTION 'Sem permissão para reagendar este atendimento.' USING ERRCODE = '42501';
  END IF;
  IF p_scheduled_at IS NULL THEN
    RAISE EXCEPTION 'Informe a nova data e hora.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.service_interactions SET
    scheduled_at = p_scheduled_at,
    rescheduled_at = now(),
    rescheduled_by = v_uid,
    updated_at = now()
  WHERE id = p_interaction;

  INSERT INTO public.service_interaction_history (
    interaction_id, action, from_scheduled_at, to_scheduled_at, from_status, to_status, notes, actor_id
  ) VALUES (
    p_interaction, 'reagendado', v_row.scheduled_at, p_scheduled_at,
    v_row.status::text, v_row.status::text, p_reason, v_uid
  );

  INSERT INTO public.crm_notifications (company_id, user_id, interaction_id, type, title, body)
  VALUES (
    v_row.company_id, v_row.assigned_to, p_interaction, 'reagendamento',
    'Atendimento reagendado',
    COALESCE(NULLIF(p_reason, ''), v_row.subject)
  );
END $$;
REVOKE ALL ON FUNCTION public.crm_reschedule_appointment(uuid, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_reschedule_appointment(uuid, timestamptz, text) TO authenticated, service_role;

-- Cancelamento: exige justificativa e preserva o histórico.
CREATE OR REPLACE FUNCTION public.crm_cancel_appointment(p_interaction uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.service_interactions%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.service_interactions WHERE id = p_interaction FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Atendimento não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.crm_can_edit_interaction(v_row.company_id, v_row.assigned_to, v_row.created_by) THEN
    RAISE EXCEPTION 'Sem permissão para cancelar este atendimento.' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(btrim(COALESCE(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Informe a justificativa do cancelamento.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.service_interactions SET
    status = 'cancelado',
    cancel_reason = p_reason,
    updated_at = now()
  WHERE id = p_interaction;

  INSERT INTO public.service_interaction_history (
    interaction_id, action, from_status, to_status, notes, actor_id
  ) VALUES (
    p_interaction, 'cancelado', v_row.status::text, 'cancelado', p_reason, v_uid
  );
END $$;
REVOKE ALL ON FUNCTION public.crm_cancel_appointment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_cancel_appointment(uuid, text) TO authenticated, service_role;

-- Edição de campos do atendimento (sem tocar em data/situação).
CREATE OR REPLACE FUNCTION public.crm_update_appointment(p_interaction uuid, p_payload jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.service_interactions%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.service_interactions WHERE id = p_interaction FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Atendimento não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.crm_can_edit_interaction(v_row.company_id, v_row.assigned_to, v_row.created_by) THEN
    RAISE EXCEPTION 'Sem permissão para editar este atendimento.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.service_interactions SET
    customer_id = CASE WHEN p_payload ? 'customer_id'
      THEN NULLIF(p_payload->>'customer_id', '')::uuid ELSE customer_id END,
    prospect_name = CASE WHEN p_payload ? 'prospect_name'
      THEN NULLIF(p_payload->>'prospect_name', '') ELSE prospect_name END,
    prospect_phone = CASE WHEN p_payload ? 'prospect_phone'
      THEN NULLIF(p_payload->>'prospect_phone', '') ELSE prospect_phone END,
    type = COALESCE((p_payload->>'type')::public.service_type, type),
    channel = COALESCE((p_payload->>'channel')::public.service_channel, channel),
    subject = CASE WHEN p_payload ? 'subject' THEN NULLIF(p_payload->>'subject', '') ELSE subject END,
    description = CASE WHEN p_payload ? 'description' THEN NULLIF(p_payload->>'description', '') ELSE description END,
    seller_type = COALESCE(p_payload->>'seller_type', seller_type),
    visit_location = CASE WHEN p_payload ? 'visit_location'
      THEN NULLIF(p_payload->>'visit_location', '') ELSE visit_location END,
    objective = CASE WHEN p_payload ? 'objective' THEN NULLIF(p_payload->>'objective', '') ELSE objective END,
    visit_address = CASE WHEN p_payload ? 'visit_address' THEN NULLIF(p_payload->>'visit_address', '') ELSE visit_address END,
    updated_at = now()
  WHERE id = p_interaction;

  INSERT INTO public.service_interaction_history (
    interaction_id, action, from_status, to_status, notes, actor_id
  ) VALUES (
    p_interaction, 'atualizado', v_row.status::text, v_row.status::text,
    'Registro editado.', v_uid
  );
END $$;
REVOKE ALL ON FUNCTION public.crm_update_appointment(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_update_appointment(uuid, jsonb) TO authenticated, service_role;

-- ---------------------------------------------------------------
-- 5. Prospecção
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_create_prospect(p_company uuid, p_payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_id uuid;
  v_owner uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_member_of(p_company) THEN
    RAISE EXCEPTION 'Sem acesso a esta empresa.' USING ERRCODE = '42501';
  END IF;

  v_owner := COALESCE(NULLIF(p_payload->>'owner_id', '')::uuid, v_uid);

  INSERT INTO public.crm_prospects (
    company_id, company_name, contact_name, phone, whatsapp, city, owner_id, origin,
    first_contact_at, opportunity, status, next_contact_at, notes, created_by
  ) VALUES (
    p_company,
    COALESCE(NULLIF(p_payload->>'company_name', ''), 'Prospect sem identificação'),
    NULLIF(p_payload->>'contact_name', ''),
    NULLIF(p_payload->>'phone', ''),
    NULLIF(p_payload->>'whatsapp', ''),
    NULLIF(p_payload->>'city', ''),
    v_owner,
    NULLIF(p_payload->>'origin', ''),
    NULLIF(p_payload->>'first_contact_at', '')::timestamptz,
    NULLIF(p_payload->>'opportunity', ''),
    COALESCE((p_payload->>'status')::public.crm_prospect_status, 'novo'::public.crm_prospect_status),
    NULLIF(p_payload->>'next_contact_at', '')::timestamptz,
    NULLIF(p_payload->>'notes', ''),
    v_uid
  ) RETURNING id INTO v_id;

  INSERT INTO public.crm_prospect_history (prospect_id, action, to_status, notes, actor_id)
  VALUES (v_id, 'criado', COALESCE((p_payload->>'status')::public.crm_prospect_status, 'novo')::text,
          NULLIF(p_payload->>'opportunity', ''), v_uid);

  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.crm_create_prospect(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_create_prospect(uuid, jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.crm_update_prospect(p_prospect uuid, p_payload jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.crm_prospects%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.crm_prospects WHERE id = p_prospect FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Prospect não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (public.crm_can_manage_company(v_row.company_id) OR v_row.owner_id = v_uid OR v_row.created_by = v_uid) THEN
    RAISE EXCEPTION 'Sem permissão para editar este prospect.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.crm_prospects SET
    company_name = COALESCE(p_payload->>'company_name', company_name),
    contact_name = CASE WHEN p_payload ? 'contact_name' THEN NULLIF(p_payload->>'contact_name', '') ELSE contact_name END,
    phone = CASE WHEN p_payload ? 'phone' THEN NULLIF(p_payload->>'phone', '') ELSE phone END,
    whatsapp = CASE WHEN p_payload ? 'whatsapp' THEN NULLIF(p_payload->>'whatsapp', '') ELSE whatsapp END,
    city = CASE WHEN p_payload ? 'city' THEN NULLIF(p_payload->>'city', '') ELSE city END,
    owner_id = COALESCE(NULLIF(p_payload->>'owner_id', '')::uuid, owner_id),
    origin = CASE WHEN p_payload ? 'origin' THEN NULLIF(p_payload->>'origin', '') ELSE origin END,
    first_contact_at = CASE WHEN p_payload ? 'first_contact_at'
      THEN NULLIF(p_payload->>'first_contact_at', '')::timestamptz ELSE first_contact_at END,
    opportunity = CASE WHEN p_payload ? 'opportunity' THEN NULLIF(p_payload->>'opportunity', '') ELSE opportunity END,
    status = COALESCE((p_payload->>'status')::public.crm_prospect_status, status),
    next_contact_at = CASE WHEN p_payload ? 'next_contact_at'
      THEN NULLIF(p_payload->>'next_contact_at', '')::timestamptz ELSE next_contact_at END,
    notes = CASE WHEN p_payload ? 'notes' THEN NULLIF(p_payload->>'notes', '') ELSE notes END,
    updated_at = now()
  WHERE id = p_prospect;

  INSERT INTO public.crm_prospect_history (prospect_id, action, from_status, to_status, notes, actor_id)
  VALUES (
    p_prospect, 'atualizado', v_row.status::text,
    COALESCE((p_payload->>'status')::public.crm_prospect_status, v_row.status)::text,
    NULLIF(p_payload->>'notes', ''), v_uid
  );
END $$;
REVOKE ALL ON FUNCTION public.crm_update_prospect(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_update_prospect(uuid, jsonb) TO authenticated, service_role;

-- Conversão do prospect em cliente: reutiliza o cadastro de clientes
-- existente (por documento, telefone ou nome) para não duplicar.
CREATE OR REPLACE FUNCTION public.crm_convert_prospect(p_prospect uuid, p_payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.crm_prospects%ROWTYPE;
  v_customer uuid;
  v_document text := NULLIF(btrim(COALESCE(p_payload->>'document', '')), '');
  v_phone text := NULLIF(btrim(COALESCE(p_payload->>'phone', v_row.phone)), '');
  v_name text := COALESCE(NULLIF(p_payload->>'company_name', ''), v_row.company_name);
BEGIN
  SELECT * INTO v_row FROM public.crm_prospects WHERE id = p_prospect FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Prospect não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (public.crm_can_manage_company(v_row.company_id) OR v_row.owner_id = v_uid OR v_row.created_by = v_uid) THEN
    RAISE EXCEPTION 'Sem permissão para converter este prospect.' USING ERRCODE = '42501';
  END IF;

  IF v_document IS NOT NULL THEN
    SELECT id INTO v_customer FROM public.customers
     WHERE company_id = v_row.company_id AND document = v_document LIMIT 1;
  END IF;
  IF v_customer IS NULL AND v_phone IS NOT NULL THEN
    SELECT id INTO v_customer FROM public.customers
     WHERE company_id = v_row.company_id AND phone = v_phone LIMIT 1;
  END IF;
  IF v_customer IS NULL THEN
    SELECT id INTO v_customer FROM public.customers
     WHERE company_id = v_row.company_id AND lower(name) = lower(v_name) LIMIT 1;
  END IF;

  IF v_customer IS NULL THEN
    INSERT INTO public.customers (
      company_id, name, phone, document, city, notes, created_by
    ) VALUES (
      v_row.company_id, v_name, v_phone, v_document, v_row.city,
      'Convertido a partir da prospecção ' || v_row.company_name, v_uid
    ) RETURNING id INTO v_customer;
  END IF;

  UPDATE public.crm_prospects SET
    customer_id = v_customer,
    status = 'convertido',
    next_contact_at = NULL,
    updated_at = now()
  WHERE id = p_prospect;

  INSERT INTO public.crm_prospect_history (prospect_id, action, from_status, to_status, notes, actor_id)
  VALUES (
    p_prospect, 'convertido', v_row.status::text, 'convertido',
    'Vinculado ao cliente ' || v_name, v_uid
  );

  RETURN v_customer;
END $$;
REVOKE ALL ON FUNCTION public.crm_convert_prospect(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_convert_prospect(uuid, jsonb) TO authenticated, service_role;
