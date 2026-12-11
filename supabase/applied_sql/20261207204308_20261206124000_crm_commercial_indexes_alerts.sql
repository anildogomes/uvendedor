CREATE INDEX IF NOT EXISTS idx_service_interactions_company_status_sched
  ON public.service_interactions(company_id, status, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_service_interactions_open_by_schedule
  ON public.service_interactions(company_id, scheduled_at)
  WHERE status NOT IN ('concluido', 'cancelado');

CREATE INDEX IF NOT EXISTS crm_notifications_company_created_idx
  ON public.crm_notifications(company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS crm_notifications_interaction_idx
  ON public.crm_notifications(interaction_id);

ALTER TABLE public.crm_notifications DROP CONSTRAINT crm_notifications_type_check;

ALTER TABLE public.crm_notifications
  ADD CONSTRAINT crm_notifications_type_check
  CHECK (type IN (
    'reagendamento', 'retorno_agendado', 'atendimento_criado',
    'vencido', 'imediato', 'hoje'
  ));

ALTER PUBLICATION supabase_realtime ADD TABLE public.crm_notifications;
ALTER PUBLICATION supabase_realtime ADD TABLE public.service_interaction_history;

CREATE OR REPLACE FUNCTION public.crm_can_manage_company(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.member_can(_company, 'manage_crm')
$$;
REVOKE ALL ON FUNCTION public.crm_can_manage_company(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_can_manage_company(uuid) TO authenticated, service_role;
