-- =========================================================
-- CRM Comercial — ESTRUTURA DE DADOS (§3)
--
-- Avaliação das estruturas pedidas e adaptação à arquitetura
-- existente (NENHUMA tabela duplicada é criada):
--
-- 1) "appointments"  -> `public.service_interactions`
--    (mesma agenda, discriminada por `record_kind`)
--
--    campo pedido           | coluna existente / nova
--    -----------------------+-----------------------------------------
--    id                     | id
--    company_id             | company_id
--    customer_id            | customer_id (nullable quando é prospect)
--    prospect_id            | prospect_id            (NOVA -> crm_prospects)
--    seller_id              | assigned_to
--    appointment_type       | type (service_type)
--    seller_type            | seller_type ('interno'|'externo')
--    channel                | channel (service_channel)
--    presencial_location    | visit_location ('empresa'|'cliente')
--    subject                | subject
--    description            | description
--    scheduled_at           | scheduled_at
--    status                 | status (+ status_derived na view)
--    result                 | result (service_result)
--    previous_appointment_id| previous_appointment_id (NOVA, auto-FK)
--    source_contact_id      | source_contact_id      (NOVA, auto-FK)
--    cancellation_reason    | cancel_reason
--    created_by             | created_by
--    created_at/updated_at  | created_at/updated_at
--
-- 2) "customer_interactions" -> `public.service_interactions`
--    com `record_kind = 'atendimento'` (view nova: crm_customer_interactions)
--
--    campo pedido           | coluna existente / nova
--    -----------------------+-----------------------------------------
--    id                     | id
--    company_id             | company_id
--    customer_id            | customer_id
--    prospect_id            | prospect_id            (NOVA)
--    seller_id              | assigned_to
--    appointment_id         | appointment_id         (NOVA, auto-FK)
--    seller_type            | seller_type
--    channel                | channel
--    interaction_type       | type (service_type)
--    subject                | subject
--    description            | description
--    result                 | result + result_notes
--    next_action            | objective
--    next_appointment_id    | next_appointment_id    (NOVA, auto-FK)
--    created_by             | created_by
--    created_at/updated_at  | created_at/updated_at
--
-- 3) "appointment_history" -> `public.service_interaction_history`
--    (a tabela JÁ POSSUÍ todos os campos pedidos)
--
--    campo pedido           | coluna existente
--    -----------------------+-----------------------------------------
--    id                     | id
--    company_id             | company_id
--    appointment_id         | interaction_id
--    previous_status        | from_status
--    new_status             | to_status
--    previous_scheduled_at  | from_scheduled_at
--    new_scheduled_at       | to_scheduled_at
--    change_reason          | notes
--    changed_by             | actor_id
--    created_at             | created_at
--
-- O vínculo canônico continua sendo `follow_up_of` (garantido por
-- trigger). As colunas explícitas são a leitura semântica do mesmo
-- vínculo e são mantidas em sincronia pelo trigger
-- `service_interactions_sync_links`:
--
--   atendimento  -> appointment_id        (compromisso executado)
--                -> source_contact_id     (atendimento que originou)
--                -> previous_appointment_id / next_appointment_id
--   agendamento  -> source_contact_id      (atendimento anterior vinculado)
--                -> previous_appointment_id (compromisso anterior)
--   follow_up    -> source_contact_id      (atendimento de origem)
--                -> previous_appointment_id (retorno anterior)
--
-- Regras preservadas: nada é apagado, nenhum registro legado é
-- alterado além do preenchimento do vínculo, o histórico nunca é
-- perdido (reagendamento/cancelamento continuam registrados) e
-- nada é concluído automaticamente.
-- =========================================================

-- ---------------------------------------------------------------
-- 1. Novas colunas de vínculo em service_interactions
-- ---------------------------------------------------------------
ALTER TABLE public.service_interactions
  ADD COLUMN IF NOT EXISTS prospect_id uuid REFERENCES public.crm_prospects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS appointment_id uuid REFERENCES public.service_interactions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_contact_id uuid REFERENCES public.service_interactions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS previous_appointment_id uuid REFERENCES public.service_interactions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS next_appointment_id uuid REFERENCES public.service_interactions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_service_interactions_company_prospect
  ON public.service_interactions(company_id, prospect_id);
CREATE INDEX IF NOT EXISTS idx_service_interactions_company_source_contact
  ON public.service_interactions(company_id, source_contact_id);
CREATE INDEX IF NOT EXISTS idx_service_interactions_company_appointment
  ON public.service_interactions(company_id, appointment_id);
CREATE INDEX IF NOT EXISTS idx_service_interactions_company_previous
  ON public.service_interactions(company_id, previous_appointment_id);
