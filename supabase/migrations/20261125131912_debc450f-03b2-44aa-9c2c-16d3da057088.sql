DROP FUNCTION IF EXISTS public.company_image_uploads(uuid, timestamptz, timestamptz);
CREATE FUNCTION public.company_image_uploads(_company uuid, _from timestamptz, _to timestamptz)
RETURNS TABLE(user_id uuid, user_name text, entity_id uuid, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT DISTINCT ON (a.user_id, a.entity_id)
    a.user_id, COALESCE(NULLIF(p.name, ''), NULLIF(a.user_name, ''), 'Usuário'), a.entity_id, a.created_at
  FROM public.audit_log a LEFT JOIN public.profiles p ON p.id = a.user_id
  WHERE public.is_member_of(_company) AND a.company_id = _company
    AND a.user_id IS NOT NULL AND a.action = 'product.image.upload'
    AND a.created_at >= _from AND a.created_at < _to
  ORDER BY a.user_id, a.entity_id, a.created_at DESC, a.id DESC
$function$;
REVOKE ALL ON FUNCTION public.company_image_uploads(uuid, timestamptz, timestamptz) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.company_image_uploads(uuid, timestamptz, timestamptz) TO authenticated;