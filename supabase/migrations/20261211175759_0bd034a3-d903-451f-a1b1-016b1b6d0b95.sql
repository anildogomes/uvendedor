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
  FROM public.quotes q
  WHERE q.id = _quote AND q.deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT app_private.has_company_management(v_company) THEN
    RAISE EXCEPTION 'Somente proprietário ou gerente pode aprovar pedidos.' USING ERRCODE = '42501';
  END IF;
  IF v_status <> 'CONVERTED' THEN
    UPDATE public.quotes SET status = 'CONVERTED', updated_at = now() WHERE id = _quote;
  END IF;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.convert_quote(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.convert_quote(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Users view own store access requests" ON public.acessos_loja;
CREATE POLICY "Users view own store access requests" ON public.acessos_loja
FOR SELECT TO authenticated
USING ((select auth.uid()) = user_id OR public.has_role((select auth.uid()), 'admin'));

DROP POLICY IF EXISTS "Owners can view price lists" ON public.price_lists;
CREATE POLICY "Owners can view price lists" ON public.price_lists
FOR SELECT TO authenticated
USING (public.has_company_role(company_id, 'OWNER') OR public.has_role((select auth.uid()), 'admin'));