CREATE INDEX IF NOT EXISTS idx_service_interactions_company_next
  ON public.service_interactions(company_id, next_appointment_id);

-- Backfill do vínculo com a prospecção (só quando existe UM prospect
-- correspondente na mesma empresa — nada é inventado).
UPDATE public.service_interactions si
   SET prospect_id = m.prospect_id
  FROM (
    SELECT s.id AS interaction_id,
           MIN(p.id::text)::uuid AS prospect_id
      FROM public.service_interactions s
      JOIN public.crm_prospects p
        ON p.company_id = s.company_id
       AND (p.contact_name = s.prospect_name OR p.company_name = s.prospect_name)
       AND regexp_replace(COALESCE(p.phone, ''), '\D', '', 'g')
         = regexp_replace(COALESCE(s.prospect_phone, ''), '\D', '', 'g')
     WHERE s.prospect_id IS NULL
       AND NULLIF(s.prospect_name, '') IS NOT NULL
       AND NULLIF(s.prospect_phone, '') IS NOT NULL
       AND NULLIF(p.phone, '') IS NOT NULL
     GROUP BY s.id
    HAVING COUNT(DISTINCT p.id) = 1
  ) m
 WHERE si.id = m.interaction_id;

-- ---------------------------------------------------------------
-- 2. Sincronia dos vínculos (o vínculo canônico e os explícitos)
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.service_interactions_sync_links()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_origin record;
  v_link record;
BEGIN
  -- Conceito (mesma precedência da trigger de conceito, para o
  -- caso de este trigger rodar antes dela).
  IF NEW.record_kind IS NULL THEN
    NEW.record_kind := CASE
      WHEN NEW.follow_up_of IS NOT NULL THEN 'follow_up'
      WHEN NEW.status IN ('concluido', 'cancelado') OR NEW.completed_at IS NOT NULL THEN 'atendimento'
      WHEN NEW.scheduled_at IS NOT NULL AND NEW.scheduled_at > now() THEN 'agendamento'
      ELSE 'atendimento'
    END;
  END IF;

  -- 1) Colunas explícitas a partir do vínculo canônico.
  IF NEW.follow_up_of IS NOT NULL THEN
    SELECT id, company_id, record_kind INTO v_origin
      FROM public.service_interactions
     WHERE id = NEW.follow_up_of;

    IF FOUND THEN
      IF v_origin.record_kind = 'atendimento' THEN
        NEW.source_contact_id := COALESCE(NEW.source_contact_id, v_origin.id);
      ELSIF NEW.record_kind = 'atendimento' THEN
        NEW.appointment_id := COALESCE(NEW.appointment_id, v_origin.id);
      ELSE
        NEW.previous_appointment_id := COALESCE(NEW.previous_appointment_id, v_origin.id);
      END IF;
    END IF;
  END IF;

  -- 2) Vínculo canônico a partir das colunas explícitas.
  IF NEW.follow_up_of IS NULL THEN
    NEW.follow_up_of := CASE NEW.record_kind
      WHEN 'atendimento' THEN COALESCE(NEW.appointment_id, NEW.source_contact_id, NEW.previous_appointment_id)
      ELSE COALESCE(NEW.source_contact_id, NEW.previous_appointment_id, NEW.appointment_id)
    END;
  END IF;

  -- 3) Validação dos vínculos (mesma empresa, tipo compatível,
  --    nunca o próprio registro).
  FOR v_link IN
    SELECT * FROM (VALUES
      ('appointment_id', NEW.appointment_id, ARRAY['agendamento','follow_up']::text[]),
      ('source_contact_id', NEW.source_contact_id, ARRAY['atendimento']::text[]),
      ('previous_appointment_id', NEW.previous_appointment_id, ARRAY['agendamento','follow_up']::text[])
    ) AS t(col_name, ref_id, allowed_kinds)
  LOOP
    IF v_link.ref_id IS NULL THEN
      CONTINUE;
    END IF;

    IF v_link.ref_id = NEW.id THEN
      RAISE EXCEPTION 'Um registro não pode referenciar a si mesmo em %.', v_link.col_name
        USING ERRCODE = '22023';
    END IF;

    SELECT company_id, record_kind INTO v_origin
      FROM public.service_interactions
     WHERE id = v_link.ref_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Vínculo inválido em %: registro de origem não encontrado.', v_link.col_name
        USING ERRCODE = '22023';
    END IF;

    IF v_origin.company_id <> NEW.company_id THEN
      RAISE EXCEPTION 'O registro vinculado em % deve pertencer à mesma empresa.', v_link.col_name
        USING ERRCODE = '22023';
    END IF;

    IF NOT (v_origin.record_kind = ANY (v_link.allowed_kinds)) THEN
      RAISE EXCEPTION 'Vínculo inválido em %: a origem é do tipo %, esperado %.',
        v_link.col_name, v_origin.record_kind, array_to_string(v_link.allowed_kinds, ', ')
        USING ERRCODE = '22023';
    END IF;
  END LOOP;

  -- 4) A prospecção vinculada deve pertencer à mesma empresa.
  IF NEW.prospect_id IS NOT NULL THEN
    SELECT company_id INTO v_origin
      FROM public.crm_prospects
     WHERE id = NEW.prospect_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Prospect inválido.', USING ERRCODE = '22023';
    END IF;

    IF v_origin.company_id <> NEW.company_id THEN
      RAISE EXCEPTION 'A prospecção vinculada deve pertencer à mesma empresa.', USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.service_interactions_sync_links() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.service_interactions_sync_links() TO authenticated, service_role;

