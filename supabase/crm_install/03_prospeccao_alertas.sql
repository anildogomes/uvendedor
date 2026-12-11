-- =========================================================
-- Parte 3 — prospecção, alertas, painel gerencial e correção final
-- Gerado por scripts/build-crm-install.mjs — não edite à mão.
-- Fonte: supabase/migrations/
--
-- Cole este arquivo inteiro no SQL Editor do Supabase e clique em "Run"
-- (uma execução por parte, na ordem 01 → 02 → 03).
-- =========================================================
-- ---------- 20261206128000_crm_commercial_rules_security_performance.sql ----------
-- =========================================================
-- CRM Comercial — CLASSIFICAÇÕES (§4), REGRAS DE NEGÓCIO (§5),
-- SEGURANÇA MULTIEMPRESA (§6) e DESEMPENHO (§7)
--
-- Nenhuma tabela é duplicada e nenhum registro é apagado:
--   - as classificações continuam morando nos ENUMS já existentes
--     (service_type, service_channel, service_status, service_result)
--     e nos domínios de texto (seller_type, visit_location);
--   - as regras passam a ser garantidas NO BANCO (triggers), não
--     apenas pela interface;
--   - o isolamento por empresa continua vindo do RLS (nada aqui
--     depende de conferência no navegador).
-- =========================================================

-- ---------------------------------------------------------------
-- 1. §4 — CLASSIFICAÇÕES
--
-- Pedido (EN)                     | Adotado no projeto (PT)
-- ---------------------------------+----------------------------------
-- INTERNAL / EXTERNAL             | seller_type: 'interno' | 'externo'
-- WHATSAPP / PHONE / SOCIAL_MEDIA | channel: 'whatsapp' | 'telefone' |
--   / IN_PERSON                   |   'redes_sociais' | 'presencial'
-- COMPANY / CUSTOMER_LOCATION     | visit_location: 'empresa' | 'cliente'
-- CUSTOMER_SERVICE / PROSPECTING  | type: 'atendimento' | 'prospeccao' |
--   / FOLLOW_UP / AFTER_SALES     |   'retorno' | 'pos_venda'
-- SCHEDULED / COMPLETED /         | status: 'aberto' | 'concluido' |
--   OVERDUE / RESCHEDULED /        |   'vencido' (derivado) |
--   CANCELLED                     |   'reagendado' (derivado) | 'cancelado'
-- CONTACT_SUCCESSFUL / NO_RESPONSE| result: 'contato_realizado' |
--   / CONTACT_FAILED / INTERESTED |   'sem_resposta' | 'nao_conseguiu_contato' |
--   / QUOTATION_REQUESTED /       |   'interessado' | 'solicitou_cotacao' |
--   NEGOTIATION / SALE_COMPLETED /|   'negociando' | 'venda_concluida' |
--   NO_INTEREST / RETURN_LATER    |   'nao_interessado' | 'retornar_depois'
--
-- A nomenclatura do projeto (português) foi preservada; a view
-- `crm_classifications` publica o dicionário completo (rótulo +
-- código) para a interface não ter listas duplicadas no front.
-- ---------------------------------------------------------------

-- 1.1 Os novos valores de enum (`pos_venda`, `retorno` e `reagendado`)
--     foram adicionados na migration 20261206127000 — em transação
--     própria, para que a view abaixo já enxergue os valores novos.

-- 1.2 Dicionário de classificações (fonte única para a interface).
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

  -- Situações derivadas (nunca são gravadas no registro).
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

