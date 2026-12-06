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
