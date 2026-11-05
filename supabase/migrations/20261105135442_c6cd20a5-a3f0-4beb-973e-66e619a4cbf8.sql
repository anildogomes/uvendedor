CREATE OR REPLACE FUNCTION public.consolidate_company_traffic(_date date DEFAULT current_date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  DROP TABLE IF EXISTS _agg;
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
  DROP TABLE IF EXISTS _agg;
  RETURN jsonb_build_object('date', _date, 'company_rows', n);
END $$;

SELECT public.usage_traffic_daily_job();
SELECT public.consolidate_company_traffic(current_date);
SELECT json_build_object(
 'companies',(SELECT json_agg(json_build_object('c',c.name,'browser_req',d.browser_requests,'server_req',d.server_requests,'img_views',d.image_views,'img_bytes',d.image_egress_bytes_estimated,'requests_count',d.requests_count,'egress',d.egress_bytes_estimated,'products',d.products_count,'storage',d.storage_bytes)) FROM company_usage_daily d JOIN companies c ON c.id=d.company_id WHERE d.metric_date=current_date),
 'rows_today',(SELECT count(*) FROM company_usage_daily WHERE metric_date=current_date),
 'unattributed',(SELECT row_to_json(u) FROM usage_unattributed_daily u WHERE metric_date=current_date),
 'events',(SELECT count(*) FROM usage_events),
 'rejected',(SELECT json_object_agg(reason,n) FROM (SELECT reason,count(*) n FROM usage_rejected_packets GROUP BY 1) r)) r;