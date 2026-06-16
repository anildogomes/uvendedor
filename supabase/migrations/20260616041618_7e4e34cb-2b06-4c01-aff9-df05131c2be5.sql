
-- 1) COMPANIES — hide sensitive columns from anonymous (store) visitors
REVOKE SELECT ON public.companies FROM anon;
GRANT SELECT (
  id, name, slug, whatsapp_number, logo_url, description,
  primary_color, accent_color, store_display_name,
  created_at, updated_at
) ON public.companies TO anon;

-- 2) MEMBERSHIPS — block OWNER self-insert escalation
CREATE OR REPLACE FUNCTION public.company_has_members(_company uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.memberships WHERE company_id = _company)
$$;

DROP POLICY IF EXISTS "Users insert own membership" ON public.memberships;
CREATE POLICY "Users insert own membership"
  ON public.memberships
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND (
      role <> 'OWNER'::membership_role
      OR NOT public.company_has_members(company_id)
    )
  );

-- 3) STORAGE product-images — restrict writes to company members
DROP POLICY IF EXISTS "product-images company members insert" ON storage.objects;
DROP POLICY IF EXISTS "product-images company members update" ON storage.objects;
DROP POLICY IF EXISTS "product-images company members delete" ON storage.objects;

CREATE POLICY "product-images company members insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'product-images'
    AND public.is_member_of( ((storage.foldername(name))[1])::uuid )
  );

CREATE POLICY "product-images company members update"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'product-images'
    AND public.is_member_of( ((storage.foldername(name))[1])::uuid )
  )
  WITH CHECK (
    bucket_id = 'product-images'
    AND public.is_member_of( ((storage.foldername(name))[1])::uuid )
  );

CREATE POLICY "product-images company members delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'product-images'
    AND public.is_member_of( ((storage.foldername(name))[1])::uuid )
  );
