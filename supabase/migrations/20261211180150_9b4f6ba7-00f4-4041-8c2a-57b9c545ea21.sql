CREATE OR REPLACE FUNCTION public.guard_customer_price_list()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = 'public'
AS $function$
BEGIN
  IF coalesce(auth.role(), 'service_role') = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.price_list_id IS NOT DISTINCT FROM OLD.price_list_id THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' AND NEW.price_list_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF public.has_company_role(NEW.company_id, 'OWNER') OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Somente o proprietário pode alterar a lista de preços do cliente.' USING ERRCODE = '42501';
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_customer_price_list() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_customer_price_list() TO service_role;

DO $tests$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'customers'
      AND t.tgname = 'guard_customer_price_list_trigger' AND NOT t.tgisinternal
  ) THEN
    RAISE EXCEPTION 'Customer price-list guard is missing';
  END IF;
END;
$tests$;