-- ---------------------------------------------------------------
-- 2. §5 — REGRAS DE NEGÓCIO (garantidas no banco)
--
--  R1  Todo registro pertence a uma empresa (e não muda de empresa).
--  R2  Agendamento e follow-up têm sempre um vendedor responsável.
--  R3  Agendamento e follow-up têm sempre data e hora.
--  R4  Atendimento realizado tem sempre data e hora do registro.
--  R5  Atendimento concluído nunca fica pendente (data de conclusão
--      é preenchida e a situação efetiva é derivada).
--  R6  Cancelamento exige justificativa e preserva o registro.
--  R7  Reagendamento preserva o histórico (data antiga + autor).
--  R8  Não permite duplicar o mesmo registro.
--  R9  Interações realizadas e compromissos futuros permanecem
--      separados pelo conceito (`record_kind`).
-- ---------------------------------------------------------------
-- A justificativa do reagendamento viaja no próprio registro (o banco
-- não depende de configuração de sessão).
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

  -- R1 — empresa obrigatória e imutável.
  IF NEW.company_id IS NULL THEN
    RAISE EXCEPTION 'Informe a empresa do registro.' USING ERRCODE = '22023';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.company_id IS DISTINCT FROM OLD.company_id THEN
    RAISE EXCEPTION 'O registro não pode ser transferido para outra empresa.'
      USING ERRCODE = '22023';
  END IF;

  -- R2 — vendedor responsável (na criação; na edição não pode ser removido).
  IF TG_OP = 'INSERT' AND v_kind IN ('agendamento', 'follow_up') AND NEW.assigned_to IS NULL THEN
    RAISE EXCEPTION 'Informe o vendedor responsável pelo agendamento.'
      USING ERRCODE = '22023';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.assigned_to IS NOT NULL AND NEW.assigned_to IS NULL THEN
    RAISE EXCEPTION 'O vendedor responsável não pode ser removido do registro.'
      USING ERRCODE = '22023';
  END IF;

  -- R3 — data e hora do agendamento.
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

  -- R4 — data e hora do atendimento realizado.
  IF TG_OP = 'INSERT'
     AND v_kind = 'atendimento'
     AND NEW.completed_at IS NULL
     AND NEW.last_contact_at IS NULL THEN
    RAISE EXCEPTION 'Informe a data e a hora do atendimento realizado.'
      USING ERRCODE = '22023';
  END IF;

  -- R5 — concluído nunca é pendente: a data de conclusão é garantida.
  IF NEW.status = 'concluido' THEN
    NEW.completed_at := COALESCE(NEW.completed_at, now());
    NEW.last_contact_at := COALESCE(NEW.last_contact_at, NEW.completed_at);
  END IF;

  -- R6 — cancelamento exige justificativa (o registro é preservado).
  IF NEW.status = 'cancelado' AND NULLIF(btrim(COALESCE(NEW.cancel_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Informe a justificativa do cancelamento.' USING ERRCODE = '22023';
  END IF;

  -- R7 — reagendamento preserva o histórico (data antiga, nova data e autor).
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

  -- R8 — não duplicar o mesmo registro.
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

-- ---------------------------------------------------------------
-- 3. §6 — SEGURANÇA MULTIEMPRESA
--
-- O isolamento continua no banco (RLS). Aqui:
--   - o histórico deixa de desaparecer junto com o registro
--     (a trilha é preservada com um retrato do atendimento);
--   - as políticas do histórico passam a considerar esse retrato,
--     mantendo a leitura restrita à empresa e ao responsável.
-- ---------------------------------------------------------------

-- 3.1 Histórico durável: a trilha sobrevive à exclusão do registro.
ALTER TABLE public.service_interaction_history
  ADD COLUMN IF NOT EXISTS interaction_subject text,
  ADD COLUMN IF NOT EXISTS interaction_scheduled_at timestamptz,
  ADD COLUMN IF NOT EXISTS interaction_assigned_to uuid,
  ADD COLUMN IF NOT EXISTS interaction_created_by uuid;

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.service_interaction_history'::regclass
      AND conname = 'service_interaction_history_interaction_id_fkey'
  ) THEN
    ALTER TABLE public.service_interaction_history
      DROP CONSTRAINT service_interaction_history_interaction_id_fkey;
  END IF;
END $$;

ALTER TABLE public.service_interaction_history ALTER COLUMN interaction_id DROP NOT NULL;

ALTER TABLE public.service_interaction_history
  ADD CONSTRAINT service_interaction_history_interaction_id_fkey
  FOREIGN KEY (interaction_id)
  REFERENCES public.service_interactions(id)
  ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS service_interaction_history_company_assigned_idx
  ON public.service_interaction_history(company_id, interaction_assigned_to, created_at DESC);

-- 3.2 Retrato do atendimento no histórico (preenchido pelo banco).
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

-- 3.3 Políticas do histórico (mesma empresa, mesmo responsável).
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

-- ---------------------------------------------------------------
-- 4. §7 — DESEMPENHO (índices para os filtros da agenda)
--
-- company_id, seller_id, customer_id, prospect_id, scheduled_at,
-- status e appointment_id ficam cobertos por índices compostos,
-- para que a listagem nunca carregue a tabela inteira.
-- ---------------------------------------------------------------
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

-- ---------------------------------------------------------------
-- 5. Escritas alinhadas às regras (R3/R4/R7)
-- ---------------------------------------------------------------

-- 5.1 Inserção: o atendimento realizado passa a registrar a data e
--     a hora do contato (R4).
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

-- 5.2 Reagendamento: o histórico passa a ser gravado pela regra (R7),
--     evitando duas trilhas para a mesma alteração. A justificativa
--     viaja na sessão e entra na nota do histórico.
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

-- ---------- 20261206130000_crm_commercial_prospects_stage5.sql ----------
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

-- ---------- 20261206140000_crm_commercial_stage6_alerts_management.sql ----------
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
--     A função `crm_log_permission_change()` e o gatilho
--     `trg_crm_member_permissions_audit` têm fonte única em
--     `20261206140001_crm_audit_permission_changes.sql` (aplicada logo
--     depois desta migration) — não são redefinidos aqui para evitar
--     duplicar o mecanismo de auditoria.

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

-- ---------- 20261206140001_crm_audit_permission_changes.sql ----------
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
  v_entity_id uuid;
BEGIN
  v_company := NULL;
  v_permission := NULL;
  v_allowed := NULL;
  v_membership := NULL;
  v_entity_id := NULL;

  IF TG_OP = 'DELETE' THEN
    v_membership := OLD.membership_id;
    v_permission := OLD.permission_key;
    v_allowed := OLD.allowed;
    v_entity_id := OLD.id;
  ELSE
    v_membership := NEW.membership_id;
    v_permission := NEW.permission_key;
    v_allowed := NEW.allowed;
    v_entity_id := NEW.id;
  END IF;

  SELECT m.company_id, m.user_id INTO v_company, v_user_id
    FROM public.memberships m WHERE m.id = v_membership;

  IF v_company IS NULL THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  SELECT p.name::text INTO v_user_name FROM public.profiles p WHERE p.id = auth.uid();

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
    v_entity_id,
    v_permission,
    jsonb_build_object(
      'membership_id', v_membership,
      'permission_key', v_permission,
      'allowed', v_allowed,
      'allowed_anterior', CASE WHEN TG_OP = 'UPDATE' THEN OLD.allowed ELSE NULL END
    )
  );

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.crm_log_permission_change() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_log_permission_change() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_crm_member_permissions_audit ON public.member_permissions;
CREATE TRIGGER trg_crm_member_permissions_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.member_permissions
  FOR EACH ROW EXECUTE FUNCTION public.crm_log_permission_change();

-- ---------- 20261206150000_crm_enum_tolerance.sql ----------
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

-- ---------- 20261206160000_crm_companies_select_grants.sql ----------
-- ETAPA 6 (correção) — Permissões de leitura em `public.companies`.
--
-- Diagnóstico: a tabela `public.companies` NÃO tem privilégio de SELECT no nível
-- da tabela para `anon`/`authenticated` (apenas INSERT/UPDATE/DELETE/TRUNCATE).
-- A leitura é concedida por COLUNA (`pg_attribute.attacl`). As colunas
-- `timezone`, `tax_id` e `legal_name` nunca receberam o GRANT de coluna e,
-- por isso, qualquer consulta que as leia (inclusive `select("*")`) falhava com
-- "permission denied for table companies".
--
-- A correção é apenas de PRIVILÉGIO DE COLUNA: nenhuma linha passa a ser
-- visível sem a política RLS "Public read active companies"
-- (`access_blocked = false OR is_member_of(id) OR has_role(auth.uid(),'admin')`),
-- que continua sendo o filtro real do acesso.
--
-- `timezone` (fuso da empresa) é lida tanto pelo CRM quanto pela vitrine
-- pública — liberada para `anon` e `authenticated`.
-- `tax_id` e `legal_name` (CNPJ/CPF e razão social) são dados fiscais da
-- empresa — liberados apenas para `authenticated` (área logada).

GRANT SELECT (timezone) ON public.companies TO anon;
GRANT SELECT (timezone, tax_id, legal_name) ON public.companies TO authenticated;
