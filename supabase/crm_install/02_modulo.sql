-- =========================================================
-- Parte 2 — módulo do CRM (tabelas, RLS, funções e views)
-- Gerado por scripts/build-crm-install.mjs — não edite à mão.
-- Fonte: supabase/migrations/
--
-- Cole este arquivo inteiro no SQL Editor do Supabase e clique em "Run"
-- (uma execução por parte, na ordem 01 → 02 → 03).
-- =========================================================
-- ---------- 20261206121000_crm_commercial_module.sql ----------
-- =========================================================
-- CRM Comercial (Agendamentos) — estrutura de dados e regras
--
-- Reaproveita a tabela existente `service_interactions` como a
-- agenda de atendimentos (não duplica cadastro nem apaga
-- registros) e cria as tabelas de apoio que ainda não existem:
--   - crm_seller_profiles      : classificação do vendedor (interno/externo)
--   - service_interaction_history : trilha de alterações (reagendamentos, conclusões)
--   - crm_prospects            : prospecção comercial
--   - crm_prospect_history     : evolução da prospecção
--
-- Regras implementadas:
--   - company_id em todas as linhas + RLS por empresa (isolamento no banco)
--   - VENDEDOR (OWNER/gerente) vê todos da empresa; VENDEDOR comum vê os próprios
--   - Situação efetiva "vencido" é DERIVADA (scheduled_at < agora) — nunca depende
--     de rotina manual e nunca converte sozinho um registro em "concluído".
--   - Timezone por empresa (padrão America/Fortaleza).
-- =========================================================

-- ---------------------------------------------------------------
-- 1. Timezone da empresa
-- ---------------------------------------------------------------
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'America/Fortaleza';

-- ---------------------------------------------------------------
-- 2. Classificação do vendedor (interno / externo) por empresa
--    Referencia o cadastro existente de usuários (memberships).
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.crm_seller_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  seller_type text NOT NULL DEFAULT 'interno' CHECK (seller_type IN ('interno', 'externo')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, user_id)
);

CREATE INDEX IF NOT EXISTS crm_seller_profiles_company_idx
  ON public.crm_seller_profiles(company_id);
