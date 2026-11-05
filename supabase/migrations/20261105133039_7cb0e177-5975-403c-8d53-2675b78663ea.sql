CREATE TABLE public.usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  packet_id text NOT NULL UNIQUE,
  client_key text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  channel text NOT NULL CHECK (channel IN ('server','browser','images')),
  method text NOT NULL CHECK (method IN ('exact','estimated')),
  source text NOT NULL CHECK (source IN ('admin','store','import','auth','other','server')),
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  company_hint text,
  requests integer NOT NULL DEFAULT 0 CHECK (requests >= 0),
  bytes_sent bigint NOT NULL DEFAULT 0 CHECK (bytes_sent >= 0),
  bytes_received bigint NOT NULL DEFAULT 0 CHECK (bytes_received >= 0),
  image_views integer NOT NULL DEFAULT 0 CHECK (image_views >= 0),
  image_bytes bigint NOT NULL DEFAULT 0 CHECK (image_bytes >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX usage_events_occurred_idx ON public.usage_events(occurred_at);
CREATE INDEX usage_events_company_idx ON public.usage_events(company_id, occurred_at);
CREATE INDEX usage_events_client_idx ON public.usage_events(client_key, occurred_at);
GRANT ALL ON public.usage_events TO service_role;
ALTER TABLE public.usage_events ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.usage_rejected_packets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_key text,
  reason text NOT NULL,
  source text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX usage_rejected_client_idx ON public.usage_rejected_packets(client_key, created_at);
GRANT ALL ON public.usage_rejected_packets TO service_role;
ALTER TABLE public.usage_rejected_packets ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.usage_unattributed_daily (
  metric_date date PRIMARY KEY,
  server_requests bigint NOT NULL DEFAULT 0,
  server_egress_bytes bigint NOT NULL DEFAULT 0,
  browser_requests bigint NOT NULL DEFAULT 0,
  browser_egress_bytes_estimated bigint NOT NULL DEFAULT 0,
  image_views bigint NOT NULL DEFAULT 0,
  image_egress_bytes_estimated bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.usage_unattributed_daily TO authenticated;
GRANT ALL ON public.usage_unattributed_daily TO service_role;
ALTER TABLE public.usage_unattributed_daily ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admin reads unattributed usage" ON public.usage_unattributed_daily
FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

ALTER TABLE public.company_usage_daily
  ADD COLUMN server_requests bigint NOT NULL DEFAULT 0,
  ADD COLUMN server_egress_bytes bigint NOT NULL DEFAULT 0,
  ADD COLUMN server_ingress_bytes bigint NOT NULL DEFAULT 0,
  ADD COLUMN browser_requests bigint NOT NULL DEFAULT 0,
  ADD COLUMN browser_egress_bytes_estimated bigint NOT NULL DEFAULT 0,
  ADD COLUMN browser_ingress_bytes_estimated bigint NOT NULL DEFAULT 0,
  ADD COLUMN image_views bigint NOT NULL DEFAULT 0,
  ADD COLUMN image_egress_bytes_estimated bigint NOT NULL DEFAULT 0,
  ADD COLUMN traffic_consolidated_at timestamptz;

-- Tamanho real dos arquivos (caminho "bucket/nome"), usado para estimar imagens.
CREATE OR REPLACE FUNCTION public.usage_object_sizes(_paths text[])
RETURNS TABLE(path text, size bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, storage AS $$
  SELECT o.bucket_id||'/'||o.name, (o.metadata->>'size')::bigint
  FROM storage.objects o WHERE o.bucket_id||'/'||o.name = ANY(_paths[1:300])
$$;

-- Recalcula o tráfego de um dia a partir dos registros brutos (idempotente).
CREATE OR REPLACE FUNCTION public.consolidate_company_traffic(_date date DEFAULT current_date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  CREATE TEMP TABLE _agg ON COMMIT DROP AS
  SELECT coalesce(e.company_id, c1.id, c2.id) cid,
    sum(requests) FILTER (WHERE channel='server') sr, sum(bytes_sent) FILTER (WHERE channel='server') se, sum(bytes_received) FILTER (WHERE channel='server') si,
    sum(requests) FILTER (WHERE channel='browser') br, sum(bytes_received) FILTER (WHERE channel='browser') be, sum(bytes_sent) FILTER (WHERE channel='browser') bi,
    sum(image_views) iv, sum(image_bytes) ib
  FROM usage_events e
  LEFT JOIN companies c1 ON e.company_id IS NULL AND c1.id::text = e.company_hint
  LEFT JOIN companies c2 ON e.company_id IS NULL AND c1.id IS NULL AND c2.slug = e.company_hint
  WHERE e.occurred_at >= _date AND e.occurred_at < _date + 1
  GROUP BY 1;

  INSERT INTO company_usage_daily(company_id, metric_date)
  SELECT cid, _date FROM _agg WHERE cid IS NOT NULL ON CONFLICT (company_id, metric_date) DO NOTHING;

  UPDATE company_usage_daily d SET
    server_requests = coalesce(a.sr,0), server_egress_bytes = coalesce(a.se,0), server_ingress_bytes = coalesce(a.si,0),
    browser_requests = coalesce(a.br,0), browser_egress_bytes_estimated = coalesce(a.be,0), browser_ingress_bytes_estimated = coalesce(a.bi,0),
    image_views = coalesce(a.iv,0), image_egress_bytes_estimated = coalesce(a.ib,0),
    requests_count = coalesce(a.sr,0) + coalesce(a.br,0),
    egress_bytes_estimated = coalesce(a.se,0) + coalesce(a.be,0) + coalesce(a.ib,0),
    traffic_consolidated_at = now()
  FROM (SELECT d2.id did, a.* FROM company_usage_daily d2 LEFT JOIN _agg a ON a.cid = d2.company_id WHERE d2.metric_date = _date) a
  WHERE d.id = a.did;
  GET DIAGNOSTICS n = ROW_COUNT;

  INSERT INTO usage_unattributed_daily AS u (metric_date, server_requests, server_egress_bytes, browser_requests, browser_egress_bytes_estimated, image_views, image_egress_bytes_estimated)
  SELECT _date, coalesce(sum(sr),0), coalesce(sum(se),0), coalesce(sum(br),0), coalesce(sum(be),0), coalesce(sum(iv),0), coalesce(sum(ib),0) FROM _agg WHERE cid IS NULL
  ON CONFLICT (metric_date) DO UPDATE SET server_requests=EXCLUDED.server_requests, server_egress_bytes=EXCLUDED.server_egress_bytes,
    browser_requests=EXCLUDED.browser_requests, browser_egress_bytes_estimated=EXCLUDED.browser_egress_bytes_estimated,
    image_views=EXCLUDED.image_views, image_egress_bytes_estimated=EXCLUDED.image_egress_bytes_estimated, updated_at=now();
  RETURN jsonb_build_object('date', _date, 'company_rows', n);
END $$;

CREATE OR REPLACE FUNCTION public.usage_traffic_daily_job()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM consolidate_company_traffic(current_date - 1);
  PERFORM consolidate_company_traffic(current_date);
  DELETE FROM usage_events WHERE occurred_at < now() - interval '90 days';
  DELETE FROM usage_rejected_packets WHERE created_at < now() - interval '30 days';
END $$;

REVOKE ALL ON FUNCTION public.usage_object_sizes(text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.consolidate_company_traffic(date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.usage_traffic_daily_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.usage_object_sizes(text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.consolidate_company_traffic(date) TO service_role;
GRANT EXECUTE ON FUNCTION public.usage_traffic_daily_job() TO service_role;

SELECT cron.schedule('consolidate-company-traffic-daily', '15 6 * * *', $$SELECT public.usage_traffic_daily_job();$$);