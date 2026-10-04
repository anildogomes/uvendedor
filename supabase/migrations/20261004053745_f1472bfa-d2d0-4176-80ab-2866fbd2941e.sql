CREATE OR REPLACE FUNCTION public.company_activity_summary(_company uuid, _from timestamptz, _to timestamptz)
RETURNS TABLE(user_id uuid, user_name text, images bigint, creates bigint, updates bigint, deletes bigint, total bigint, last_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.has_company_role(_company, 'OWNER') OR public.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT a.user_id,
    COALESCE(MAX(p.name), MAX(a.user_name), 'Usuário'),
    COUNT(*) FILTER (WHERE a.action = 'product.image.upload'),
    COUNT(*) FILTER (WHERE a.action IN ('INSERT','order.submit','product.demand.create')),
    COUNT(*) FILTER (WHERE a.action = 'UPDATE'),
    COUNT(*) FILTER (WHERE a.action = 'DELETE'),
    COUNT(*), MAX(a.created_at)
  FROM audit_log a LEFT JOIN profiles p ON p.id = a.user_id
  WHERE a.company_id = _company AND a.user_id IS NOT NULL
    AND a.created_at >= _from AND a.created_at < _to
  GROUP BY a.user_id;
END $$;

CREATE OR REPLACE FUNCTION public.company_activity_feed(_company uuid, _from timestamptz, _to timestamptz, _user uuid DEFAULT NULL, _only_images boolean DEFAULT false, _limit integer DEFAULT 200)
RETURNS TABLE(id uuid, user_id uuid, user_name text, action text, entity_type text, entity_name text, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.has_company_role(_company, 'OWNER') OR public.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT a.id, a.user_id, COALESCE(p.name, a.user_name, 'Usuário'), a.action, a.entity_type, a.entity_name, a.created_at
  FROM audit_log a LEFT JOIN profiles p ON p.id = a.user_id
  WHERE a.company_id = _company AND a.user_id IS NOT NULL
    AND a.created_at >= _from AND a.created_at < _to
    AND (_user IS NULL OR a.user_id = _user)
    AND (NOT _only_images OR a.action = 'product.image.upload')
  ORDER BY a.created_at DESC
  LIMIT LEAST(GREATEST(_limit, 1), 1000);
END $$;

REVOKE ALL ON FUNCTION public.company_activity_summary(uuid, timestamptz, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.company_activity_feed(uuid, timestamptz, timestamptz, uuid, boolean, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.company_activity_summary(uuid, timestamptz, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.company_activity_feed(uuid, timestamptz, timestamptz, uuid, boolean, integer) TO authenticated;

-- Retenção: registros de imagem ficam 90 dias; demais 7 dias.
CREATE OR REPLACE FUNCTION public.purge_old_audit_log()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE deleted_count integer;
BEGIN
  WITH deleted AS (
    DELETE FROM audit_log
    WHERE (action <> 'product.image.upload' AND created_at < now() - interval '7 days')
       OR (action = 'product.image.upload' AND created_at < now() - interval '90 days')
    RETURNING id
  ) SELECT count(*) INTO deleted_count FROM deleted;
  RETURN deleted_count;
END $$;