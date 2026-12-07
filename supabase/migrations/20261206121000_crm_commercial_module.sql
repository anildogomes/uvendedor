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
