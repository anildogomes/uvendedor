-- Document the only allowed application role without reopening client access.
CREATE POLICY "Temporary log privileged access"
ON public._teste_loja_log_apagar_20261213
FOR ALL TO service_role
USING ((SELECT auth.role()) = 'service_role')
WITH CHECK ((SELECT auth.role()) = 'service_role');

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = '_teste_loja_log_apagar_20261213' AND (roles <> ARRAY['service_role']::name[] OR qual = 'true' OR with_check = 'true')) THEN
    RAISE EXCEPTION 'Temporary log policies must be restricted to the privileged role';
  END IF;
  IF has_table_privilege('anon', 'public._teste_loja_log_apagar_20261213', 'SELECT,INSERT') OR has_table_privilege('authenticated', 'public._teste_loja_log_apagar_20261213', 'SELECT,INSERT') THEN
    RAISE EXCEPTION 'Temporary log client access must remain revoked';
  END IF;
END;
$$;