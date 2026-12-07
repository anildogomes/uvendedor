-- ===================================================================
-- UVENDEDOR — ETAPA 5
-- Prospecção comercial e histórico do cliente.
--
-- Princípios (ETAPAS 1–4):
--   - nada é duplicado: as prospecções usam a tabela `crm_prospects`
--     já existente e os atendimentos continuam em `service_interactions`;
--   - o histórico nunca é apagado: cada mudança de etapa vira uma linha
--     em `crm_prospect_history` (ações 'criado', 'atualizado', 'perdido',
--     'convertido');
--   - a isolamento por empresa continua no banco (RLS por `company_id`);
--   - a conversão nunca cria cadastro fictício: ou vincula um cliente já
--     existente, ou grava o cliente novo com os dados reais informados.
-- ===================================================================

-- ---------------------------------------------------------------
-- 1. Novos campos da prospecção (aditivos — nada é recriado)
-- ---------------------------------------------------------------
ALTER TABLE public.crm_prospects
  ADD COLUMN IF NOT EXISTS document text,
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS state text,
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS seller_type text,
  ADD COLUMN IF NOT EXISTS prospect_date timestamptz,
  ADD COLUMN IF NOT EXISTS loss_reason text,
  ADD COLUMN IF NOT EXISTS loss_notes text,
  ADD COLUMN IF NOT EXISTS lost_at timestamptz,
  ADD COLUMN IF NOT EXISTS lost_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS converted_at timestamptz,
  ADD COLUMN IF NOT EXISTS converted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

