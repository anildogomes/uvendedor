-- Cria função SQL para deletar registros de audit_log com mais de 7 dias
CREATE OR REPLACE FUNCTION purge_old_audit_log()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  cutoff_date timestamp with time zone;
  deleted_count integer;
BEGIN
  cutoff_date := now() - interval '7 days';

  WITH deleted AS (
    DELETE FROM audit_log
    WHERE created_at < cutoff_date
    RETURNING id
  )
  SELECT count(*) INTO deleted_count FROM deleted;

  RETURN deleted_count;
END;
$$;

-- Agenda execução diária às 3h da manhã (horário do servidor Postgres/UTC)
-- pg_cron precisa estar habilitado no Supabase (extensão cron já existe por padrão)
SELECT cron.schedule(
  'cleanup-old-audit-log',
  '0 3 * * *',
  'SELECT purge_old_audit_log();'
);
