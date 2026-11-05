SELECT public.collect_company_usage();
SELECT json_build_object(
 'orphans_left',(SELECT count(*) FROM storage.objects o WHERE NOT EXISTS (SELECT 1 FROM companies c WHERE c.id::text=split_part(o.name,'/',1))),
 'others',(SELECT json_agg(x) FROM (SELECT bucket_id,count(*) n,sum((metadata->>'size')::bigint) b FROM storage.objects GROUP BY 1) x),
 'usage',(SELECT json_agg(json_build_object('c',c.name,'files',u.storage_files_count,'bytes',u.storage_bytes,'status',u.collection_status,'at',u.collected_at)) FROM company_usage_daily u JOIN companies c ON c.id=u.company_id WHERE u.metric_date=current_date),
 'rows',(SELECT count(*) FROM company_usage_daily)) r;