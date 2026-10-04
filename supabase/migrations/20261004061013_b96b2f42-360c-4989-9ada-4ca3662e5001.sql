GRANT SELECT ON public.audit_log TO authenticated;
DROP POLICY IF EXISTS "audit_log_select" ON public.audit_log;
CREATE POLICY "Owners view company audit logs" ON public.audit_log FOR SELECT TO authenticated USING (public.has_company_role(company_id, 'OWNER') OR public.has_role(auth.uid(), 'admin'));
ALTER FUNCTION public.company_activity_summary_filtered(uuid, timestamptz, timestamptz, uuid, text) SECURITY INVOKER;
ALTER FUNCTION public.company_activity_feed_filtered(uuid, timestamptz, timestamptz, uuid, text, integer) SECURITY INVOKER;