DROP TRIGGER IF EXISTS service_interactions_sync_links_trigger ON public.service_interactions;
CREATE TRIGGER service_interactions_sync_links_trigger
  BEFORE INSERT OR UPDATE ON public.service_interactions
  FOR EACH ROW EXECUTE FUNCTION public.service_interactions_sync_links();

-- ---------------------------------------------------------------
-- 3. "next_appointment_id": o retorno aponta de volta para o
--    registro que o originou (o atendimento ou o retorno anterior).
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.service_interactions_sync_next_appointment()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_origin uuid := COALESCE(NEW.previous_appointment_id, NEW.source_contact_id);
BEGIN
  IF NEW.record_kind = 'follow_up' AND v_origin IS NOT NULL AND NEW.next_appointment_id IS NULL THEN
    UPDATE public.service_interactions
       SET next_appointment_id = NEW.id,
           updated_at = now()
     WHERE id = v_origin
       AND next_appointment_id IS NULL
       AND record_kind IN ('atendimento', 'agendamento', 'follow_up');
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.service_interactions_sync_next_appointment() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.service_interactions_sync_next_appointment() TO authenticated, service_role;

DROP TRIGGER IF EXISTS service_interactions_sync_next_appointment_trigger ON public.service_interactions;
CREATE TRIGGER service_interactions_sync_next_appointment_trigger
  AFTER INSERT ON public.service_interactions
  FOR EACH ROW EXECUTE FUNCTION public.service_interactions_sync_next_appointment();

-- ---------------------------------------------------------------
-- 4. Triggers de conceito: aceitam o vínculo explícito como
--    origem válida (o follow-up continua exigindo uma origem).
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

  IF NEW.record_kind = 'follow_up'
     AND NEW.follow_up_of IS NULL
     AND NEW.source_contact_id IS NULL
     AND NEW.previous_appointment_id IS NULL THEN
    RAISE EXCEPTION 'Um follow-up precisa estar vinculado a um atendimento de origem.'
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.service_interactions_set_record_kind() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.service_interactions_set_record_kind() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.service_interactions_guard_record_kind()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.record_kind = 'follow_up'
     AND OLD.record_kind IS DISTINCT FROM 'follow_up'
     AND NEW.follow_up_of IS NULL
     AND NEW.source_contact_id IS NULL
     AND NEW.previous_appointment_id IS NULL THEN
    RAISE EXCEPTION 'Um follow-up precisa estar vinculado a um atendimento de origem.'
      USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.service_interactions_guard_record_kind() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.service_interactions_guard_record_kind() TO authenticated, service_role;

-- A trigger de conceito passa a rodar ANTES da sincronia dos
-- vínculos (ordem alfabética do nome no PostgreSQL).
DROP TRIGGER IF EXISTS service_interactions_set_record_kind_trigger ON public.service_interactions;
DROP TRIGGER IF EXISTS service_interactions_b_set_record_kind_trigger ON public.service_interactions;
CREATE TRIGGER service_interactions_b_set_record_kind_trigger
  BEFORE INSERT ON public.service_interactions
  FOR EACH ROW EXECUTE FUNCTION public.service_interactions_set_record_kind();

-- ---------------------------------------------------------------
-- 5. Views: agenda (compromissos + retornos + atendimentos) e
--    atendimentos realizados.
-- ---------------------------------------------------------------
DROP VIEW IF EXISTS public.crm_customer_interactions;
DROP VIEW IF EXISTS public.crm_appointments;

CREATE VIEW public.crm_appointments WITH (security_invoker = true) AS
SELECT
  si.id,
  si.company_id,
  si.customer_id,
  si.prospect_id,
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
  si.appointment_id,
  si.source_contact_id,
  si.previous_appointment_id,
  si.next_appointment_id,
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
  prospect.company_name AS prospect_company_name,
  prospect.contact_name AS prospect_contact_name,
  prospect.status AS prospect_status,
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
LEFT JOIN public.crm_prospects prospect
  ON prospect.id = si.prospect_id
