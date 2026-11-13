DROP POLICY IF EXISTS "Public product view" ON public.products;
DROP POLICY IF EXISTS "Public can view price lists" ON public.price_lists;
DROP POLICY IF EXISTS "Companies are viewable by all" ON public.companies;
DROP POLICY IF EXISTS "Public read access on companies" ON public.companies;
DROP POLICY IF EXISTS "Public read companies og" ON public.companies;
DROP POLICY IF EXISTS "Companies insert by authenticated" ON public.companies;
CREATE POLICY "Public read active companies" ON public.companies FOR SELECT TO anon, authenticated
  USING (access_blocked = false OR public.is_member_of(id) OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Signed-in users create companies" ON public.companies FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS "Public can read storefront sections" ON public.storefront_sections;
DROP POLICY IF EXISTS "Public read storefront_sections" ON public.storefront_sections;
CREATE POLICY "Read storefront sections of enabled stores" ON public.storefront_sections FOR SELECT TO anon, authenticated
  USING (public.is_member_of(company_id) OR EXISTS (SELECT 1 FROM public.companies c WHERE c.id = company_id AND c.store_enabled AND NOT c.access_blocked));
DROP POLICY IF EXISTS "Public read brand_logos" ON public.brand_logos;
DROP POLICY IF EXISTS "brand_logos_public_read" ON public.brand_logos;
CREATE POLICY "Read brand logos of active companies" ON public.brand_logos FOR SELECT TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.companies c WHERE c.id = company_id AND (NOT c.access_blocked OR public.is_member_of(c.id))));
DROP POLICY IF EXISTS "Suppliers are viewable by authenticated users" ON public.suppliers;
DROP POLICY IF EXISTS "Anyone can register a demand" ON public.product_demands;
CREATE POLICY "Store visitors register demands" ON public.product_demands FOR INSERT TO anon, authenticated
  WITH CHECK (source IN ('store','suggestion') AND EXISTS (SELECT 1 FROM public.companies c WHERE c.id = company_id AND c.store_enabled AND NOT c.access_blocked));
CREATE POLICY "Members register demands" ON public.product_demands FOR INSERT TO authenticated
  WITH CHECK (public.is_member_of(company_id));
DROP POLICY IF EXISTS "Users insert own membership" ON public.memberships;
CREATE POLICY "Users insert own membership" ON public.memberships FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND role = 'OWNER' AND NOT public.company_has_members(company_id));
DROP POLICY IF EXISTS "Authenticated users can upload brand logos" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can update brand logos" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can delete brand logos" ON storage.objects;
CREATE POLICY "Owners upload brand logos" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'brand-logos' AND public.has_company_role(((storage.foldername(name))[1])::uuid, 'OWNER'));
CREATE POLICY "Owners update brand logos" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'brand-logos' AND public.has_company_role(((storage.foldername(name))[1])::uuid, 'OWNER'))
  WITH CHECK (bucket_id = 'brand-logos' AND public.has_company_role(((storage.foldername(name))[1])::uuid, 'OWNER'));
CREATE POLICY "Owners delete brand logos" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'brand-logos' AND public.has_company_role(((storage.foldername(name))[1])::uuid, 'OWNER'));
ALTER FUNCTION public.log_audit_action() SET search_path = public;
SELECT cron.unschedule('cleanup-catalog-snapshots-daily');
SELECT cron.unschedule('weekly-catalog-snapshots');
SELECT cron.schedule('cleanup-catalog-snapshots-daily','15 3 * * *', $c$SELECT net.http_post(url := 'https://project--02dededf-4ace-49b4-b869-87e61686a36d.lovable.app/api/public/hooks/cleanup-snapshots', headers := '{"Content-Type":"application/json","x-cron-secret":"69a07508423775fce2cb554a4c53825c47de5f86c975b3f9c14ae33720bef01b"}'::jsonb, body := '{}'::jsonb)$c$);
SELECT cron.schedule('weekly-catalog-snapshots','0 2 * * 0', $c$SELECT net.http_post(url := 'https://project--02dededf-4ace-49b4-b869-87e61686a36d.lovable.app/api/public/hooks/weekly-snapshots', headers := '{"Content-Type":"application/json","x-cron-secret":"69a07508423775fce2cb554a4c53825c47de5f86c975b3f9c14ae33720bef01b"}'::jsonb, body := '{}'::jsonb)$c$);