DO $$ BEGIN
  ALTER TABLE public.crm_prospects
    ADD CONSTRAINT crm_prospects_seller_type_check
    CHECK (seller_type IS NULL OR seller_type IN ('interno', 'externo'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS crm_prospects_company_seller_type_idx
  ON public.crm_prospects(company_id, seller_type);
CREATE INDEX IF NOT EXISTS crm_prospects_company_origin_idx
  ON public.crm_prospects(company_id, origin);
CREATE INDEX IF NOT EXISTS crm_prospects_company_converted_at_idx
  ON public.crm_prospects(company_id, converted_at);
CREATE INDEX IF NOT EXISTS crm_prospects_company_status_created_idx
  ON public.crm_prospects(company_id, status, created_at DESC);

-- ---------------------------------------------------------------
-- 2. Visão "visão do prospect" (listagem da aba PROSPECÇÕES)
--
--    Reúne a prospecção com o nome do vendedor, o cliente vinculado
--    (quando convertido), o último contato e o próximo contato/follow-up
--    — este último com a situação derivada do relógio ("vencido"), sem
--    gravar nada no banco (§3/§7).
-- ---------------------------------------------------------------
DROP VIEW IF EXISTS public.crm_prospect_overview;
CREATE VIEW public.crm_prospect_overview WITH (security_invoker = true) AS
SELECT
  p.id,
  p.company_id,
  p.company_name,
  p.contact_name,
  p.document,
  p.email,
  p.phone,
  p.whatsapp,
  p.city,
  p.state,
  p.address,
  p.owner_id,
  p.origin,
  p.opportunity,
  p.status,
  p.customer_id,
  p.first_contact_at,
  p.next_contact_at,
  p.notes,
  p.seller_type,
  p.prospect_date,
  p.loss_reason,
  p.loss_notes,
  p.lost_at,
  p.converted_at,
  p.created_by,
  p.created_at,
  p.updated_at,
  owner.name::text AS owner_name,
  COALESCE(p.seller_type, sp.seller_type)::text AS seller_type_resolved,
  cust.name::text AS customer_name,
  cust.phone::text AS customer_phone,
  cust.document::text AS customer_document,
  cust.city::text AS customer_city,
  last_contact.contact_at AS last_contact_at,
  last_contact.result::text AS last_contact_result,
  last_contact.channel::text AS last_contact_channel,
  next_contact.interaction_id AS next_contact_id,
  next_contact.scheduled_at AS next_contact_at_view,
  next_contact.objective::text AS next_contact_objective,
  CASE
    WHEN next_contact.scheduled_at IS NULL THEN NULL
    WHEN next_contact.scheduled_at <= now() THEN 'vencido'
    ELSE 'agendado'
  END::text AS follow_up_status,
  CASE
    WHEN next_contact.scheduled_at IS NULL THEN NULL
    WHEN next_contact.status IN ('concluido', 'cancelado') THEN next_contact.status::text
    WHEN next_contact.scheduled_at <= now() THEN 'vencido'
    ELSE next_contact.status::text
  END::text AS next_contact_status
FROM public.crm_prospects p
LEFT JOIN public.profiles owner ON owner.id = p.owner_id
LEFT JOIN public.crm_seller_profiles sp
  ON sp.user_id = p.owner_id AND sp.company_id = p.company_id
LEFT JOIN public.customers cust ON cust.id = p.customer_id
LEFT JOIN LATERAL (
  SELECT si.id, si.completed_at AS contact_at, si.result, si.channel
  FROM public.service_interactions si
  WHERE si.company_id = p.company_id
    AND si.status = 'concluido'
    AND (si.prospect_id = p.id
         OR (p.customer_id IS NOT NULL AND si.customer_id = p.customer_id))
  ORDER BY si.completed_at DESC NULLS LAST, si.created_at DESC
  LIMIT 1
) last_contact ON true
LEFT JOIN LATERAL (
  SELECT si.id AS interaction_id, si.scheduled_at, si.status, si.objective
  FROM public.service_interactions si
  WHERE si.company_id = p.company_id
    AND si.scheduled_at IS NOT NULL
    AND si.status NOT IN ('concluido', 'cancelado')
    AND (si.prospect_id = p.id
         OR (p.customer_id IS NOT NULL AND si.customer_id = p.customer_id))
  ORDER BY si.scheduled_at ASC
  LIMIT 1
) next_contact ON true;

GRANT SELECT ON public.crm_prospect_overview TO authenticated, anon;
GRANT ALL ON public.crm_prospect_overview TO service_role;

-- ---------------------------------------------------------------
-- 3. Visão "linha do tempo comercial" (aba HISTÓRICO e histórico do cliente)
--
--    Junta, em um único conjunto ordenado:
--      - os registros comerciais (atendimento, agendamento, follow-up);
--      - as alterações de cada registro (criado, reagendado, concluído,
--        cancelado, resultado registrado, retorno criado/cancelado);
--      - a evolução da prospecção (criado, atualizado, perdido, convertido).
-- ---------------------------------------------------------------
DROP VIEW IF EXISTS public.crm_commercial_timeline;
CREATE VIEW public.crm_commercial_timeline WITH (security_invoker = true) AS
WITH interacoes AS (
  SELECT
    si.id AS event_id,
    si.company_id,
    COALESCE(si.completed_at, si.scheduled_at, si.created_at) AS event_at,
    si.record_kind::text AS event_kind,
    si.id AS interaction_id,
    si.customer_id,
    COALESCE(si.customer_id, prospect.customer_id) AS resolved_customer_id,
    cust.name::text AS customer_name,
    si.prospect_id,
    COALESCE(prospect.company_name, si.prospect_name)::text AS prospect_name,
    si.channel::text AS channel,
    si.subject::text AS subject,
    si.description::text AS description,
    si.result::text AS result,
    si.result_notes::text AS result_notes,
    si.objective::text AS next_action,
    si.assigned_to AS seller_id,
    prof.name::text AS seller_name,
    si.seller_type::text AS seller_type,
    CASE
      WHEN si.status IN ('concluido', 'cancelado') THEN si.status::text
      WHEN si.scheduled_at IS NOT NULL AND si.scheduled_at <= now() THEN 'vencido'
      ELSE si.status::text
    END::text AS status_derived,
    si.created_at,
    si.created_by AS actor_id,
    NULL::text AS notes,
    si.follow_up_of::text AS origin
  FROM public.service_interactions si
  LEFT JOIN public.customers cust
    ON cust.id = si.customer_id AND cust.company_id = si.company_id
  LEFT JOIN public.crm_prospects prospect ON prospect.id = si.prospect_id
  LEFT JOIN public.profiles prof ON prof.id = si.assigned_to
),
hist_interacoes AS (
  SELECT
    h.id AS event_id,
    h.company_id,
    h.created_at AS event_at,
    h.action::text AS event_kind,
    h.interaction_id,
    si.customer_id,
    COALESCE(si.customer_id, prospect.customer_id) AS resolved_customer_id,
    cust.name::text AS customer_name,
    si.prospect_id,
    prospect.company_name::text AS prospect_name,
    si.channel::text AS channel,
    h.interaction_subject::text AS subject,
    NULL::text AS description,
    h.result::text AS result,
    h.notes::text AS result_notes,
    NULL::text AS next_action,
    h.interaction_assigned_to AS seller_id,
    prof.name::text AS seller_name,
    si.seller_type::text AS seller_type,
    h.to_status::text AS status_derived,
    h.created_at,
    h.actor_id,
    h.notes::text AS notes,
    NULL::text AS origin
  FROM public.service_interaction_history h
  LEFT JOIN public.service_interactions si ON si.id = h.interaction_id
  LEFT JOIN public.customers cust
    ON cust.id = si.customer_id AND cust.company_id = si.company_id
  LEFT JOIN public.crm_prospects prospect ON prospect.id = si.prospect_id
  LEFT JOIN public.profiles prof ON prof.id = h.interaction_assigned_to
),
hist_prospect AS (
  SELECT
    ph.id AS event_id,
    ph.company_id,
    ph.created_at AS event_at,
    ph.action::text AS event_kind,
    NULL::uuid AS interaction_id,
    p.customer_id,
    p.customer_id AS resolved_customer_id,
    cust.name::text AS customer_name,
    ph.prospect_id,
    p.company_name::text AS prospect_name,
    NULL::text AS channel,
    NULL::text AS subject,
    NULL::text AS description,
    ph.to_status::text AS result,
    NULL::text AS result_notes,
    NULL::text AS next_action,
    p.owner_id AS seller_id,
    prof.name::text AS seller_name,
    p.seller_type::text AS seller_type,
    ph.to_status::text AS status_derived,
    ph.created_at,
    ph.actor_id,
    ph.notes::text AS notes,
    p.origin::text AS origin
  FROM public.crm_prospect_history ph
  JOIN public.crm_prospects p ON p.id = ph.prospect_id
  LEFT JOIN public.customers cust ON cust.id = p.customer_id
  LEFT JOIN public.profiles prof ON prof.id = p.owner_id
)
SELECT * FROM interacoes
UNION ALL
SELECT * FROM hist_interacoes
UNION ALL
SELECT * FROM hist_prospect;

GRANT SELECT ON public.crm_commercial_timeline TO authenticated, anon;
GRANT ALL ON public.crm_commercial_timeline TO service_role;

-- ---------------------------------------------------------------
-- 4. Cadastro da prospecção (campos completos da ETAPA 5)
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_create_prospect(p_company uuid, p_payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_id uuid;
  v_owner uuid;
  v_customer uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_member_of(p_company) THEN
    RAISE EXCEPTION 'Sem acesso a esta empresa.' USING ERRCODE = '42501';
  END IF;

  v_owner := COALESCE(NULLIF(p_payload->>'owner_id', '')::uuid, v_uid);

  /* Vinculação a um cliente já cadastrado (evita duplicidade). */
  v_customer := NULLIF(btrim(COALESCE(p_payload->>'customer_id', '')), '')::uuid;
  IF v_customer IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.customers c WHERE c.id = v_customer AND c.company_id = p_company
  ) THEN
    RAISE EXCEPTION 'Cliente inválido.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.crm_prospects (
    company_id, company_name, contact_name, document, phone, whatsapp, email,
    city, state, address, owner_id, origin, seller_type, prospect_date,
    first_contact_at, opportunity, status, customer_id, next_contact_at, notes, created_by
  ) VALUES (
    p_company,
    COALESCE(NULLIF(p_payload->>'company_name', ''), 'Prospect sem identificação'),
    NULLIF(p_payload->>'contact_name', ''),
    NULLIF(p_payload->>'document', ''),
    NULLIF(p_payload->>'phone', ''),
    NULLIF(p_payload->>'whatsapp', ''),
    NULLIF(p_payload->>'email', ''),
    NULLIF(p_payload->>'city', ''),
    NULLIF(p_payload->>'state', ''),
    NULLIF(p_payload->>'address', ''),
    v_owner,
    NULLIF(p_payload->>'origin', ''),
    NULLIF(p_payload->>'seller_type', ''),
    COALESCE(NULLIF(p_payload->>'prospect_date', '')::timestamptz, now()),
    NULLIF(p_payload->>'first_contact_at', '')::timestamptz,
    NULLIF(p_payload->>'opportunity', ''),
    COALESCE(public.crm_enum_label(p_payload->>'status', 'crm_prospect_status', 'novo')::public.crm_prospect_status, 'novo'::public.crm_prospect_status),
    v_customer,
    NULLIF(p_payload->>'next_contact_at', '')::timestamptz,
    NULLIF(p_payload->>'notes', ''),
    v_uid
  ) RETURNING id INTO v_id;

  INSERT INTO public.crm_prospect_history (prospect_id, action, to_status, notes, actor_id)
  VALUES (v_id, 'criado', COALESCE(public.crm_enum_label(p_payload->>'status', 'crm_prospect_status', 'novo')::public.crm_prospect_status, 'novo')::text,
          NULLIF(p_payload->>'opportunity', ''), v_uid);

  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.crm_create_prospect(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_create_prospect(uuid, jsonb) TO authenticated, service_role;

-- ---------------------------------------------------------------
-- 5. Edição da prospecção (sem apagar histórico)
-- ---------------------------------------------------------------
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
    company_name = COALESCE(NULLIF(p_payload->>'company_name', ''), company_name),
    contact_name = CASE WHEN p_payload ? 'contact_name' THEN NULLIF(p_payload->>'contact_name', '') ELSE contact_name END,
    document = CASE WHEN p_payload ? 'document' THEN NULLIF(p_payload->>'document', '') ELSE document END,
    phone = CASE WHEN p_payload ? 'phone' THEN NULLIF(p_payload->>'phone', '') ELSE phone END,
    whatsapp = CASE WHEN p_payload ? 'whatsapp' THEN NULLIF(p_payload->>'whatsapp', '') ELSE whatsapp END,
    email = CASE WHEN p_payload ? 'email' THEN NULLIF(p_payload->>'email', '') ELSE email END,
    city = CASE WHEN p_payload ? 'city' THEN NULLIF(p_payload->>'city', '') ELSE city END,
    state = CASE WHEN p_payload ? 'state' THEN NULLIF(p_payload->>'state', '') ELSE state END,
    address = CASE WHEN p_payload ? 'address' THEN NULLIF(p_payload->>'address', '') ELSE address END,
    owner_id = COALESCE(NULLIF(p_payload->>'owner_id', '')::uuid, owner_id),
    origin = CASE WHEN p_payload ? 'origin' THEN NULLIF(p_payload->>'origin', '') ELSE origin END,
    seller_type = CASE WHEN p_payload ? 'seller_type' THEN NULLIF(p_payload->>'seller_type', '') ELSE seller_type END,
    prospect_date = CASE WHEN p_payload ? 'prospect_date'
      THEN COALESCE(NULLIF(p_payload->>'prospect_date', '')::timestamptz, prospect_date) ELSE prospect_date END,
    opportunity = CASE WHEN p_payload ? 'opportunity' THEN NULLIF(p_payload->>'opportunity', '') ELSE opportunity END,
    status = COALESCE(public.crm_enum_label(p_payload->>'status', 'crm_prospect_status', NULL)::public.crm_prospect_status, status),
    next_contact_at = CASE WHEN p_payload ? 'next_contact_at'
      THEN NULLIF(p_payload->>'next_contact_at', '')::timestamptz ELSE next_contact_at END,
    notes = CASE WHEN p_payload ? 'notes' THEN NULLIF(p_payload->>'notes', '') ELSE notes END,
    updated_at = now()
  WHERE id = p_prospect;

  INSERT INTO public.crm_prospect_history (prospect_id, action, from_status, to_status, notes, actor_id)
  VALUES (
    p_prospect, 'atualizado', v_row.status::text,
    COALESCE(public.crm_enum_label(p_payload->>'status', 'crm_prospect_status', NULL)::public.crm_prospect_status, v_row.status)::text,
    NULLIF(p_payload->>'notes', ''), v_uid
  );
END $$;
REVOKE ALL ON FUNCTION public.crm_update_prospect(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_update_prospect(uuid, jsonb) TO authenticated, service_role;

-- ---------------------------------------------------------------
-- 6. Mudança de etapa do funil (sem apagar o que já existia)
--
--    Grava etapa anterior, nova etapa, data, usuário responsável e
--    observação. A perda exige motivo; a conversão é feita pelo
--    fluxo próprio (cliente existente ou cadastro real).
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_set_prospect_stage(
  p_prospect uuid,
  p_stage text,
  p_reason text DEFAULT NULL,
  p_notes text DEFAULT NULL
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.crm_prospects%ROWTYPE;
  v_stage public.crm_prospect_status;
  v_action text := 'atualizado';
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_notes text := NULLIF(btrim(COALESCE(p_notes, '')), '');
BEGIN
  SELECT * INTO v_row FROM public.crm_prospects WHERE id = p_prospect FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Prospect não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (public.crm_can_manage_company(v_row.company_id) OR v_row.owner_id = v_uid OR v_row.created_by = v_uid) THEN
    RAISE EXCEPTION 'Sem permissão para alterar a etapa deste prospect.' USING ERRCODE = '42501';
  END IF;

  BEGIN
    v_stage := p_stage::public.crm_prospect_status;
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'Etapa inválida.' USING ERRCODE = '22023';
  END;

  IF v_stage IN ('perdido', 'sem_interesse') AND v_reason IS NULL THEN
    RAISE EXCEPTION 'Informe o motivo da perda.' USING ERRCODE = '22023';
  END IF;

  IF v_stage = 'convertido' THEN
    RAISE EXCEPTION 'Use a conversão para vincular o prospect a um cliente.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.crm_prospects SET
    status = v_stage,
    first_contact_at = CASE
      WHEN v_stage <> 'novo' AND v_row.status = 'novo' AND v_row.first_contact_at IS NULL THEN now()
      ELSE v_row.first_contact_at END,
    next_contact_at = CASE
      WHEN v_stage IN ('perdido', 'sem_interesse') THEN NULL ELSE v_row.next_contact_at END,
    loss_reason = CASE WHEN v_stage IN ('perdido', 'sem_interesse') THEN v_reason ELSE v_row.loss_reason END,
    loss_notes = CASE WHEN v_stage IN ('perdido', 'sem_interesse') THEN v_notes ELSE v_row.loss_notes END,
    lost_at = CASE WHEN v_stage IN ('perdido', 'sem_interesse') THEN now() ELSE v_row.lost_at END,
    lost_by = CASE WHEN v_stage IN ('perdido', 'sem_interesse') THEN v_uid ELSE v_row.lost_by END,
    updated_at = now()
  WHERE id = p_prospect;

  v_action := CASE WHEN v_stage IN ('perdido', 'sem_interesse') THEN 'perdido' ELSE 'atualizado' END;

  INSERT INTO public.crm_prospect_history (prospect_id, action, from_status, to_status, notes, actor_id)
  VALUES (
    p_prospect, v_action, v_row.status::text, v_stage::text,
    CASE WHEN v_action = 'perdido'
         THEN trim(COALESCE(v_reason, '') || CASE WHEN v_notes IS NOT NULL THEN ' — ' || v_notes ELSE '' END)
         ELSE v_notes END,
    v_uid
  );

  RETURN v_stage::text;
END $$;
REVOKE ALL ON FUNCTION public.crm_set_prospect_stage(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_set_prospect_stage(uuid, text, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------
-- 7. Conversão do prospect em cliente
--
--    - nunca inventa dados: usa o cliente já cadastrado (por id) ou
--      encontra o cadastro existente (documento → telefone → nome);
--    - se realmente for um cliente novo, grava apenas o que o
--      vendedor informou (nome obrigatório);
--    - preserva atendimentos, agendamentos e histórico; o prospect
--      continua consultável, apenas vinculado ao cliente.
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_convert_prospect(p_prospect uuid, p_payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.crm_prospects%ROWTYPE;
  v_customer uuid;
  v_customer_text text := NULLIF(btrim(COALESCE(p_payload->>'customer_id', '')), '');
  v_document text := NULLIF(btrim(COALESCE(p_payload->>'document', '')), '');
  v_phone text := NULLIF(btrim(COALESCE(p_payload->>'phone', '')), '');
  v_name text := NULLIF(btrim(COALESCE(p_payload->>'name', p_payload->>'company_name', '')), '');
  v_email text := NULLIF(btrim(COALESCE(p_payload->>'email', '')), '');
  v_city text := NULLIF(btrim(COALESCE(p_payload->>'city', '')), '');
  v_state text := NULLIF(btrim(COALESCE(p_payload->>'state', '')), '');
  v_address text := NULLIF(btrim(COALESCE(p_payload->>'address', '')), '');
  v_type text := COALESCE(NULLIF(btrim(COALESCE(p_payload->>'customer_type', '')), ''), 'PJ');
BEGIN
  SELECT * INTO v_row FROM public.crm_prospects WHERE id = p_prospect FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Prospect não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (public.crm_can_manage_company(v_row.company_id) OR v_row.owner_id = v_uid OR v_row.created_by = v_uid) THEN
    RAISE EXCEPTION 'Sem permissão para converter este prospect.' USING ERRCODE = '42501';
  END IF;

  IF v_customer_text IS NOT NULL THEN
    BEGIN
      v_customer := v_customer_text::uuid;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'Cliente inválido.' USING ERRCODE = '22023';
    END;
    SELECT id INTO v_customer FROM public.customers
     WHERE id = v_customer AND company_id = v_row.company_id;
    IF v_customer IS NULL THEN
      RAISE EXCEPTION 'Cliente inválido.' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF v_document IS NOT NULL THEN
      SELECT id INTO v_customer FROM public.customers
       WHERE company_id = v_row.company_id AND document = v_document LIMIT 1;
    END IF;
    IF v_customer IS NULL AND v_phone IS NOT NULL THEN
      SELECT id INTO v_customer FROM public.customers
       WHERE company_id = v_row.company_id AND phone = v_phone LIMIT 1;
    END IF;
    IF v_customer IS NULL AND v_name IS NOT NULL THEN
      SELECT id INTO v_customer FROM public.customers
       WHERE company_id = v_row.company_id AND lower(name) = lower(v_name) LIMIT 1;
    END IF;

    IF v_customer IS NULL THEN
      IF v_name IS NULL THEN
        RAISE EXCEPTION 'Informe o cliente existente ou os dados reais do novo cliente.' USING ERRCODE = '22023';
      END IF;
      INSERT INTO public.customers (
        company_id, customer_type, name, email, phone, document, address, city, state, notes, created_by
      ) VALUES (
        v_row.company_id, v_type, v_name, v_email, v_phone, v_document, v_address, v_city, v_state,
        'Convertido a partir da prospecção ' || v_row.company_name, v_uid
      ) RETURNING id INTO v_customer;
    END IF;
  END IF;

  UPDATE public.crm_prospects SET
    customer_id = v_customer,
    status = 'convertido',
    converted_at = now(),
    converted_by = v_uid,
    next_contact_at = NULL,
    updated_at = now()
  WHERE id = p_prospect;

  INSERT INTO public.crm_prospect_history (prospect_id, action, from_status, to_status, notes, actor_id)
  VALUES (
    p_prospect, 'convertido', v_row.status::text, 'convertido',
    'Vinculado ao cliente ' || (SELECT c.name FROM public.customers c WHERE c.id = v_customer), v_uid
  );

  RETURN v_customer;
END $$;
REVOKE ALL ON FUNCTION public.crm_convert_prospect(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_convert_prospect(uuid, jsonb) TO authenticated, service_role;

-- ---------------------------------------------------------------
-- 8. Vínculo direto com um cliente já cadastrado
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_link_prospect_customer(p_prospect uuid, p_customer uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.crm_prospects%ROWTYPE;
  v_name text;
BEGIN
  SELECT * INTO v_row FROM public.crm_prospects WHERE id = p_prospect FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Prospect não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (public.crm_can_manage_company(v_row.company_id) OR v_row.owner_id = v_uid OR v_row.created_by = v_uid) THEN
    RAISE EXCEPTION 'Sem permissão para vincular este prospect.' USING ERRCODE = '42501';
  END IF;

  SELECT name INTO v_name FROM public.customers
   WHERE id = p_customer AND company_id = v_row.company_id;
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'Cliente inválido.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.crm_prospects SET
    customer_id = p_customer,
    status = 'convertido',
    converted_at = now(),
    converted_by = v_uid,
    next_contact_at = NULL,
    updated_at = now()
  WHERE id = p_prospect;

  INSERT INTO public.crm_prospect_history (prospect_id, action, from_status, to_status, notes, actor_id)
  VALUES (p_prospect, 'convertido', v_row.status::text, 'convertido',
          'Vinculado ao cliente ' || v_name, v_uid);

  RETURN p_customer;
END $$;
REVOKE ALL ON FUNCTION public.crm_link_prospect_customer(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_link_prospect_customer(uuid, uuid) TO authenticated, service_role;
