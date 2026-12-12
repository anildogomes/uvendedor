CREATE OR REPLACE FUNCTION app_private.has_company_management(_company uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $function$
  SELECT public.has_role(auth.uid(), 'admin') OR EXISTS (
    SELECT 1 FROM public.memberships m
    WHERE m.user_id = auth.uid() AND m.company_id = _company AND m.status = 'ACTIVE'
      AND (m.role = 'OWNER' OR m.is_manager = true)
  )
$function$;
GRANT USAGE ON SCHEMA app_private TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.has_company_management(uuid) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION app_private.has_company_management(uuid) FROM PUBLIC, anon;

DROP POLICY IF EXISTS "Managers view hidden company products" ON public.products;
CREATE POLICY "Managers view hidden company products" ON public.products
FOR SELECT TO authenticated
USING (hidden = true AND app_private.has_company_management(company_id));

DROP POLICY IF EXISTS "Managers can view price lists" ON public.price_lists;
CREATE POLICY "Managers can view price lists" ON public.price_lists
FOR SELECT TO authenticated USING (app_private.has_company_management(company_id));

DROP POLICY IF EXISTS "managers view payment rules" ON public.payment_rules;
CREATE POLICY "managers view payment rules" ON public.payment_rules
FOR SELECT TO authenticated USING (app_private.has_company_management(company_id));

CREATE OR REPLACE FUNCTION public.guard_customer_price_list()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = 'public'
AS $function$
BEGIN
  IF coalesce(auth.role(), 'service_role') = 'service_role'
     OR app_private.has_company_management(NEW.company_id) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' AND NEW.price_list_id IS NOT NULL THEN
    RAISE EXCEPTION 'Apenas proprietário ou gerente pode atribuir uma lista de preços.' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.price_list_id IS DISTINCT FROM OLD.price_list_id THEN
    RAISE EXCEPTION 'Apenas proprietário ou gerente pode alterar a lista de preços.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_customer_price_list() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_quote_member_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = 'public'
AS $function$
BEGIN
  IF coalesce(auth.role(), 'service_role') = 'service_role'
     OR app_private.has_company_management(NEW.company_id) THEN
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - 'updated_at' - 'deleted_at') IS DISTINCT FROM
     (to_jsonb(OLD) - 'updated_at' - 'deleted_at') THEN
    RAISE EXCEPTION 'Somente proprietário ou gerente pode alterar dados comerciais do pedido.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_quote_member_update() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.convert_quote(_quote uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = 'public'
AS $function$
DECLARE
  v_company uuid;
  v_status text;
BEGIN
  SELECT q.company_id, q.status INTO v_company, v_status
  FROM public.quotes q WHERE q.id = _quote AND q.deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pedido não encontrado.' USING ERRCODE = 'P0002'; END IF;
  IF NOT app_private.has_company_management(v_company) THEN
    RAISE EXCEPTION 'Somente proprietário ou gerente pode aprovar pedidos.' USING ERRCODE = '42501';
  END IF;
  IF v_status <> 'CONVERTED' THEN
    UPDATE public.quotes SET status = 'CONVERTED', updated_at = now() WHERE id = _quote;
  END IF;
END;
$function$;

DROP FUNCTION public.company_legal_details(uuid);
DROP FUNCTION public.has_company_management(uuid);