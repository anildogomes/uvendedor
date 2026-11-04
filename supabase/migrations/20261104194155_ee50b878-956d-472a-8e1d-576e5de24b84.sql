DO $change$
DECLARE definition text;
BEGIN
 SELECT pg_get_functiondef('app_private.prepare_product_import(uuid)'::regprocedure) INTO definition;
 definition := replace(definition,' UPDATE public.product_import_jobs SET status=''ready''', ' DELETE FROM public.product_import_backups WHERE job_id=_job;
 INSERT INTO public.product_import_backups(job_id,product_id,payload,delete_pending)
 SELECT _job,p.id,to_jsonb(p),NOT EXISTS(SELECT 1 FROM public.product_import_rows r WHERE r.job_id=_job AND r.target_id=p.id) FROM public.products p WHERE p.company_id=j.company_id;
 UPDATE public.product_import_jobs SET status=''ready''');
 EXECUTE definition;
 SELECT pg_get_functiondef('public.process_product_import_queue()'::regprocedure) INTO definition;
 definition := replace(definition,'FROM public.products p WHERE p.company_id=j.company_id;', 'FROM public.products p WHERE p.company_id=j.company_id ON CONFLICT(job_id,product_id) DO NOTHING;');
 definition := replace(definition,'DELETE FROM public.products p WHERE p.company_id=j.company_id AND p.id=ANY(ids);', 'DELETE FROM public.products p USING public.product_import_backups b WHERE p.company_id=j.company_id AND p.id=ANY(ids) AND b.job_id=j.id AND b.product_id=p.id AND b.delete_pending AND to_jsonb(p)=b.payload;');
 EXECUTE definition;
 SELECT pg_get_functiondef('app_private.enqueue_product_import(uuid,text)'::regprocedure) INTO definition;
 definition := replace(definition,' SELECT * INTO j', ' PERFORM pg_advisory_xact_lock(187632410);
 SELECT * INTO j');
 EXECUTE definition;
 SELECT pg_get_functiondef('app_private.upload_product_import_rows(uuid,integer,jsonb)'::regprocedure) INTO definition;
 definition := replace(definition,' IF coalesce(item->>''name'','''')=''''', ' IF jsonb_typeof(item)<>''object'' OR jsonb_typeof(item->''name'')<>''string'' OR jsonb_typeof(item->''sku'')<>''string'' OR length(item->>''name'')>500 OR length(item->>''sku'')>200 OR length(coalesce(item->>''brand'',''''))>200 OR length(coalesce(item->>''internal_code'',''''))>200 OR jsonb_typeof(item->''price'') IS DISTINCT FROM ''number'' OR (item ? ''cost_price'' AND (jsonb_typeof(item->''cost_price'')<>''number'' OR (item->>''cost_price'')::numeric<0)) OR (item->>''price'') IN (''NaN'',''Infinity'',''-Infinity'') THEN RAISE EXCEPTION ''Produto inválido''; END IF;
 IF coalesce(item->>''name'','''')=''''');
 EXECUTE definition;
END $change$;