ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE INDEX IF NOT EXISTS quotes_company_deleted_at_idx ON public.quotes (company_id, deleted_at);

CREATE OR REPLACE FUNCTION public.purge_deleted_quotes()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n integer;
BEGIN
  WITH del AS (
    DELETE FROM public.quotes
    WHERE deleted_at IS NOT NULL
      AND deleted_at < now() - interval '30 days'
    RETURNING 1
  )
  SELECT count(*) INTO n FROM del;
  RETURN n;
END;
$$;