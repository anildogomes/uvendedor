ALTER TABLE public.acessos_loja ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.acessos_loja FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE ON public.acessos_loja FROM authenticated;
GRANT SELECT ON public.acessos_loja TO authenticated;
GRANT ALL ON public.acessos_loja TO service_role;
DROP POLICY IF EXISTS "Users view own store access requests" ON public.acessos_loja;
CREATE POLICY "Users view own store access requests" ON public.acessos_loja
FOR SELECT TO authenticated
USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Members can view price lists" ON public.price_lists;
DROP POLICY IF EXISTS "Owners can view price lists" ON public.price_lists;
CREATE POLICY "Owners can view price lists" ON public.price_lists
FOR SELECT TO authenticated
USING (public.has_company_role(company_id, 'OWNER') OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "members view payment rules" ON public.payment_rules;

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
  IF NEW.price_list_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF public.has_company_role(NEW.company_id, 'OWNER') OR public.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Somente o proprietário pode atribuir uma lista de preços.' USING ERRCODE = '42501';
END;
$function$;
DROP TRIGGER IF EXISTS guard_customer_price_list_trigger ON public.customers;
CREATE TRIGGER guard_customer_price_list_trigger
BEFORE INSERT OR UPDATE ON public.customers
FOR EACH ROW EXECUTE FUNCTION public.guard_customer_price_list();
REVOKE ALL ON FUNCTION public.guard_customer_price_list() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_customer_price_list() TO service_role;

DROP POLICY IF EXISTS "quotes_insert" ON public.quotes;
REVOKE INSERT ON public.quotes FROM authenticated;
DROP POLICY IF EXISTS "Company quote items access" ON public.quote_items;
DROP POLICY IF EXISTS "quote_items_select" ON public.quote_items;
DROP POLICY IF EXISTS "quote_items_insert" ON public.quote_items;
DROP POLICY IF EXISTS "quote_items_update" ON public.quote_items;
DROP POLICY IF EXISTS "quote_items_delete" ON public.quote_items;
CREATE POLICY "quote_items_select" ON public.quote_items
FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.quotes q
  WHERE q.id = quote_items.quote_id AND public.is_member_of(q.company_id)
));
REVOKE INSERT, UPDATE, DELETE ON public.quote_items FROM authenticated;
GRANT SELECT ON public.quote_items TO authenticated;
GRANT ALL ON public.quote_items TO service_role;

CREATE OR REPLACE FUNCTION public.guard_quote_member_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = 'public'
AS $function$
BEGIN
  IF coalesce(auth.role(), 'service_role') = 'service_role' THEN
    RETURN NEW;
  END IF;
  IF NEW.company_id IS DISTINCT FROM OLD.company_id
     OR NEW.number IS DISTINCT FROM OLD.number
     OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
     OR NEW.customer_name IS DISTINCT FROM OLD.customer_name
     OR NEW.price_list_id IS DISTINCT FROM OLD.price_list_id
     OR NEW.discount IS DISTINCT FROM OLD.discount
     OR NEW.total IS DISTINCT FROM OLD.total
     OR NEW.seller_id IS DISTINCT FROM OLD.seller_id THEN
    RAISE EXCEPTION 'Dados comerciais do pedido exigem validação pelo servidor.' USING ERRCODE = '42501';
  END IF;
  IF NEW.status = 'CONVERTED' AND OLD.status IS DISTINCT FROM 'CONVERTED'
     AND NOT app_private.has_company_management(OLD.company_id) THEN
    RAISE EXCEPTION 'Somente proprietário ou gerente pode aprovar pedidos.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS guard_quote_member_update_trigger ON public.quotes;
CREATE TRIGGER guard_quote_member_update_trigger
BEFORE UPDATE ON public.quotes
FOR EACH ROW EXECUTE FUNCTION public.guard_quote_member_update();
REVOKE ALL ON FUNCTION public.guard_quote_member_update() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_quote_member_update() TO service_role;

CREATE OR REPLACE FUNCTION public.convert_quote(_quote uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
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
REVOKE EXECUTE ON FUNCTION app_private.has_company_management(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.has_company_management(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.product_costs(_company uuid, _ids uuid[])
RETURNS TABLE(id uuid, cost_price numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $function$
SELECT p.id, p.cost_price
FROM public.products p
WHERE p.company_id = _company
  AND p.id = ANY(_ids[1:500])
  AND (
    public.has_role(auth.uid(), 'admin')
    OR EXISTS (
      SELECT 1 FROM public.memberships m
      WHERE m.company_id = _company
        AND m.user_id = auth.uid()
        AND m.status = 'ACTIVE'
        AND m.role = 'OWNER'
    )
  )
$function$;
REVOKE EXECUTE ON FUNCTION public.product_costs(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.product_costs(uuid, uuid[]) TO authenticated, service_role;

DO $tests$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'acessos_loja' AND c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Store access requests remain unprotected';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'quote_items' AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
  ) THEN
    RAISE EXCEPTION 'Direct quote item writes remain available';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'price_lists'
      AND policyname = 'Members can view price lists'
  ) THEN
    RAISE EXCEPTION 'Member price-list read remains available';
  END IF;
  IF has_function_privilege('anon', 'public.convert_quote(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous quote approval remains available';
  END IF;
END;
$tests$;