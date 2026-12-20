CREATE SCHEMA IF NOT EXISTS app_private;
GRANT USAGE ON SCHEMA app_private TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.store_access_granted(p_company_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, app_private
AS $$
  SELECT CASE
    WHEN public.b2b_store_access_mode(p_company_id) = 'approval' THEN
      COALESCE(public.has_role(auth.uid(), 'admin'), false)
      OR public.is_member_of(p_company_id)
      OR EXISTS (
        SELECT 1 FROM public.distributor_customers dc
        JOIN public.customer_profiles cp ON cp.id = dc.customer_id
        WHERE dc.company_id = p_company_id AND dc.status = 'approved'
          AND cp.user_id = auth.uid() AND COALESCE(cp.status, 'active') <> 'blocked'
      )
      OR EXISTS (
        SELECT 1 FROM public.distribuidor_lojistas dl
        WHERE dl.distribuidor_id = p_company_id AND dl.usuario_id = auth.uid()
          AND dl.status = 'aprovado'
          AND NOT EXISTS (SELECT 1 FROM public.customer_profiles cp
            WHERE cp.user_id = auth.uid() AND cp.status = 'blocked')
      )
    ELSE true
  END
$$;
REVOKE ALL ON FUNCTION app_private.store_access_granted(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.store_access_granted(uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.b2b_store_access_granted(p_company_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public, app_private
AS $$ SELECT app_private.store_access_granted(p_company_id) $$;
REVOKE ALL ON FUNCTION public.b2b_store_access_granted(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_store_access_granted(uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.image_upload_summary(
  _company uuid, _from timestamptz, _to timestamptz
)
RETURNS TABLE(user_name text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, app_private
AS $$
  WITH historico AS (
    SELECT a.*, row_number() OVER (PARTITION BY a.entity_id ORDER BY a.created_at, a.id) AS ordem
      FROM public.audit_log a
     WHERE a.company_id = _company AND a.action = 'product.image.upload'
       AND a.user_id IS NOT NULL AND a.entity_id IS NOT NULL
  )
  SELECT COALESCE(NULLIF(p.name, ''), NULLIF(h.user_name, ''), 'Usuário'), h.created_at
    FROM historico h LEFT JOIN public.profiles p ON p.id = h.user_id
   WHERE public.is_member_of(_company) AND h.ordem = 1
     AND COALESCE(h.metadata->>'had_previous_image', 'false') <> 'true'
     AND h.created_at >= _from AND h.created_at < _to
   ORDER BY h.created_at
$$;
REVOKE ALL ON FUNCTION app_private.image_upload_summary(uuid, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.image_upload_summary(uuid, timestamptz, timestamptz) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.company_image_upload_summary(
  _company uuid, _from timestamptz, _to timestamptz
)
RETURNS TABLE(user_name text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public, app_private
AS $$ SELECT * FROM app_private.image_upload_summary(_company, _from, _to) $$;
REVOKE ALL ON FUNCTION public.company_image_upload_summary(uuid, timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.company_image_upload_summary(uuid, timestamptz, timestamptz) TO authenticated, service_role;

DROP POLICY IF EXISTS "Authenticated read active companies" ON public.companies;
CREATE POLICY "Authenticated read active companies" ON public.companies
FOR SELECT TO authenticated USING (
  NOT COALESCE(access_blocked, false)
  OR public.is_member_of(id)
  OR COALESCE(public.has_role((select auth.uid()), 'admin'), false)
);