LEFT JOIN public.profiles prof
  ON prof.id = si.assigned_to
LEFT JOIN public.service_interactions origin
  ON origin.id = si.follow_up_of
JOIN public.companies co
  ON co.id = si.company_id;

GRANT SELECT ON public.crm_appointments TO authenticated, anon;
GRANT ALL ON public.crm_appointments TO service_role;

-- "customer_interactions": os atendimentos efetivamente realizados.
CREATE VIEW public.crm_customer_interactions WITH (security_invoker = true) AS
SELECT
  si.id,
  si.company_id,
  si.customer_id,
  si.prospect_id,
  si.assigned_to AS seller_id,
  si.appointment_id,
  si.source_contact_id,
  si.previous_appointment_id,
  si.next_appointment_id,
  si.seller_type,
  si.channel,
  si.type AS interaction_type,
  si.subject,
  si.description,
  si.status,
  si.result,
  si.result_notes,
  si.objective AS next_action,
  si.record_kind,
  si.scheduled_at,
  si.completed_at,
  si.last_contact_at,
  si.created_by,
  si.created_at,
  si.updated_at,
  cust.name AS customer_name,
  cust.phone AS customer_phone,
  cust.document AS customer_document,
  cust.city AS customer_city,
  prospect.company_name AS prospect_company_name,
  prospect.contact_name AS prospect_contact_name,
  prospect.status AS prospect_status,
  prof.name AS seller_name,
  co.timezone AS company_timezone,
  (si.completed_at AT TIME ZONE co.timezone) AS completed_local,
  (now() AT TIME ZONE co.timezone)::date AS company_today
FROM public.service_interactions si
LEFT JOIN public.customers cust
  ON cust.id = si.customer_id AND cust.company_id = si.company_id
LEFT JOIN public.crm_prospects prospect
  ON prospect.id = si.prospect_id
LEFT JOIN public.profiles prof
  ON prof.id = si.assigned_to
JOIN public.companies co
  ON co.id = si.company_id
WHERE si.record_kind = 'atendimento';

GRANT SELECT ON public.crm_customer_interactions TO authenticated, anon;
GRANT ALL ON public.crm_customer_interactions TO service_role;

-- ---------------------------------------------------------------
-- 6. Tempo real (a tabela da agenda já é publicada).
-- ---------------------------------------------------------------
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'service_interactions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.service_interactions;
  END IF;
END $$;

-- ---------------------------------------------------------------
-- 6.1 Conversão tolerante de texto para os enums do CRM.
--
-- O painel trata rótulos que NÃO são estados do banco (ex.: "pendente",
-- que é apenas um FILTRO do front-end e não existe no enum
-- `service_status`). Um valor desconhecido NÃO pode derrubar a gravação
-- com "invalid input value for enum": ele cai no padrão informado. A
-- validação continua 100% no banco (o rótulo gravado sempre pertence ao
-- enum) e nenhum registro é apagado.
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
-- 7. Escritas: prospecção vinculada (prospect_id) e vínculos
--    explícitos mantidos pela trigger de sincronia.
-- ---------------------------------------------------------------

-- 7.1 Inserção — aceita a prospecção vinculada.
DROP FUNCTION IF EXISTS public.crm_insert_interaction(
  uuid, uuid, uuid, text, text, public.service_type, public.service_channel,
  public.service_status, public.service_result, text, text, timestamptz, text,
  text, text, text, uuid, text, text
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
  p_result_notes text DEFAULT NULL,
  p_prospect_id uuid DEFAULT NULL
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

  IF p_prospect_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.crm_prospects p
    WHERE p.id = p_prospect_id AND p.company_id = p_company
  ) THEN
    RAISE EXCEPTION 'Prospect inválido.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.service_interactions (
    company_id, customer_id, prospect_id, prospect_name, prospect_phone, type, channel, status, result,
    subject, description, assigned_to, created_by, scheduled_at, seller_type, visit_location,
    objective, visit_address, follow_up_of, record_kind, result_notes
  ) VALUES (
    p_company, p_customer, p_prospect_id, p_prospect_name, p_prospect_phone, p_type, p_channel, p_status, p_result,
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
  text, text, text, uuid, text, text, uuid
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_insert_interaction(
  uuid, uuid, uuid, text, text, public.service_type, public.service_channel,
  public.service_status, public.service_result, text, text, timestamptz, text,
  text, text, text, uuid, text, text, uuid
) TO authenticated, service_role;

-- 7.2 Criação de ATENDIMENTO ou AGENDAMENTO — agora também aceita
--     a prospecção vinculada (prospect_id).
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

-- 7.3 Registro de contato — o follow-up herda a prospecção vinculada.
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
