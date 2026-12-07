-- =========================================================
-- CRM Comercial — CONVERSÃO TOLERANTE DE ENUMS (correção)
-- =========================================================
--
-- Correção da falha de gravação do AGENDAMENTO:
-- o painel enviava `status: "pendente"` (rótulo de FILTRO, que não
-- existe no enum `public.service_status`). O cast direto
-- `::public.service_status` abortava a gravação com
-- "invalid input value for enum service_status: "pendente"" (22P02)
-- e a transação inteira era desfeita.
--
-- Esta migration:
--   1) cria `public.crm_enum_label(...)` — resolve um rótulo de texto
--      no catálogo de enums e devolve o PADRÃO quando o rótulo não
--      pertence ao enum (validação continua 100% no banco);
--   2) redefine as funções de escrita do CRM para usar esse helper:
--      nenhum valor desconhecido derruba mais a gravação e o rótulo
--      gravado sempre pertence ao enum.
--
-- É IDEMPOTENTE: pode ser executada quantas vezes for preciso
-- (inclusive depois de 20261206126000 / 130000 / 140000 já aplicadas).
-- Nada é apagado, nenhuma tabela/função nova de domínio é criada
-- (apenas a função auxiliar de conversão de rótulo).
-- =========================================================

-- ---------------------------------------------------------------
-- 1. Conversão tolerante de texto para os enums do CRM
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_enum_label(
  p_value text,
  p_type_name text,
  p_default text DEFAULT NULL
)
RETURNS text LANGUAGE plpgsql STABLE SET search_path = public, pg_catalog AS $$
DECLARE
  v_label text;
BEGIN
  IF p_value IS NULL OR btrim(p_value) = '' THEN
    RETURN p_default;
  END IF;

  SELECT e.enumlabel INTO v_label
    FROM pg_catalog.pg_enum e
    JOIN pg_catalog.pg_type t ON t.oid = e.enumtypid
    JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
   WHERE n.nspname = 'public'
     AND t.typname = p_type_name
     AND e.enumlabel = btrim(p_value);

  IF v_label IS NULL THEN
    RETURN p_default;
  END IF;

  RETURN v_label;
END $$;
REVOKE ALL ON FUNCTION public.crm_enum_label(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_enum_label(text, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------
-- 2. Criação de ATENDIMENTO / AGENDAMENTO (status, tipo, canal e
--    resultado tolerantes a rótulos antigos)
-- ---------------------------------------------------------------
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
  v_prospect uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_member_of(p_company) THEN
    RAISE EXCEPTION 'Sem acesso a esta empresa.' USING ERRCODE = '42501';
  END IF;

  v_assigned := COALESCE(NULLIF(p_payload->>'assigned_to', '')::uuid, v_uid);
  IF v_assigned <> v_uid AND NOT public.crm_can_manage_company(p_company) THEN
    RAISE EXCEPTION 'Somente gestores podem atribuir atendimentos a outros vendedores.' USING ERRCODE = '42501';
  END IF;

  v_type := public.crm_enum_label(p_payload->>'type', 'service_type', 'atendimento')::public.service_type;
  v_channel := public.crm_enum_label(p_payload->>'channel', 'service_channel', 'telefone')::public.service_channel;
  v_seller_type := COALESCE(NULLIF(p_payload->>'seller_type', ''), 'interno');
  v_subject := COALESCE(NULLIF(p_payload->>'subject', ''), 'Contato comercial');
  v_status := public.crm_enum_label(p_payload->>'status', 'service_status', 'aberto')::public.service_status;

  -- Conceito: ATENDIMENTO (o que aconteceu) ou AGENDAMENTO (compromisso futuro).
  v_kind := COALESCE(NULLIF(p_payload->>'record_kind', ''), 'atendimento');
  IF v_kind NOT IN ('atendimento', 'agendamento') THEN
    RAISE EXCEPTION 'Conceito inválido. Use "atendimento" ou "agendamento".' USING ERRCODE = '22023';
  END IF;

  -- Prospecção vinculada (cadastro único — não duplica cliente).
  v_prospect := NULLIF(p_payload->>'prospect_id', '')::uuid;
  IF v_prospect IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.crm_prospects p
    WHERE p.id = v_prospect AND p.company_id = p_company
  ) THEN
    RAISE EXCEPTION 'Prospect inválido.' USING ERRCODE = '22023';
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
    public.crm_enum_label(p_payload->>'result', 'service_result', NULL)::public.service_result,
    v_subject,
    NULLIF(p_payload->>'description', ''),
    NULLIF(p_payload->>'scheduled_at', '')::timestamptz,
    v_seller_type,
    NULLIF(p_payload->>'visit_location', ''),
    NULLIF(p_payload->>'objective', ''),
    NULLIF(p_payload->>'visit_address', ''),
    v_origin,
    v_kind,
    NULLIF(p_payload->>'result_notes', ''),
    v_prospect
  );

  INSERT INTO public.crm_notifications (company_id, user_id, interaction_id, type, title, body)
  VALUES (
    p_company, v_assigned, v_id, 'atendimento_criado',
    CASE WHEN v_kind = 'agendamento' THEN 'Novo agendamento criado' ELSE 'Novo atendimento registrado' END,
    v_subject
  );

  -- FOLLOW-UP: próximo contato programado como consequência.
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
      COALESCE(public.crm_enum_label(v_next->>'channel', 'service_channel', NULL)::public.service_channel, v_channel),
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
      NULL,
      v_prospect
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

-- ---------------------------------------------------------------
-- 3. Registro de contato (resultado e canal tolerantes)
-- ---------------------------------------------------------------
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
    result = COALESCE(public.crm_enum_label(p_result, 'service_result', NULL)::public.service_result, result),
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
      COALESCE(public.crm_enum_label(p_next->>'channel', 'service_channel', NULL)::public.service_channel, v_row.channel),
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
      NULL,
      v_row.prospect_id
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

-- ---------------------------------------------------------------
-- 4. Edição do atendimento (tipo e canal tolerantes)
-- ---------------------------------------------------------------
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
    visit_address = CASE WHEN p_payload ? 'visit_address'
      THEN NULLIF(p_payload->>'visit_address', '') ELSE visit_address END,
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

-- ---------------------------------------------------------------
-- 5. Edição da prospecção (etapa tolerante)
-- ---------------------------------------------------------------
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
    opportunity = CASE WHEN p_payload ? 'opportunity'
      THEN NULLIF(p_payload->>'opportunity', '') ELSE opportunity END,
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

-- ---------------------------------------------------------------
-- 6. Conferência (somente leitura — não altera nada)
-- ---------------------------------------------------------------
SELECT
  public.crm_enum_label('pendente', 'service_status', 'aberto') AS status_desconhecido,
  public.crm_enum_label('aberto', 'service_status', 'aberto')     AS status_valido,
  public.crm_enum_label('whatsapp', 'service_channel', 'telefone') AS canal_valido,
  public.crm_enum_label('novo', 'crm_prospect_status', 'novo')     AS etapa_valida;
