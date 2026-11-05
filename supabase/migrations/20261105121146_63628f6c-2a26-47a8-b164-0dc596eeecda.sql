CREATE OR REPLACE FUNCTION public.company_image_uploads(_company uuid, _from timestamptz, _to timestamptz)
RETURNS TABLE(user_id uuid, user_name text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.user_id, a.user_name, a.created_at FROM public.audit_log a
  WHERE public.is_member_of(_company) AND a.company_id = _company
    AND a.action = 'product.image.upload' AND a.created_at >= _from AND a.created_at < _to
  ORDER BY a.created_at LIMIT 50000
$$;
REVOKE ALL ON FUNCTION public.company_image_uploads(uuid, timestamptz, timestamptz) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.company_image_uploads(uuid, timestamptz, timestamptz) TO authenticated;