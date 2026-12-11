DROP VIEW IF EXISTS public.crm_classifications;

CREATE VIEW public.crm_classifications WITH (security_invoker = true) AS
SELECT *
FROM (
  SELECT 'tipo_interacao'::text AS categoria,
         'interaction_type'::text AS codigo,
         v.val::text AS valor,
         CASE v.val::text
           WHEN 'venda' THEN 'Venda'
           WHEN 'financeiro' THEN 'Financeiro'
           WHEN 'suporte' THEN 'Suporte'
           WHEN 'prospeccao' THEN 'Prospecção'
           WHEN 'atendimento' THEN 'Atendimento a cliente'
           WHEN 'pos_venda' THEN 'Pós-venda'
           WHEN 'retorno' THEN 'Retorno programado'
           ELSE v.val::text
         END AS rotulo,
         v.ord::int AS ordem
    FROM unnest(enum_range(NULL::public.service_type)) WITH ORDINALITY AS v(val, ord)

  UNION ALL

  SELECT 'canal', 'channel', v.val::text,
         CASE v.val::text
           WHEN 'telefone' THEN 'Telefone'
           WHEN 'whatsapp' THEN 'WhatsApp'
           WHEN 'redes_sociais' THEN 'Redes sociais'
           WHEN 'presencial' THEN 'Presencial'
           WHEN 'presencial_interno' THEN 'Presencial na distribuidora'
           WHEN 'presencial_externo' THEN 'Presencial no cliente'
           ELSE v.val::text
         END,
         v.ord::int
    FROM unnest(enum_range(NULL::public.service_channel)) WITH ORDINALITY AS v(val, ord)

  UNION ALL

  SELECT 'local_presencial', 'visit_location', v.val::text, v.rotulo, v.ord::int
    FROM (VALUES
      ('empresa', 'Na distribuidora', 1),
      ('cliente', 'No estabelecimento do cliente', 2)
    ) AS v(val, rotulo, ord)

  UNION ALL

  SELECT 'tipo_vendedor', 'seller_type', v.val::text, v.rotulo, v.ord::int
    FROM (VALUES
      ('interno', 'Vendedor interno', 1),
      ('externo', 'Vendedor externo', 2)
    ) AS v(val, rotulo, ord)

  UNION ALL

  SELECT 'situacao', 'status', v.val::text,
         CASE v.val::text
           WHEN 'aberto' THEN 'Aberto'
           WHEN 'em_andamento' THEN 'Em andamento'
           WHEN 'aguardando_retorno' THEN 'Aguardando retorno'
           WHEN 'concluido' THEN 'Concluído'
           WHEN 'cancelado' THEN 'Cancelado'
           WHEN 'reagendado' THEN 'Reagendado'
           ELSE v.val::text
         END,
         v.ord::int
    FROM unnest(enum_range(NULL::public.service_status)) WITH ORDINALITY AS v(val, ord)

  UNION ALL

  SELECT 'situacao', 'status_derived', v.val::text, v.rotulo, v.ord::int
    FROM (VALUES
      ('vencido', 'Vencido (data prevista já passou)', 90)
    ) AS v(val, rotulo, ord)

  UNION ALL

  SELECT 'resultado', 'result', v.val::text,
         CASE v.val::text
           WHEN 'contato_realizado' THEN 'Contato realizado com sucesso'
           WHEN 'sem_resposta' THEN 'Cliente não respondeu'
           WHEN 'nao_conseguiu_contato' THEN 'Não conseguiu contato'
           WHEN 'interessado' THEN 'Cliente demonstrou interesse'
           WHEN 'solicitou_cotacao' THEN 'Cliente solicitou cotação'
           WHEN 'negociando' THEN 'Negociação em andamento'
           WHEN 'venda_concluida' THEN 'Venda concretizada'
           WHEN 'nao_interessado' THEN 'Cliente sem interesse'
           WHEN 'retornar_depois' THEN 'Retornar posteriormente'
           ELSE v.val::text
         END,
         v.ord::int
    FROM unnest(enum_range(NULL::public.service_result)) WITH ORDINALITY AS v(val, ord)

  UNION ALL

  SELECT 'conceito', 'record_kind', v.val::text, v.rotulo, v.ord::int
    FROM (VALUES
      ('atendimento', 'Atendimento (interação que aconteceu)', 1),
      ('agendamento', 'Agendamento (compromisso futuro)', 2),
      ('follow_up', 'Follow-up (retorno programado)', 3)
    ) AS v(val, rotulo, ord)
) d;

