REVOKE ALL ON FUNCTION public.purge_deleted_quotes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_deleted_quotes() TO service_role;