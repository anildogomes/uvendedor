-- Keep the temporary log and its data, but remove unrestricted client access.
DROP POLICY IF EXISTS "_teste_loja_log_insert" ON public._teste_loja_log_apagar_20261213;
DROP POLICY IF EXISTS "_teste_loja_log_select" ON public._teste_loja_log_apagar_20261213;
REVOKE ALL PRIVILEGES ON TABLE public._teste_loja_log_apagar_20261213 FROM anon, authenticated;

-- Regression checks: client roles must not read or append this internal log.
DO $$
DECLARE
  client_role text;
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public._teste_loja_log_apagar_20261213'::regclass) THEN
    RAISE EXCEPTION 'Temporary log row security must remain enabled';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = '_teste_loja_log_apagar_20261213' AND policyname IN ('_teste_loja_log_insert', '_teste_loja_log_select')) THEN
    RAISE EXCEPTION 'Unrestricted temporary log policies must be absent';
  END IF;
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_table_privilege(client_role, 'public._teste_loja_log_apagar_20261213', 'SELECT') OR has_table_privilege(client_role, 'public._teste_loja_log_apagar_20261213', 'INSERT') THEN
      RAISE EXCEPTION 'Client role % must not read or append the temporary log', client_role;
    END IF;
  END LOOP;
END;
$$;