GRANT SELECT ON public.crm_classifications TO authenticated, anon;
GRANT ALL ON public.crm_classifications TO service_role;

ALTER TABLE public.service_interactions
  ADD COLUMN IF NOT EXISTS reschedule_reason text;

CREATE OR REPLACE FUNCTION public.service_interactions_business_rules()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_kind text;
  v_reason text;
BEGIN
  v_kind := COALESCE(
    NEW.record_kind,
    CASE
      WHEN NEW.follow_up_of IS NOT NULL THEN 'follow_up'
      WHEN NEW.status IN ('concluido', 'cancelado') OR NEW.completed_at IS NOT NULL THEN 'atendimento'
      WHEN NEW.scheduled_at IS NOT NULL AND NEW.scheduled_at > now() THEN 'agendamento'
      ELSE 'atendimento'
    END
  );
  NEW.record_kind := v_kind;

  IF NEW.company_id IS NULL THEN
    RAISE EXCEPTION 'Informe a empresa do registro.' USING ERRCODE = '22023';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.company_id IS DISTINCT FROM OLD.company_id THEN
    RAISE EXCEPTION 'O registro não pode ser transferido para outra empresa.'
      USING ERRCODE = '22023';
  END IF;

  IF TG_OP = 'INSERT' AND v_kind IN ('agendamento', 'follow_up') AND NEW.assigned_to IS NULL THEN
    RAISE EXCEPTION 'Informe o vendedor responsável pelo agendamento.'
      USING ERRCODE = '22023';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.assigned_to IS NOT NULL AND NEW.assigned_to IS NULL THEN
    RAISE EXCEPTION 'O vendedor responsável não pode ser removido do registro.'
      USING ERRCODE = '22023';
  END IF;

  IF TG_OP = 'INSERT' AND v_kind IN ('agendamento', 'follow_up') AND NEW.scheduled_at IS NULL THEN
    RAISE EXCEPTION 'Informe a data e a hora do agendamento.' USING ERRCODE = '22023';
  END IF;
  IF TG_OP = 'UPDATE'
     AND v_kind IN ('agendamento', 'follow_up')
     AND OLD.scheduled_at IS NOT NULL
     AND NEW.scheduled_at IS NULL THEN
    RAISE EXCEPTION 'Não é possível remover a data e a hora do agendamento; cancele o registro.'
      USING ERRCODE = '22023';
  END IF;

  IF TG_OP = 'INSERT'
     AND v_kind = 'atendimento'
     AND NEW.completed_at IS NULL
     AND NEW.last_contact_at IS NULL THEN
    RAISE EXCEPTION 'Informe a data e a hora do atendimento realizado.' USING ERRCODE = '22023';
  END IF;

  IF NEW.status = 'concluido' THEN
    NEW.completed_at := COALESCE(NEW.completed_at, now());
    NEW.last_contact_at := COALESCE(NEW.last_contact_at, NEW.completed_at);
  END IF;

  IF NEW.status = 'cancelado' AND NULLIF(btrim(COALESCE(NEW.cancel_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Informe a justificativa do cancelamento.' USING ERRCODE = '22023';
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.scheduled_at IS NOT NULL
     AND NEW.scheduled_at IS DISTINCT FROM OLD.scheduled_at THEN
    NEW.rescheduled_at := COALESCE(OLD.rescheduled_at, now());
    NEW.rescheduled_by := COALESCE(OLD.rescheduled_by, auth.uid());

    v_reason := COALESCE(
      NULLIF(btrim(COALESCE(NEW.reschedule_reason, '')), ''),
      'Data e hora do agendamento alteradas.'
    );

    INSERT INTO public.service_interaction_history (
      interaction_id, company_id, action, from_scheduled_at, to_scheduled_at,
      from_status, to_status, notes, actor_id
    ) VALUES (
      NEW.id, NEW.company_id, 'reagendado', OLD.scheduled_at, NEW.scheduled_at,
      OLD.status::text, NEW.status::text, v_reason, auth.uid()
    );
  END IF;

  IF TG_OP = 'INSERT' AND EXISTS (
    SELECT 1
      FROM public.service_interactions x
     WHERE x.company_id = NEW.company_id
       AND x.record_kind = v_kind
       AND x.status NOT IN ('concluido', 'cancelado')
       AND x.assigned_to IS NOT DISTINCT FROM NEW.assigned_to
       AND x.customer_id IS NOT DISTINCT FROM NEW.customer_id
       AND x.prospect_id IS NOT DISTINCT FROM NEW.prospect_id
       AND x.scheduled_at IS NOT DISTINCT FROM NEW.scheduled_at
       AND x.type = NEW.type
       AND lower(btrim(COALESCE(x.subject, ''))) = lower(btrim(COALESCE(NEW.subject, '')))
  ) THEN
    RAISE EXCEPTION 'Já existe um registro equivalente (mesmo cliente, vendedor, data e assunto).'
      USING ERRCODE = '23505';
  END IF;

  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.service_interactions_business_rules() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.service_interactions_business_rules() TO authenticated, service_role;

DROP TRIGGER IF EXISTS service_interactions_business_rules_trigger ON public.service_interactions;
CREATE TRIGGER service_interactions_business_rules_trigger
  BEFORE INSERT OR UPDATE ON public.service_interactions
  FOR EACH ROW EXECUTE FUNCTION public.service_interactions_business_rules();

ALTER TABLE public.service_interaction_history
  ADD COLUMN IF NOT EXISTS interaction_subject text,
  ADD COLUMN IF NOT EXISTS interaction_scheduled_at timestamptz,
  ADD COLUMN IF NOT EXISTS interaction_assigned_to uuid,
  ADD COLUMN IF NOT EXISTS interaction_created_by uuid;

ALTER TABLE public.service_interaction_history
  DROP CONSTRAINT service_interaction_history_interaction_id_fkey;

ALTER TABLE public.service_interaction_history ALTER COLUMN interaction_id DROP NOT NULL;

ALTER TABLE public.service_interaction_history
  ADD CONSTRAINT service_interaction_history_interaction_id_fkey
  FOREIGN KEY (interaction_id)
  REFERENCES public.service_interactions(id)
  ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS service_interaction_history_company_assigned_idx
  ON public.service_interaction_history(company_id, interaction_assigned_to, created_at DESC);

CREATE OR REPLACE FUNCTION public.service_interaction_history_fill()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_row public.service_interactions%ROWTYPE;
BEGIN
  IF NEW.interaction_id IS NOT NULL THEN
    SELECT * INTO v_row FROM public.service_interactions WHERE id = NEW.interaction_id;
    IF FOUND THEN
      NEW.company_id := v_row.company_id;
      NEW.interaction_subject := COALESCE(NEW.interaction_subject, v_row.subject);
      NEW.interaction_scheduled_at := COALESCE(NEW.interaction_scheduled_at, v_row.scheduled_at);
      NEW.interaction_assigned_to := COALESCE(NEW.interaction_assigned_to, v_row.assigned_to);
      NEW.interaction_created_by := COALESCE(NEW.interaction_created_by, v_row.created_by);
    END IF;
  END IF;
  IF NEW.actor_id IS NULL THEN
    NEW.actor_id := auth.uid();
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.service_interaction_history_fill() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.service_interaction_history_fill() TO authenticated, service_role;

DROP TRIGGER IF EXISTS service_interaction_history_fill_trigger ON public.service_interaction_history;
CREATE TRIGGER service_interaction_history_fill_trigger
  BEFORE INSERT ON public.service_interaction_history
  FOR EACH ROW EXECUTE FUNCTION public.service_interaction_history_fill();

DROP POLICY IF EXISTS "Members view company interaction history" ON public.service_interaction_history;
CREATE POLICY "Members view company interaction history"
  ON public.service_interaction_history FOR SELECT TO authenticated
  USING (
    public.is_member_of(company_id)
    AND (
      public.crm_can_manage_company(company_id)
      OR interaction_assigned_to = auth.uid()
      OR interaction_created_by = auth.uid()
      OR EXISTS (
        SELECT 1 FROM public.service_interactions si
        WHERE si.id = service_interaction_history.interaction_id
          AND (si.assigned_to = auth.uid() OR si.created_by = auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "Members insert company interaction history" ON public.service_interaction_history;
CREATE POLICY "Members insert company interaction history"
  ON public.service_interaction_history FOR INSERT TO authenticated
  WITH CHECK (
    public.is_member_of(company_id)
    AND (
      public.crm_can_manage_company(company_id)
      OR interaction_assigned_to = auth.uid()
      OR interaction_created_by = auth.uid()
      OR EXISTS (
        SELECT 1 FROM public.service_interactions si
        WHERE si.id = service_interaction_history.interaction_id
          AND (si.assigned_to = auth.uid() OR si.created_by = auth.uid())
      )
    )
  );

CREATE INDEX IF NOT EXISTS idx_service_interactions_company_kind_status_sched
  ON public.service_interactions(company_id, record_kind, status, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_service_interactions_company_assigned_kind_sched
  ON public.service_interactions(company_id, assigned_to, record_kind, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_service_interactions_company_customer_sched
  ON public.service_interactions(company_id, customer_id, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_service_interactions_company_prospect_sched
  ON public.service_interactions(company_id, prospect_id, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_service_interactions_company_type_sched
  ON public.service_interactions(company_id, type, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_service_interactions_company_channel_sched
  ON public.service_interactions(company_id, channel, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_service_interactions_company_completed
  ON public.service_interactions(company_id, record_kind, completed_at DESC);

CREATE INDEX IF NOT EXISTS idx_service_interactions_appointment_id
  ON public.service_interactions(appointment_id);

CREATE INDEX IF NOT EXISTS idx_service_interactions_next_appointment_id
  ON public.service_interactions(next_appointment_id);

DROP FUNCTION IF EXISTS public.crm_insert_interaction(
  uuid, uuid, uuid, text, text, public.service_type, public.service_channel,
  public.service_status, public.service_result, text, text, timestamptz, text,
  text, text, text, uuid, text, text, uuid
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
    objective, visit_address, follow_up_of, record_kind, result_notes, last_contact_at
  ) VALUES (
    p_company, p_customer, p_prospect_id, p_prospect_name, p_prospect_phone, p_type, p_channel, p_status, p_result,
    p_subject, p_description, p_assigned, v_uid, p_scheduled_at, p_seller_type, p_visit_location,
    p_objective, p_visit_address, p_follow_up_of, v_kind, p_result_notes,
    CASE WHEN v_kind = 'atendimento' THEN now() ELSE NULL END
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
    reschedule_reason = COALESCE(NULLIF(btrim(COALESCE(p_reason, '')), ''), 'Reagendamento'),
    updated_at = now()
  WHERE id = p_interaction;

  INSERT INTO public.crm_notifications (company_id, user_id, interaction_id, type, title, body)
  VALUES (
    v_row.company_id, v_row.assigned_to, p_interaction, 'reagendamento',
    'Atendimento reagendado',
    COALESCE(NULLIF(p_reason, ''), v_row.subject)
  );
END $$;
REVOKE ALL ON FUNCTION public.crm_reschedule_appointment(uuid, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_reschedule_appointment(uuid, timestamptz, text) TO authenticated, service_role;
