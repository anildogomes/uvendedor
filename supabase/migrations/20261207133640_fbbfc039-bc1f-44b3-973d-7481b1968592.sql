DROP POLICY IF EXISTS "Managers can view price lists" ON public.price_lists;
CREATE POLICY "Members can view price lists" ON public.price_lists FOR SELECT TO authenticated USING (public.is_member_of(company_id));
DROP POLICY IF EXISTS "managers view payment rules" ON public.payment_rules;
CREATE POLICY "members view payment rules" ON public.payment_rules FOR SELECT TO authenticated USING (public.is_member_of(company_id));
CREATE POLICY "quotes_insert" ON public.quotes FOR INSERT TO authenticated WITH CHECK (public.is_member_of(company_id));
DROP TRIGGER IF EXISTS guard_quote_member_update_trigger ON public.quotes;
DROP FUNCTION IF EXISTS public.guard_quote_member_update();
DROP FUNCTION IF EXISTS public.convert_quote(uuid);
CREATE POLICY "Company quote items access" ON public.quote_items FOR ALL TO authenticated
USING (EXISTS (SELECT 1 FROM public.quotes q WHERE q.id=quote_items.quote_id AND public.is_member_of(q.company_id)))
WITH CHECK (EXISTS (SELECT 1 FROM public.quotes q WHERE q.id=quote_items.quote_id AND public.is_member_of(q.company_id)));
CREATE POLICY "quote_items_insert" ON public.quote_items FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.quotes q WHERE q.id=quote_items.quote_id AND public.is_member_of(q.company_id)));
CREATE POLICY "quote_items_update" ON public.quote_items FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.quotes q WHERE q.id=quote_items.quote_id AND public.is_member_of(q.company_id)));
CREATE POLICY "quote_items_delete" ON public.quote_items FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.quotes q WHERE q.id=quote_items.quote_id AND public.is_member_of(q.company_id)));
CREATE OR REPLACE FUNCTION public.product_costs(_company uuid, _ids uuid[])
RETURNS TABLE(id uuid,cost_price numeric) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='public'
AS $function$
SELECT p.id,p.cost_price FROM public.products p
WHERE p.company_id=_company AND p.id=ANY(_ids[1:500])
AND (public.has_role(auth.uid(),'admin') OR EXISTS (SELECT 1 FROM public.memberships m
WHERE m.company_id=_company AND m.user_id=auth.uid() AND m.status='ACTIVE' AND (m.role='OWNER' OR m.is_manager=true)))
$function$;
CREATE TABLE app_private.catalog_cron_requests (
  token_digest text PRIMARY KEY,
  task text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON app_private.catalog_cron_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON app_private.catalog_cron_requests TO service_role;
ALTER TABLE app_private.catalog_cron_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service manages cron request digests" ON app_private.catalog_cron_requests
FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE OR REPLACE FUNCTION public.verify_catalog_snapshot_cron(_task text,_secret text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='public'
AS $function$
DECLARE consumed integer;
BEGIN
  IF coalesce(auth.role(),'')<>'service_role' OR _task NOT IN ('weekly','cleanup') OR _secret IS NULL OR length(_secret)<>64 THEN RETURN false; END IF;
  DELETE FROM app_private.catalog_cron_requests
  WHERE token_digest=encode(extensions.digest(_secret,'sha256'),'hex') AND task=_task AND expires_at>now();
  GET DIAGNOSTICS consumed=ROW_COUNT;
  RETURN consumed=1;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.verify_catalog_snapshot_cron(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.verify_catalog_snapshot_cron(text,text) TO service_role;
CREATE OR REPLACE FUNCTION app_private.dispatch_catalog_snapshot_job(_task text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='public'
AS $function$
DECLARE destination text; nonce text;
BEGIN
  IF _task='weekly' THEN
    destination:='https://project--02dededf-4ace-49b4-b869-87e61686a36d.lovable.app/api/public/hooks/weekly-snapshots';
  ELSIF _task='cleanup' THEN
    destination:='https://project--02dededf-4ace-49b4-b869-87e61686a36d.lovable.app/api/public/hooks/cleanup-snapshots';
  ELSE RAISE EXCEPTION 'Rotina inválida'; END IF;
  nonce:=encode(extensions.gen_random_bytes(32),'hex');
  DELETE FROM app_private.catalog_cron_requests WHERE expires_at<=now();
  INSERT INTO app_private.catalog_cron_requests(token_digest,task,expires_at)
    VALUES(encode(extensions.digest(nonce,'sha256'),'hex'),_task,now()+interval '10 minutes');
  PERFORM net.http_post(url:=destination,headers:=jsonb_build_object('Content-Type','application/json','x-cron-secret',nonce),body:='{}'::jsonb);
END;
$function$;
REVOKE EXECUTE ON FUNCTION app_private.dispatch_catalog_snapshot_job(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION app_private.dispatch_catalog_snapshot_job(text) TO service_role;
DO $tests$
BEGIN
  IF has_column_privilege('anon','public.companies','tax_id','SELECT')
    OR has_column_privilege('anon','public.companies','legal_name','SELECT')
    OR has_column_privilege('authenticated','public.companies','tax_id','SELECT')
    OR has_column_privilege('authenticated','public.companies','legal_name','SELECT') THEN
    RAISE EXCEPTION 'Tax identity columns remain exposed';
  END IF;
  IF NOT has_column_privilege('anon','public.companies','logo_url','SELECT') THEN RAISE EXCEPTION 'Store branding read path was lost'; END IF;
  IF has_function_privilege('anon','public.verify_catalog_snapshot_cron(text,text)','EXECUTE')
    OR has_function_privilege('authenticated','public.verify_catalog_snapshot_cron(text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Cron verifier is not service-only';
  END IF;
END;
$tests$;