CREATE INDEX product_import_rows_target_idx ON public.product_import_rows(job_id,target_id) WHERE target_id IS NOT NULL;
CREATE UNIQUE INDEX product_import_rows_identity_idx ON public.product_import_rows(job_id,(payload->>'sku'),(payload->>'brand'),(coalesce(payload->>'internal_code',''))) NULLS NOT DISTINCT;
CREATE INDEX product_import_jobs_queue_idx ON public.product_import_jobs(updated_at,id) WHERE status IN ('queued','processing','deleting');
