-- lovable-cron-fallback-reviewed: SQL-only durable queue wakes on enqueue and unschedules after drain; browser-free processing every 10 seconds only while work exists.
CREATE TABLE public.product_import_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 created_by uuid NOT NULL, file_name text NOT NULL, status text NOT NULL DEFAULT 'uploading' CHECK(status IN ('uploading','ready','queued','processing','deleting','completed','failed','cancelled')),
 total integer NOT NULL CHECK(total>0), processed integer NOT NULL DEFAULT 0, created_count integer NOT NULL DEFAULT 0, updated_count integer NOT NULL DEFAULT 0, deleted_count integer NOT NULL DEFAULT 0,
 duplicate_count integer NOT NULL DEFAULT 0, invalid_count integer NOT NULL DEFAULT 0, delete_total integer NOT NULL DEFAULT 0,
 error_message text, started_at timestamptz, completed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
);
GRANT SELECT ON public.product_import_jobs TO authenticated;
GRANT ALL ON public.product_import_jobs TO service_role;
ALTER TABLE public.product_import_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY import_jobs_read ON public.product_import_jobs FOR SELECT TO authenticated USING(public.has_company_role(company_id,'OWNER') OR (created_by=auth.uid() AND public.is_member_of(company_id)));
CREATE INDEX product_import_jobs_company_date_idx ON public.product_import_jobs(company_id,created_at DESC);
CREATE UNIQUE INDEX product_import_one_active_company ON public.product_import_jobs(company_id) WHERE status IN ('queued','processing','deleting');
CREATE TABLE public.product_import_rows (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid NOT NULL REFERENCES public.product_import_jobs(id) ON DELETE CASCADE,
 row_number integer NOT NULL, payload jsonb NOT NULL, target_id uuid, processed boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
 UNIQUE(job_id,row_number)
);
GRANT ALL ON public.product_import_rows TO service_role;
ALTER TABLE public.product_import_rows ENABLE ROW LEVEL SECURITY;
CREATE INDEX product_import_rows_pending_idx ON public.product_import_rows(job_id,row_number) WHERE NOT processed;
CREATE TABLE public.product_import_backups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid NOT NULL REFERENCES public.product_import_jobs(id) ON DELETE CASCADE,
 product_id uuid NOT NULL, payload jsonb NOT NULL, delete_pending boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
 UNIQUE(job_id,product_id)
);
GRANT SELECT ON public.product_import_backups TO authenticated;
GRANT ALL ON public.product_import_backups TO service_role;
ALTER TABLE public.product_import_backups ENABLE ROW LEVEL SECURITY;
CREATE POLICY import_backups_read ON public.product_import_backups FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.product_import_jobs j WHERE j.id=job_id AND public.has_company_role(j.company_id,'OWNER')));
CREATE INDEX import_backups_pending_idx ON public.product_import_backups(job_id,product_id) WHERE delete_pending;
CREATE FUNCTION public.authorize_product_import(_company uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.memberships m WHERE m.user_id=auth.uid() AND m.company_id=_company AND m.status='ACTIVE' AND (m.role='OWNER' OR m.is_manager OR public.has_permission(m.id,'create_products'))) THEN RAISE EXCEPTION 'Sem permissão para importar produtos' USING ERRCODE='42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.authorize_product_import(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.authorize_product_import(uuid) TO authenticated,service_role;
CREATE FUNCTION public.begin_product_import(_company uuid,_file text,_total integer,_duplicates integer,_invalid integer) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE result uuid;
BEGIN
 PERFORM public.authorize_product_import(_company);
 IF _total<1 OR _total>1000000 OR length(_file)>255 OR _duplicates<0 OR _invalid<0 THEN RAISE EXCEPTION 'Dados de envio inválidos'; END IF;
 INSERT INTO public.product_import_jobs(company_id,created_by,file_name,total,duplicate_count,invalid_count) VALUES(_company,auth.uid(),_file,_total,_duplicates,_invalid) RETURNING id INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.begin_product_import(uuid,text,integer,integer,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.begin_product_import(uuid,text,integer,integer,integer) TO authenticated;
CREATE FUNCTION public.upload_product_import_rows(_job uuid,_offset integer,_rows jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.product_import_jobs; item jsonb;
BEGIN
 SELECT * INTO j FROM public.product_import_jobs WHERE id=_job FOR UPDATE;
 IF NOT FOUND OR j.created_by<>auth.uid() OR j.status<>'uploading' THEN RAISE EXCEPTION 'Envio indisponível'; END IF;
 PERFORM public.authorize_product_import(j.company_id);
 IF jsonb_typeof(_rows)<>'array' OR jsonb_array_length(_rows)>1000 OR _offset<0 OR _offset+jsonb_array_length(_rows)>j.total THEN RAISE EXCEPTION 'Lote inválido'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(_rows) LOOP
 IF coalesce(item->>'name','')='' OR coalesce(item->>'sku','')='' OR (item->>'price')::numeric<0 OR (item->>'stock')::integer<0 THEN RAISE EXCEPTION 'Produto inválido'; END IF;
 END LOOP;
 INSERT INTO public.product_import_rows(job_id,row_number,payload)
 SELECT _job,_offset+ordinality::integer,value - 'image_url' - 'company_id' - 'id' FROM jsonb_array_elements(_rows) WITH ORDINALITY
 ON CONFLICT(job_id,row_number) DO UPDATE SET payload=excluded.payload;
END $$;
REVOKE ALL ON FUNCTION public.upload_product_import_rows(uuid,integer,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.upload_product_import_rows(uuid,integer,jsonb) TO authenticated;
CREATE FUNCTION public.prepare_product_import(_job uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.product_import_jobs; updates integer; deletions integer;
BEGIN
 SELECT * INTO j FROM public.product_import_jobs WHERE id=_job FOR UPDATE;
 IF NOT FOUND OR j.created_by<>auth.uid() OR j.status NOT IN ('uploading','ready') THEN RAISE EXCEPTION 'Envio indisponível'; END IF;
 PERFORM public.authorize_product_import(j.company_id);
 IF (SELECT count(*) FROM public.product_import_rows WHERE job_id=_job)<>j.total THEN RAISE EXCEPTION 'Envio incompleto'; END IF;
 UPDATE public.product_import_rows r SET target_id=p.id FROM public.products p WHERE r.job_id=_job AND p.company_id=j.company_id AND p.sku=r.payload->>'sku' AND p.brand IS NOT DISTINCT FROM r.payload->>'brand' AND p.internal_code=coalesce(r.payload->>'internal_code','');
 -- Attach one coded row to a unique legacy product, but reserve exact identities first.
 WITH candidates AS (
 SELECT r.id,p.id product_id,row_number() OVER(PARTITION BY p.id ORDER BY r.row_number) rn
 FROM public.product_import_rows r JOIN public.products p ON p.company_id=j.company_id AND p.sku=r.payload->>'sku' AND p.brand IS NOT DISTINCT FROM r.payload->>'brand' AND p.internal_code=''
 WHERE r.job_id=_job AND r.target_id IS NULL AND coalesce(r.payload->>'internal_code','')<>'' AND NOT EXISTS(SELECT 1 FROM public.product_import_rows e WHERE e.job_id=_job AND e.target_id=p.id)
 ) UPDATE public.product_import_rows r SET target_id=c.product_id FROM candidates c WHERE c.rn=1 AND r.id=c.id;
 SELECT count(*) INTO updates FROM public.product_import_rows WHERE job_id=_job AND target_id IS NOT NULL;
 SELECT count(*) INTO deletions FROM public.products p WHERE p.company_id=j.company_id AND NOT EXISTS(SELECT 1 FROM public.product_import_rows r WHERE r.job_id=_job AND r.target_id=p.id);
 UPDATE public.product_import_jobs SET status='ready',delete_total=deletions,updated_at=now() WHERE id=_job;
 RETURN jsonb_build_object('updates',updates,'inserts',j.total-updates,'deletions',deletions,'total',j.total);
END $$;
REVOKE ALL ON FUNCTION public.prepare_product_import(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.prepare_product_import(uuid) TO authenticated;
CREATE FUNCTION public.enqueue_product_import(_job uuid,_confirmation text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.product_import_jobs;
BEGIN
 SELECT * INTO j FROM public.product_import_jobs WHERE id=_job FOR UPDATE;
 IF NOT FOUND OR j.created_by<>auth.uid() OR j.status<>'ready' THEN RAISE EXCEPTION 'Envio indisponível'; END IF;
 PERFORM public.authorize_product_import(j.company_id);
 IF j.delete_total>0 AND upper(btrim(_confirmation))<>'EXCLUIR' THEN RAISE EXCEPTION 'Confirme a exclusão digitando EXCLUIR'; END IF;
 IF j.delete_total>0 AND NOT public.has_company_role(j.company_id,'OWNER') AND NOT EXISTS(SELECT 1 FROM public.memberships WHERE company_id=j.company_id AND user_id=auth.uid() AND status='ACTIVE' AND is_manager) THEN RAISE EXCEPTION 'Somente gestores podem excluir produtos ausentes'; END IF;
 UPDATE public.product_import_jobs SET status='queued',updated_at=now() WHERE id=_job;
 PERFORM cron.schedule('product-import-worker','10 seconds','SELECT public.process_product_import_queue();');
END $$;
REVOKE ALL ON FUNCTION public.enqueue_product_import(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.enqueue_product_import(uuid,text) TO authenticated;
CREATE FUNCTION public.process_product_import_queue() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.product_import_jobs; ids uuid[]; n integer; inserted integer; changed integer;
BEGIN
 IF NOT pg_try_advisory_xact_lock(187632410) THEN RETURN; END IF;
 SELECT * INTO j FROM public.product_import_jobs WHERE status IN ('queued','processing','deleting') ORDER BY updated_at,id LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname='product-import-worker'; RETURN;
 END IF;
 BEGIN
 PERFORM set_config('request.jwt.claim.sub',j.created_by::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',j.created_by,'role','authenticated')::text,true);
 PERFORM public.authorize_product_import(j.company_id);
 IF j.status='queued' THEN
  INSERT INTO public.product_import_backups(job_id,product_id,payload,delete_pending)
  SELECT j.id,p.id,to_jsonb(p),NOT EXISTS(SELECT 1 FROM public.product_import_rows r WHERE r.job_id=j.id AND r.target_id=p.id) FROM public.products p WHERE p.company_id=j.company_id;
  UPDATE public.product_import_jobs SET status='processing',started_at=now(),updated_at=now() WHERE id=j.id;
 END IF;
 IF j.status<>'deleting' THEN
 SELECT array_agg(id) INTO ids FROM (SELECT id FROM public.product_import_rows WHERE job_id=j.id AND NOT processed ORDER BY row_number LIMIT 1000) s;
 IF ids IS NOT NULL THEN
  INSERT INTO public.product_import_backups(job_id,product_id,payload) SELECT j.id,p.id,to_jsonb(p) FROM public.products p JOIN public.product_import_rows r ON r.target_id=p.id WHERE r.id=ANY(ids) AND p.company_id=j.company_id ON CONFLICT(job_id,product_id) DO NOTHING;
  UPDATE public.products p SET name=r.payload->>'name',sku=r.payload->>'sku',brand=r.payload->>'brand',internal_code=coalesce(r.payload->>'internal_code',''),price=(r.payload->>'price')::numeric,stock=(r.payload->>'stock')::integer,cost_price=CASE WHEN r.payload ? 'cost_price' THEN (r.payload->>'cost_price')::numeric ELSE p.cost_price END
  FROM public.product_import_rows r WHERE r.id=ANY(ids) AND r.target_id=p.id AND p.company_id=j.company_id;
  GET DIAGNOSTICS changed=ROW_COUNT;
  IF changed<>(SELECT count(*) FROM public.product_import_rows WHERE id=ANY(ids) AND target_id IS NOT NULL) THEN RAISE EXCEPTION 'Catálogo alterado durante o envio. Exclusões não executadas.'; END IF;
  INSERT INTO public.products(company_id,name,sku,brand,internal_code,price,stock,cost_price)
  SELECT j.company_id,payload->>'name',payload->>'sku',payload->>'brand',coalesce(payload->>'internal_code',''),(payload->>'price')::numeric,(payload->>'stock')::integer,(payload->>'cost_price')::numeric FROM public.product_import_rows WHERE id=ANY(ids) AND target_id IS NULL;
  GET DIAGNOSTICS inserted=ROW_COUNT;
  UPDATE public.product_import_rows SET processed=true,updated_at=now() WHERE id=ANY(ids);
  UPDATE public.product_import_jobs SET processed=processed+array_length(ids,1),created_count=created_count+inserted,updated_count=updated_count+changed,updated_at=now() WHERE id=j.id;
 ELSE
  UPDATE public.product_import_jobs SET status='deleting',updated_at=now() WHERE id=j.id;
 END IF;
 ELSE
 SELECT array_agg(product_id) INTO ids FROM (SELECT product_id FROM public.product_import_backups WHERE job_id=j.id AND delete_pending ORDER BY product_id LIMIT 200) s;
 IF ids IS NOT NULL THEN
  DELETE FROM public.products p WHERE p.company_id=j.company_id AND p.id=ANY(ids);
  GET DIAGNOSTICS n=ROW_COUNT;
  UPDATE public.product_import_backups SET delete_pending=false,updated_at=now() WHERE job_id=j.id AND product_id=ANY(ids);
  UPDATE public.product_import_jobs SET deleted_count=deleted_count+n,updated_at=now() WHERE id=j.id;
 ELSE
  UPDATE public.product_import_jobs SET status='completed',completed_at=now(),updated_at=now() WHERE id=j.id;
  DELETE FROM public.product_import_rows WHERE job_id=j.id;
 END IF;
 END IF;
 EXCEPTION WHEN OTHERS THEN
  UPDATE public.product_import_jobs SET status='failed',error_message=SQLERRM,completed_at=now(),updated_at=now() WHERE id=j.id;
 END;
 IF NOT EXISTS(SELECT 1 FROM public.product_import_jobs WHERE status IN ('queued','processing','deleting')) THEN PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname='product-import-worker'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.process_product_import_queue() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.process_product_import_queue() TO service_role;