CREATE INDEX IF NOT EXISTS crm_seller_profiles_user_idx
  ON public.crm_seller_profiles(user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_seller_profiles TO authenticated;
GRANT ALL ON public.crm_seller_profiles TO service_role;

ALTER TABLE public.crm_seller_profiles ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS update_crm_seller_profiles_updated_at ON public.crm_seller_profiles;
CREATE TRIGGER update_crm_seller_profiles_updated_at
  BEFORE UPDATE ON public.crm_seller_profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ---------------------------------------------------------------
-- 3. Novas colunas em service_interactions (a agenda)
-- ---------------------------------------------------------------
ALTER TABLE public.service_interactions
  ADD COLUMN IF NOT EXISTS seller_type text CHECK (seller_type IN ('interno', 'externo')),
  ADD COLUMN IF NOT EXISTS visit_location text CHECK (visit_location IN ('empresa', 'cliente')),
  ADD COLUMN IF NOT EXISTS follow_up_of uuid REFERENCES public.service_interactions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS objective text,
  ADD COLUMN IF NOT EXISTS result_notes text,
  ADD COLUMN IF NOT EXISTS cancel_reason text,
  ADD COLUMN IF NOT EXISTS rescheduled_at timestamptz,
  ADD COLUMN IF NOT EXISTS rescheduled_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- Backfill dos registros legados (presencial interno/externo) para o novo
-- modelo: canal "presencial" + local da visita + perfil do vendedor.
UPDATE public.service_interactions
   SET channel = 'presencial',
       visit_location = CASE WHEN channel = 'presencial_interno' THEN 'empresa' ELSE 'cliente' END,
       seller_type = CASE WHEN channel = 'presencial_interno' THEN 'interno' ELSE 'externo' END
 WHERE channel IN ('presencial_interno', 'presencial_externo')
   AND visit_location IS NULL;

CREATE INDEX IF NOT EXISTS idx_service_interactions_company_seller_sched
  ON public.service_interactions(company_id, assigned_to, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_service_interactions_company_type
  ON public.service_interactions(company_id, type);
CREATE INDEX IF NOT EXISTS idx_service_interactions_company_seller_type
  ON public.service_interactions(company_id, seller_type);
CREATE INDEX IF NOT EXISTS idx_service_interactions_follow_up_of
  ON public.service_interactions(follow_up_of);

-- ---------------------------------------------------------------
-- 4. Histórico de alterações do atendimento
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.service_interaction_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  interaction_id uuid NOT NULL REFERENCES public.service_interactions(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN (
    'criado', 'atualizado', 'reagendado', 'concluido', 'cancelado',
    'resultado_registrado', 'follow_up_criado', 'follow_up_cancelado'
  )),
  from_scheduled_at timestamptz,
  to_scheduled_at timestamptz,
  from_status text,
  to_status text,
  result text,
  notes text,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS service_interaction_history_interaction_idx
  ON public.service_interaction_history(interaction_id, created_at DESC);
CREATE INDEX IF NOT EXISTS service_interaction_history_company_idx
  ON public.service_interaction_history(company_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.service_interaction_history TO authenticated;
GRANT ALL ON public.service_interaction_history TO service_role;

ALTER TABLE public.service_interaction_history ENABLE ROW LEVEL SECURITY;

-- company_id e actor_id são derivados do atendimento/usuário: o cliente
-- não pode escrever em outra empresa.
CREATE OR REPLACE FUNCTION public.service_interaction_history_fill()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  SELECT si.company_id INTO NEW.company_id
    FROM public.service_interactions si WHERE si.id = NEW.interaction_id;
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

-- ---------------------------------------------------------------
-- 5. Prospecção comercial
-- ---------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.crm_prospect_status AS ENUM (
    'novo', 'primeiro_contato', 'em_negociacao', 'aguardando_retorno',
    'convertido', 'sem_interesse', 'perdido'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.crm_prospects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  company_name text NOT NULL,
  contact_name text,
  phone text,
  whatsapp text,
  city text,
  owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  origin text,
  first_contact_at timestamptz,
  opportunity text,
  status public.crm_prospect_status NOT NULL DEFAULT 'novo',
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  next_contact_at timestamptz,
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS crm_prospects_company_idx
  ON public.crm_prospects(company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS crm_prospects_company_status_idx
  ON public.crm_prospects(company_id, status);
CREATE INDEX IF NOT EXISTS crm_prospects_company_owner_idx
  ON public.crm_prospects(company_id, owner_id);
CREATE INDEX IF NOT EXISTS crm_prospects_company_next_contact_idx
  ON public.crm_prospects(company_id, next_contact_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_prospects TO authenticated;
GRANT ALL ON public.crm_prospects TO service_role;

ALTER TABLE public.crm_prospects ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS update_crm_prospects_updated_at ON public.crm_prospects;
CREATE TRIGGER update_crm_prospects_updated_at
  BEFORE UPDATE ON public.crm_prospects
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.crm_prospect_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  prospect_id uuid NOT NULL REFERENCES public.crm_prospects(id) ON DELETE CASCADE,
  action text NOT NULL DEFAULT 'atualizado',
  from_status text,
  to_status text,
  notes text,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS crm_prospect_history_prospect_idx
  ON public.crm_prospect_history(prospect_id, created_at DESC);
CREATE INDEX IF NOT EXISTS crm_prospect_history_company_idx
  ON public.crm_prospect_history(company_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_prospect_history TO authenticated;
GRANT ALL ON public.crm_prospect_history TO service_role;

ALTER TABLE public.crm_prospect_history ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.crm_prospect_history_fill()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  SELECT p.company_id INTO NEW.company_id
    FROM public.crm_prospects p WHERE p.id = NEW.prospect_id;
  IF NEW.actor_id IS NULL THEN
    NEW.actor_id := auth.uid();
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.crm_prospect_history_fill() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_prospect_history_fill() TO authenticated, service_role;

DROP TRIGGER IF EXISTS crm_prospect_history_fill_trigger ON public.crm_prospect_history;
CREATE TRIGGER crm_prospect_history_fill_trigger
  BEFORE INSERT ON public.crm_prospect_history
  FOR EACH ROW EXECUTE FUNCTION public.crm_prospect_history_fill();

-- ---------------------------------------------------------------
-- 6. Regras de acesso (RLS)
-- ---------------------------------------------------------------

-- Gestor da empresa (OWNER ou gerente) — enxerga e administra tudo da empresa.
CREATE OR REPLACE FUNCTION public.crm_can_manage_company(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.memberships m
    WHERE m.user_id = auth.uid() AND m.company_id = _company AND m.status = 'ACTIVE'
      AND (m.role = 'OWNER' OR m.is_manager)
  )
$$;
REVOKE ALL ON FUNCTION public.crm_can_manage_company(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_can_manage_company(uuid) TO authenticated, service_role;

-- Leitura: gestor vê tudo da empresa; vendedor vê apenas os próprios registros.
DROP POLICY IF EXISTS "Members can view company interactions" ON public.service_interactions;
CREATE POLICY "Members view company interactions"
  ON public.service_interactions FOR SELECT TO authenticated
  USING (
    public.is_member_of(company_id)
    AND (
      public.crm_can_manage_company(company_id)
      OR assigned_to = auth.uid()
      OR created_by = auth.uid()
    )
  );

-- Inserção: vendedor só cria registros em nome próprio; gestor pode atribuir a qualquer um.
DROP POLICY IF EXISTS "Members can insert company interactions" ON public.service_interactions;
CREATE POLICY "Members insert company interactions"
  ON public.service_interactions FOR INSERT TO authenticated
  WITH CHECK (
    public.is_member_of(company_id)
    AND (
      public.crm_can_manage_company(company_id)
      OR assigned_to = auth.uid()
      OR assigned_to IS NULL
    )
  );

-- Atualização: vendedor altera apenas os próprios registros.
DROP POLICY IF EXISTS "Members can update company interactions" ON public.service_interactions;
CREATE POLICY "Members update company interactions"
  ON public.service_interactions FOR UPDATE TO authenticated
  USING (
    public.is_member_of(company_id)
    AND (
      public.crm_can_manage_company(company_id)
      OR assigned_to = auth.uid()
      OR created_by = auth.uid()
    )
  )
  WITH CHECK (
    public.is_member_of(company_id)
    AND (
      public.crm_can_manage_company(company_id)
      OR assigned_to = auth.uid()
      OR created_by = auth.uid()
    )
  );

-- Classificação do vendedor: leitura por membros; escrita pelo gestor ou pelo próprio usuário.
DROP POLICY IF EXISTS "Members view company seller profiles" ON public.crm_seller_profiles;
CREATE POLICY "Members view company seller profiles"
  ON public.crm_seller_profiles FOR SELECT TO authenticated
  USING (public.is_member_of(company_id));

DROP POLICY IF EXISTS "Members insert company seller profiles" ON public.crm_seller_profiles;
CREATE POLICY "Members insert company seller profiles"
  ON public.crm_seller_profiles FOR INSERT TO authenticated
  WITH CHECK (
    public.is_member_of(company_id)
    AND (public.crm_can_manage_company(company_id) OR user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Members update company seller profiles" ON public.crm_seller_profiles;
CREATE POLICY "Members update company seller profiles"
  ON public.crm_seller_profiles FOR UPDATE TO authenticated
  USING (
    public.is_member_of(company_id)
    AND (public.crm_can_manage_company(company_id) OR user_id = auth.uid())
  )
  WITH CHECK (
    public.is_member_of(company_id)
    AND (public.crm_can_manage_company(company_id) OR user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Members delete company seller profiles" ON public.crm_seller_profiles;
CREATE POLICY "Members delete company seller profiles"
  ON public.crm_seller_profiles FOR DELETE TO authenticated
  USING (public.crm_can_manage_company(company_id));

-- Histórico de atendimentos: mesma regra de leitura da agenda.
DROP POLICY IF EXISTS "Members view company interaction history" ON public.service_interaction_history;
CREATE POLICY "Members view company interaction history"
  ON public.service_interaction_history FOR SELECT TO authenticated
  USING (
    public.is_member_of(company_id)
    AND (
      public.crm_can_manage_company(company_id)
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
      OR EXISTS (
        SELECT 1 FROM public.service_interactions si
        WHERE si.id = service_interaction_history.interaction_id
          AND (si.assigned_to = auth.uid() OR si.created_by = auth.uid())
      )
    )
  );

-- Prospecções: gestor vê todas da empresa; vendedor vê as que responde.
DROP POLICY IF EXISTS "Members view company prospects" ON public.crm_prospects;
CREATE POLICY "Members view company prospects"
  ON public.crm_prospects FOR SELECT TO authenticated
  USING (
    public.is_member_of(company_id)
    AND (
      public.crm_can_manage_company(company_id)
      OR owner_id = auth.uid()
      OR created_by = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Members insert company prospects" ON public.crm_prospects;
CREATE POLICY "Members insert company prospects"
  ON public.crm_prospects FOR INSERT TO authenticated
  WITH CHECK (
    public.is_member_of(company_id)
    AND (
      public.crm_can_manage_company(company_id)
      OR owner_id = auth.uid()
      OR owner_id IS NULL
    )
  );

DROP POLICY IF EXISTS "Members update company prospects" ON public.crm_prospects;
CREATE POLICY "Members update company prospects"
  ON public.crm_prospects FOR UPDATE TO authenticated
  USING (
    public.is_member_of(company_id)
    AND (
      public.crm_can_manage_company(company_id)
      OR owner_id = auth.uid()
      OR created_by = auth.uid()
    )
  )
  WITH CHECK (
    public.is_member_of(company_id)
    AND (
      public.crm_can_manage_company(company_id)
      OR owner_id = auth.uid()
      OR created_by = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Members delete company prospects" ON public.crm_prospects;
CREATE POLICY "Members delete company prospects"
  ON public.crm_prospects FOR DELETE TO authenticated
  USING (public.crm_can_manage_company(company_id));

DROP POLICY IF EXISTS "Members view company prospect history" ON public.crm_prospect_history;
CREATE POLICY "Members view company prospect history"
  ON public.crm_prospect_history FOR SELECT TO authenticated
  USING (
    public.is_member_of(company_id)
    AND (
      public.crm_can_manage_company(company_id)
      OR EXISTS (
        SELECT 1 FROM public.crm_prospects p
        WHERE p.id = crm_prospect_history.prospect_id
          AND (p.owner_id = auth.uid() OR p.created_by = auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "Members insert company prospect history" ON public.crm_prospect_history;
CREATE POLICY "Members insert company prospect history"
  ON public.crm_prospect_history FOR INSERT TO authenticated
  WITH CHECK (
    public.is_member_of(company_id)
    AND (
      public.crm_can_manage_company(company_id)
      OR EXISTS (
        SELECT 1 FROM public.crm_prospects p
        WHERE p.id = crm_prospect_history.prospect_id
          AND (p.owner_id = auth.uid() OR p.created_by = auth.uid())
      )
    )
  );

-- ---------------------------------------------------------------
-- 7. Tempo real
-- ---------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'service_interactions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.service_interactions;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'crm_prospects'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.crm_prospects;
  END IF;
END $$;

-- ---------- 20261206122000_crm_commercial_functions.sql ----------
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

-- ---------- 20261206123000_crm_commercial_reads.sql ----------
-- =========================================================
-- CRM Comercial — Leituras de apoio, alertas e perfil do vendedor
--
--  - crm_company_sellers : lista os vendedores da empresa (nome, papel e
--    classificação interno/externo). Necessária porque a tabela
--    `memberships` só é visível pelo próprio usuário ou pelo OWNER —
--    o vendedor comum precisa do filtro por vendedor do dashboard.
--  - crm_alerts : alertas de vencimento e de iminência calculados NO BANCO,
--    usando a data/hora atual e o fuso configurado da empresa.
--  - crm_set_seller_profile : grava a classificação (interno/externo) do
--    usuário autenticado na empresa.
-- =========================================================

-- ---------------------------------------------------------------
-- 1. Vendedores da empresa
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_company_sellers(p_company uuid)
RETURNS TABLE(
  user_id uuid,
  name text,
  email text,
  role public.membership_role,
  is_manager boolean,
  seller_type text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_member_of(p_company) THEN
    RAISE EXCEPTION 'Sem acesso a esta empresa.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    m.user_id,
    COALESCE(p.name, p.email, m.user_id::text) AS name,
    p.email,
    m.role,
    m.is_manager,
    sp.seller_type
  FROM public.memberships m
  LEFT JOIN public.profiles p ON p.id = m.user_id
  LEFT JOIN public.crm_seller_profiles sp
    ON sp.user_id = m.user_id AND sp.company_id = m.company_id
  WHERE m.company_id = p_company
    AND m.status = 'ACTIVE'
  ORDER BY 1;
END $$;
REVOKE ALL ON FUNCTION public.crm_company_sellers(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_company_sellers(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------
-- 2. Alertas internos (vencimento / iminência) calculados no banco
--    - 'vencido'  : horário previsto já passou e o registro segue pendente
--    - 'imediato' : começa em até 60 minutos
--    - 'hoje'     : retorno agendado para hoje
-- O vendedor comum só recebe os alertas que lhe são responsáveis;
-- o gerente/OWNER recebe todos da empresa.
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_alerts(p_company uuid)
RETURNS TABLE(
  id uuid,
  interaction_id uuid,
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
    CASE
      WHEN si.scheduled_at <= now() THEN 'vencido'
      WHEN si.scheduled_at <= now() + interval '60 minutes' THEN 'imediato'
      ELSE 'hoje'
    END AS type,
    CASE
      WHEN si.scheduled_at <= now() THEN 'Atendimento vencido'
      WHEN si.scheduled_at <= now() + interval '60 minutes' THEN 'Atendimento próximo do horário'
      ELSE 'Retorno agendado para hoje'
    END AS title,
    COALESCE(cust.name, si.prospect_name, 'Cliente não informado') || ' — ' || COALESCE(si.subject, 'Atendimento') AS body,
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

-- ---------------------------------------------------------------
-- 3. Perfil do vendedor (interno/externo) na empresa
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_set_seller_profile(p_company uuid, p_seller_type text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_member_of(p_company) THEN
    RAISE EXCEPTION 'Sem acesso a esta empresa.' USING ERRCODE = '42501';
  END IF;
  IF p_seller_type IS NULL OR p_seller_type NOT IN ('interno', 'externo') THEN
    RAISE EXCEPTION 'Tipo de vendedor inválido.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.crm_seller_profiles (company_id, user_id, seller_type)
  VALUES (p_company, v_uid, p_seller_type)
  ON CONFLICT (company_id, user_id)
  DO UPDATE SET seller_type = EXCLUDED.seller_type, updated_at = now()
  RETURNING id INTO v_id;

  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.crm_set_seller_profile(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_set_seller_profile(uuid, text) TO authenticated, service_role;

-- ---------- 20261206124000_crm_commercial_indexes_alerts.sql ----------
-- =========================================================
-- CRM Comercial (Agendamentos) — índices, cobertura de tempo
-- real e permissão de gestão do CRM.
--
-- Migration ADITIVA: apenas cria índices, amplia o domínio de
-- valores já permitido (sem remover dados) e inclui tabelas no
-- canal de tempo real. Nenhuma tabela, coluna ou registro é
-- removido.
-- =========================================================

-- ---------------------------------------------------------------
-- 1. Índices das consultas de agenda (KPIs, atrasos, alertas)
--    O filtro da situação efetiva ("vencido") é derivado de
--    status + scheduled_at, então o índice composto atende às
--    consultas de pendentes/vencidos/concluídos.
-- ---------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_service_interactions_company_status_sched
  ON public.service_interactions(company_id, status, scheduled_at);

-- Índice parcial dos agendamentos ainda em aberto (não concluídos
-- nem cancelados): base dos KPIs e dos alertas internos.
CREATE INDEX IF NOT EXISTS idx_service_interactions_open_by_schedule
  ON public.service_interactions(company_id, scheduled_at)
  WHERE status NOT IN ('concluido', 'cancelado');

-- ---------------------------------------------------------------
-- 2. Notificações internas: índices de leitura e novos tipos de
--    alerta (vencido / imediato / hoje). Os tipos já existentes
--    continuam válidos — apenas ampliamos o domínio.
-- ---------------------------------------------------------------
CREATE INDEX IF NOT EXISTS crm_notifications_company_created_idx
  ON public.crm_notifications(company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS crm_notifications_interaction_idx
  ON public.crm_notifications(interaction_id);

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.crm_notifications'::regclass
      AND conname = 'crm_notifications_type_check'
  ) THEN
    ALTER TABLE public.crm_notifications DROP CONSTRAINT crm_notifications_type_check;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.crm_notifications'::regclass
      AND conname = 'crm_notifications_type_check'
  ) THEN
    ALTER TABLE public.crm_notifications
      ADD CONSTRAINT crm_notifications_type_check
      CHECK (type IN (
        'reagendamento', 'retorno_agendado', 'atendimento_criado',
        'vencido', 'imediato', 'hoje'
      ));
  END IF;
END $$;

-- ---------------------------------------------------------------
-- 3. Tempo real: alertas internos e trilha de histórico
-- ---------------------------------------------------------------
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
      AND tablename = 'crm_notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.crm_notifications;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
      AND tablename = 'service_interaction_history'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.service_interaction_history;
  END IF;
END $$;

-- ---------------------------------------------------------------
-- 4. Permissão de gestão do CRM
--    Integra-se ao modelo existente (OWNER / gerente via
--    memberships.is_manager / member_permissions) sem criar um
--    sistema de papéis paralelo: quem é OWNER ou gerente continua
--    enxergando e administrando toda a empresa; um vendedor comum
--    pode receber a chave 'manage_crm' e passar a gerenciar a
--    agenda comercial da empresa.
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_can_manage_company(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.member_can(_company, 'manage_crm')
$$;
REVOKE ALL ON FUNCTION public.crm_can_manage_company(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_can_manage_company(uuid) TO authenticated, service_role;

-- ---------- 20261206125000_crm_commercial_concepts.sql ----------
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

-- ---------- 20261206126000_crm_commercial_data_structure.sql ----------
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
