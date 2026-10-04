CREATE OR REPLACE FUNCTION public.company_activity_summary_filtered(_company uuid, _from timestamptz, _to timestamptz, _user uuid DEFAULT NULL, _action text DEFAULT NULL)
RETURNS TABLE(user_id uuid, user_name text, images bigint, creates bigint, updates bigint, deletes bigint, total bigint, last_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.has_company_role(_company, 'OWNER') OR public.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF _action IS NOT NULL AND _action NOT IN ('images', 'creates', 'updates', 'deletes', 'other') THEN
    RAISE EXCEPTION 'invalid action filter' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT a.user_id,
    COALESCE(MAX(p.name), MAX(a.user_name), 'Usuário'),
    COUNT(*) FILTER (WHERE a.action = 'product.image.upload'),
    COUNT(*) FILTER (WHERE a.action IN ('INSERT','order.submit','product.demand.create')),
    COUNT(*) FILTER (WHERE a.action = 'UPDATE'),
    COUNT(*) FILTER (WHERE a.action = 'DELETE'),
    COUNT(*), MAX(a.created_at)
  FROM public.audit_log a LEFT JOIN public.profiles p ON p.id = a.user_id
  WHERE a.company_id = _company AND a.user_id IS NOT NULL
    AND a.created_at >= _from AND a.created_at < _to
    AND (_user IS NULL OR a.user_id = _user)
    AND (_action IS NULL
      OR (_action = 'images' AND a.action = 'product.image.upload')
      OR (_action = 'creates' AND a.action IN ('INSERT','order.submit','product.demand.create'))
      OR (_action = 'updates' AND a.action = 'UPDATE')
      OR (_action = 'deletes' AND a.action = 'DELETE')
      OR (_action = 'other' AND a.action NOT IN ('product.image.upload','INSERT','order.submit','product.demand.create','UPDATE','DELETE')))
  GROUP BY a.user_id;
END $$;

CREATE OR REPLACE FUNCTION public.company_activity_feed_filtered(_company uuid, _from timestamptz, _to timestamptz, _user uuid DEFAULT NULL, _action text DEFAULT NULL, _limit integer DEFAULT 300)
RETURNS TABLE(id uuid, user_id uuid, user_name text, action text, entity_type text, entity_name text, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.has_company_role(_company, 'OWNER') OR public.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF _action IS NOT NULL AND _action NOT IN ('images', 'creates', 'updates', 'deletes', 'other') THEN
    RAISE EXCEPTION 'invalid action filter' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT a.id, a.user_id, COALESCE(p.name, a.user_name, 'Usuário'), a.action, a.entity_type, a.entity_name, a.created_at
  FROM public.audit_log a LEFT JOIN public.profiles p ON p.id = a.user_id
  WHERE a.company_id = _company AND a.user_id IS NOT NULL
    AND a.created_at >= _from AND a.created_at < _to
    AND (_user IS NULL OR a.user_id = _user)
    AND (_action IS NULL
      OR (_action = 'images' AND a.action = 'product.image.upload')
      OR (_action = 'creates' AND a.action IN ('INSERT','order.submit','product.demand.create'))
      OR (_action = 'updates' AND a.action = 'UPDATE')
      OR (_action = 'deletes' AND a.action = 'DELETE')
      OR (_action = 'other' AND a.action NOT IN ('product.image.upload','INSERT','order.submit','product.demand.create','UPDATE','DELETE')))
  ORDER BY a.created_at DESC
  LIMIT LEAST(GREATEST(_limit, 1), 1000);
END $$;

REVOKE ALL ON FUNCTION public.company_activity_summary_filtered(uuid, timestamptz, timestamptz, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.company_activity_feed_filtered(uuid, timestamptz, timestamptz, uuid, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.company_activity_summary_filtered(uuid, timestamptz, timestamptz, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.company_activity_feed_filtered(uuid, timestamptz, timestamptz, uuid, text, integer) TO authenticated;