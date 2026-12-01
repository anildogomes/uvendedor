DROP POLICY IF EXISTS "Brand logos are publicly accessible" ON storage.objects;
DROP POLICY IF EXISTS "brand_logos_storage_public_read" ON storage.objects;
CREATE POLICY "Owners list own company brand logos"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'brand-logos'
  AND auth.uid() IS NOT NULL
  AND CASE
    WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN public.has_company_role(((storage.foldername(name))[1])::uuid, 'OWNER')
    ELSE false
  END
);

-- Regression tests run against actual RLS without adding or changing files.
DO $test$
DECLARE
  visible_count bigint;
BEGIN
  EXECUTE 'SET LOCAL ROLE anon';
  SELECT count(*) INTO visible_count FROM storage.objects WHERE bucket_id = 'brand-logos';
  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'Anonymous callers must not list brand logos';
  END IF;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000000', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000000","role":"authenticated"}', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT count(*) INTO visible_count FROM storage.objects WHERE bucket_id = 'brand-logos';
  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'Unrelated authenticated callers must not list brand logos';
  END IF;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
END
$test$;