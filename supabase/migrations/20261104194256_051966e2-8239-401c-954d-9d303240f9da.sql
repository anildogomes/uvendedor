DO $change$
DECLARE definition text;
BEGIN
 SELECT pg_get_functiondef('app_private.prepare_product_import(uuid)'::regprocedure) INTO definition;
 definition := replace(definition,'FROM public.products p WHERE p.company_id=j.company_id;
 UPDATE public.product_import_jobs SET status=''ready''', 'FROM public.products p WHERE p.company_id=j.company_id AND NOT EXISTS(SELECT 1 FROM public.product_import_rows r WHERE r.job_id=_job AND r.target_id=p.id);
 UPDATE public.product_import_jobs SET status=''ready''');
 EXECUTE definition;
 SELECT pg_get_functiondef('public.process_product_import_queue()'::regprocedure) INTO definition;
 definition := replace(definition,'  INSERT INTO public.product_import_backups(job_id,product_id,payload,delete_pending)
  SELECT j.id,p.id,to_jsonb(p),NOT EXISTS(SELECT 1 FROM public.product_import_rows r WHERE r.job_id=j.id AND r.target_id=p.id) FROM public.products p WHERE p.company_id=j.company_id ON CONFLICT(job_id,product_id) DO NOTHING;', '  -- Deletion candidates were bound to the confirmed preview; updates are backed up per batch.');
 EXECUTE definition;
END $change$;
CREATE FUNCTION app_private.cancel_product_import(_job uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.product_import_jobs;
BEGIN
 SELECT * INTO j FROM public.product_import_jobs WHERE id=_job FOR UPDATE;
 IF NOT FOUND OR (j.created_by<>auth.uid() AND NOT public.has_company_role(j.company_id,'OWNER')) THEN RAISE EXCEPTION 'Sem acesso ao envio'; END IF;
 IF j.status NOT IN ('uploading','ready','queued') THEN RAISE EXCEPTION 'Processamento já iniciado'; END IF;
 PERFORM public.authorize_product_import(j.company_id);
 UPDATE public.product_import_jobs SET status='cancelled',completed_at=now(),updated_at=now() WHERE id=_job;
 DELETE FROM public.product_import_rows WHERE job_id=_job;
 DELETE FROM public.product_import_backups WHERE job_id=_job;
END $$;
REVOKE ALL ON FUNCTION app_private.cancel_product_import(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION app_private.cancel_product_import(uuid) TO authenticated;
CREATE FUNCTION public.cancel_product_import(_job uuid) RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path=public AS $$ SELECT app_private.cancel_product_import(_job) $$;
REVOKE ALL ON FUNCTION public.cancel_product_import(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cancel_product_import(uuid) TO authenticated;