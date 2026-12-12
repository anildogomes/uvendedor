CREATE OR REPLACE FUNCTION public.has_company_management(_company uuid)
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
REVOKE EXECUTE ON FUNCTION public.has_company_management(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_company_management(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Members view company products" ON public.products;
CREATE POLICY "Members view visible company products" ON public.products
FOR SELECT TO authenticated
USING (public.is_member_of(company_id) AND hidden = false);
CREATE POLICY "Managers view hidden company products" ON public.products
FOR SELECT TO authenticated
USING (hidden = true AND public.has_company_management(company_id));

DROP POLICY IF EXISTS "Members can view price lists" ON public.price_lists;
CREATE POLICY "Managers can view price lists" ON public.price_lists
FOR SELECT TO authenticated USING (public.has_company_management(company_id));

DROP POLICY IF EXISTS "members view payment rules" ON public.payment_rules;
CREATE POLICY "managers view payment rules" ON public.payment_rules
FOR SELECT TO authenticated USING (public.has_company_management(company_id));

CREATE OR REPLACE FUNCTION public.guard_customer_price_list()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $function$
BEGIN
  IF coalesce(auth.role(), 'service_role') = 'service_role'
     OR public.has_company_management(NEW.company_id) THEN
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
DROP TRIGGER IF EXISTS guard_customer_price_list_trigger ON public.customers;
CREATE TRIGGER guard_customer_price_list_trigger
BEFORE INSERT OR UPDATE ON public.customers
FOR EACH ROW EXECUTE FUNCTION public.guard_customer_price_list();

CREATE OR REPLACE FUNCTION public.accept_invite(_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $function$
DECLARE
  v_invite public.invites%ROWTYPE;
  v_user_email text;
  v_email_confirmed_at timestamptz;
  v_slug text;
  v_membership_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000'; END IF;
  SELECT email, email_confirmed_at INTO v_user_email, v_email_confirmed_at FROM auth.users WHERE id = auth.uid();
  IF v_email_confirmed_at IS NULL THEN RAISE EXCEPTION 'invite_email_not_confirmed' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO v_invite FROM public.invites WHERE token = _token;
  IF NOT FOUND THEN RAISE EXCEPTION 'invite_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_invite.status <> 'PENDING' THEN RAISE EXCEPTION 'invite_not_pending' USING ERRCODE = 'P0001'; END IF;
  IF v_invite.expires_at < now() THEN RAISE EXCEPTION 'invite_expired' USING ERRCODE = 'P0001'; END IF;
  IF lower(v_invite.email) <> lower(v_user_email) THEN RAISE EXCEPTION 'invite_email_mismatch' USING ERRCODE = 'P0001'; END IF;

  INSERT INTO public.memberships (user_id, company_id, role, status, is_manager, job_title)
  VALUES (auth.uid(), v_invite.company_id, v_invite.role, 'ACTIVE', v_invite.is_manager, v_invite.job_title)
  ON CONFLICT (user_id, company_id)
  DO UPDATE SET role = EXCLUDED.role, status = 'ACTIVE', is_manager = EXCLUDED.is_manager, job_title = EXCLUDED.job_title
  RETURNING id INTO v_membership_id;

  IF v_invite.role = 'SELLER' AND coalesce(array_length(v_invite.permissions, 1), 0) > 0 THEN
    INSERT INTO public.member_permissions (membership_id, permission_key, allowed)
    SELECT v_membership_id, k, true FROM unnest(v_invite.permissions) AS k
    ON CONFLICT (membership_id, permission_key) DO UPDATE SET allowed = true;
  END IF;

  UPDATE public.invites SET status = 'ACCEPTED' WHERE id = v_invite.id;
  SELECT slug INTO v_slug FROM public.companies WHERE id = v_invite.company_id;
  RETURN jsonb_build_object('company_id', v_invite.company_id, 'slug', v_slug);
END;
$function$;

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
    AND (public.has_role(auth.uid(), 'admin') OR public.has_company_role(_company, 'OWNER'))
$function$;

REVOKE SELECT ON public.companies FROM anon, authenticated;
GRANT SELECT (
  id, name, slug, whatsapp_number, logo_url, created_at, updated_at, description,
  entity_type, primary_color, accent_color, store_display_name, show_prices,
  store_default_stock_filter, og_title, og_description, og_image_url, og_updated_at,
  store_enabled, store_maintenance_message, store_show_stock, store_show_brand_showcase,
  store_search_filter, plan, access_blocked
) ON public.companies TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.company_legal_details(_company uuid)
RETURNS TABLE(tax_id text, legal_name text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $function$
BEGIN
  IF NOT (public.has_company_role(_company, 'OWNER') OR public.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT c.tax_id, c.legal_name FROM public.companies c WHERE c.id = _company;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.company_legal_details(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.company_legal_details(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "quotes_insert" ON public.quotes;
DROP POLICY IF EXISTS "Company quote items access" ON public.quote_items;
DROP POLICY IF EXISTS "quote_items_insert" ON public.quote_items;
DROP POLICY IF EXISTS "quote_items_update" ON public.quote_items;
DROP POLICY IF EXISTS "quote_items_delete" ON public.quote_items;

CREATE OR REPLACE FUNCTION public.guard_quote_member_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $function$
BEGIN
  IF coalesce(auth.role(), 'service_role') = 'service_role'
     OR public.has_company_management(NEW.company_id) THEN
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - 'updated_at' - 'deleted_at') IS DISTINCT FROM
     (to_jsonb(OLD) - 'updated_at' - 'deleted_at') THEN
    RAISE EXCEPTION 'Somente proprietário ou gerente pode alterar dados comerciais do pedido.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS guard_quote_member_update_trigger ON public.quotes;
CREATE TRIGGER guard_quote_member_update_trigger
BEFORE UPDATE ON public.quotes
FOR EACH ROW EXECUTE FUNCTION public.guard_quote_member_update();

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
  FROM public.quotes q WHERE q.id = _quote AND q.deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pedido não encontrado.' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.has_company_management(v_company) THEN
    RAISE EXCEPTION 'Somente proprietário ou gerente pode aprovar pedidos.' USING ERRCODE = '42501';
  END IF;
  IF v_status <> 'CONVERTED' THEN
    UPDATE public.quotes SET status = 'CONVERTED', updated_at = now() WHERE id = _quote;
  END IF;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.convert_quote(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.convert_quote(uuid) TO authenticated, service_role;

DO $migration$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'uvendedor-weekly-snapshots') THEN
    PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'uvendedor-weekly-snapshots', 'Credencial da rotina semanal de backups');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'uvendedor-cleanup-snapshots') THEN
    PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'uvendedor-cleanup-snapshots', 'Credencial da limpeza de backups');
  END IF;
END;
$migration$;

CREATE OR REPLACE FUNCTION public.verify_catalog_snapshot_cron(_task text, _secret text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $function$
DECLARE
  v_name text;
  v_expected text;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RETURN false; END IF;
  v_name := CASE _task
    WHEN 'weekly' THEN 'uvendedor-weekly-snapshots'
    WHEN 'cleanup' THEN 'uvendedor-cleanup-snapshots'
    ELSE NULL
  END;
  IF v_name IS NULL OR _secret IS NULL THEN RETURN false; END IF;
  SELECT s.decrypted_secret INTO v_expected FROM vault.decrypted_secrets s WHERE s.name = v_name;
  RETURN v_expected IS NOT NULL AND v_expected = _secret;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.verify_catalog_snapshot_cron(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_catalog_snapshot_cron(text, text) TO service_role;

CREATE OR REPLACE FUNCTION app_private.dispatch_catalog_snapshot_job(_task text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $function$
DECLARE
  v_url text;
  v_name text;
  v_secret text;
BEGIN
  IF _task = 'weekly' THEN
    v_url := 'https://project--02dededf-4ace-49b4-b869-87e61686a36d.lovable.app/api/public/hooks/weekly-snapshots';
    v_name := 'uvendedor-weekly-snapshots';
  ELSIF _task = 'cleanup' THEN
    v_url := 'https://project--02dededf-4ace-49b4-b869-87e61686a36d.lovable.app/api/public/hooks/cleanup-snapshots';
    v_name := 'uvendedor-cleanup-snapshots';
  ELSE
    RAISE EXCEPTION 'Rotina inválida';
  END IF;
  SELECT s.decrypted_secret INTO v_secret FROM vault.decrypted_secrets s WHERE s.name = v_name;
  IF v_secret IS NULL THEN RAISE EXCEPTION 'Credencial da rotina indisponível'; END IF;
  PERFORM net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := '{}'::jsonb
  );
END;
$function$;
REVOKE EXECUTE ON FUNCTION app_private.dispatch_catalog_snapshot_job(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_private.dispatch_catalog_snapshot_job(text) TO service_role;

DO $migration$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cleanup-catalog-snapshots-daily') THEN
    PERFORM cron.unschedule('cleanup-catalog-snapshots-daily');
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'weekly-catalog-snapshots') THEN
    PERFORM cron.unschedule('weekly-catalog-snapshots');
  END IF;
END;
$migration$;
SELECT cron.schedule('cleanup-catalog-snapshots-daily', '15 3 * * *', $job$SELECT app_private.dispatch_catalog_snapshot_job('cleanup')$job$);
SELECT cron.schedule('weekly-catalog-snapshots', '0 2 * * 0', $job$SELECT app_private.dispatch_catalog_snapshot_job('weekly')$job$);