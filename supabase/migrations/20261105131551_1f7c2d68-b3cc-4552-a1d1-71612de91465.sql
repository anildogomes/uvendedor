CREATE TABLE IF NOT EXISTS public.company_usage_daily (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  metric_date date NOT NULL,
  products_count integer NOT NULL DEFAULT 0,
  orders_count integer NOT NULL DEFAULT 0,
  quotes_count integer NOT NULL DEFAULT 0,
  customers_count integer NOT NULL DEFAULT 0,
  users_count integer NOT NULL DEFAULT 0,
  storage_files_count integer NOT NULL DEFAULT 0,
  storage_bytes bigint NOT NULL DEFAULT 0,
  storage_by_bucket jsonb NOT NULL DEFAULT '{}'::jsonb,
  database_bytes_estimated bigint NOT NULL DEFAULT 0,
  requests_count bigint,
  egress_bytes_estimated bigint,
  collection_status text NOT NULL DEFAULT 'ok' CHECK (collection_status IN ('ok','error')),
  collection_error text,
  collected_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT company_usage_daily_company_date_key UNIQUE (company_id, metric_date)
);
CREATE INDEX IF NOT EXISTS company_usage_daily_date_idx ON public.company_usage_daily(metric_date);

GRANT SELECT ON public.company_usage_daily TO authenticated;
GRANT ALL ON public.company_usage_daily TO service_role;
ALTER TABLE public.company_usage_daily ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER update_company_usage_daily_updated_at BEFORE UPDATE ON public.company_usage_daily
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Dono (OWNER) ou Gerente (is_manager) ativos da empresa, ou admin do SaaS.
CREATE OR REPLACE FUNCTION public.can_view_company_usage(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_role(auth.uid(), 'admin') OR EXISTS (
    SELECT 1 FROM public.memberships m
    WHERE m.user_id = auth.uid() AND m.company_id = _company AND m.status = 'ACTIVE'
      AND (m.role = 'OWNER' OR m.is_manager = true))
$$;
REVOKE ALL ON FUNCTION public.can_view_company_usage(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_company_usage(uuid) TO authenticated, service_role;

CREATE POLICY "Owners managers and admin read usage" ON public.company_usage_daily
FOR SELECT TO authenticated USING (public.can_view_company_usage(company_id));
-- Sem políticas de INSERT/UPDATE/DELETE: o navegador não grava métricas.

-- Storage por empresa: 1º segmento do caminho = company_id. Cada objeto conta uma única vez.
CREATE OR REPLACE FUNCTION public.usage_storage_by_company()
RETURNS TABLE(company_id uuid, bucket_id text, files_count bigint, total_bytes bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, storage AS $$
  SELECT c.id, o.bucket_id, count(*), coalesce(sum((o.metadata->>'size')::bigint),0)
  FROM storage.objects o JOIN public.companies c ON c.id::text = split_part(o.name,'/',1)
  GROUP BY c.id, o.bucket_id
$$;

-- Arquivos cujo caminho não começa com uma empresa existente (não atribuídos).
CREATE OR REPLACE FUNCTION public.usage_storage_orphans()
RETURNS TABLE(bucket_id text, path_prefix text, files_count bigint, total_bytes bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, storage AS $$
  SELECT o.bucket_id, split_part(o.name,'/',1), count(*), coalesce(sum((o.metadata->>'size')::bigint),0)
  FROM storage.objects o
  WHERE NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id::text = split_part(o.name,'/',1))
  GROUP BY 1,2
$$;

-- Contagens e tamanho estimado (pg_column_size das linhas) por empresa.
CREATE OR REPLACE FUNCTION public.usage_company_data(_company uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r jsonb; b bigint := 0; v bigint; t text;
BEGIN
  r := jsonb_build_object(
    'products', (SELECT count(*) FROM products WHERE company_id=_company),
    'orders',   (SELECT count(*) FROM orders WHERE company_id=_company),
    'quotes',   (SELECT count(*) FROM quotes WHERE company_id=_company),
    'customers',(SELECT count(*) FROM customers WHERE company_id=_company),
    'users',    (SELECT count(*) FROM memberships WHERE company_id=_company AND status='ACTIVE'));
  FOREACH t IN ARRAY ARRAY['products','orders','quotes','customers','customer_contacts','suppliers','brand_logos',
    'product_categories','price_lists','payment_rules','goals','sales_metrics','invites','memberships','product_demands',
    'service_interactions','storefront_sections','audit_log','product_audit_log','catalog_snapshots','catalog_restore_log',
    'product_import_jobs','product_conversions'] LOOP
    EXECUTE format('SELECT coalesce(sum(pg_column_size(x.*)),0) FROM public.%I x WHERE x.company_id=$1', t) INTO v USING _company;
    b := b + v;
  END LOOP;
  b := b + (SELECT coalesce(sum(pg_column_size(i.*)),0) FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.company_id=_company)
         + (SELECT coalesce(sum(pg_column_size(i.*)),0) FROM quote_items i JOIN quotes q ON q.id=i.quote_id WHERE q.company_id=_company)
         + (SELECT coalesce(sum(pg_column_size(p.*)),0) FROM member_permissions p JOIN memberships m ON m.id=p.membership_id WHERE m.company_id=_company)
         + (SELECT coalesce(sum(pg_column_size(x.*)),0) FROM product_import_rows x JOIN product_import_jobs j ON j.id=x.job_id WHERE j.company_id=_company)
         + (SELECT coalesce(sum(pg_column_size(x.*)),0) FROM product_import_backups x JOIN product_import_jobs j ON j.id=x.job_id WHERE j.company_id=_company);
  RETURN r || jsonb_build_object('database_bytes', b);
END $$;

-- Rotina idempotente: upsert por (empresa, dia); erro em uma empresa não interrompe as demais.
CREATE OR REPLACE FUNCTION public.collect_company_usage(_date date DEFAULT current_date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c record; d jsonb; s record; ok int := 0; failed int := 0;
BEGIN
  FOR c IN SELECT id FROM companies WHERE access_blocked = false LOOP
    BEGIN
      d := usage_company_data(c.id);
      SELECT coalesce(sum(files_count),0)::int f, coalesce(sum(total_bytes),0)::bigint by_,
             coalesce(jsonb_object_agg(bucket_id, jsonb_build_object('files',files_count,'bytes',total_bytes)) FILTER (WHERE bucket_id IS NOT NULL),'{}') j
        INTO s FROM usage_storage_by_company() u WHERE u.company_id = c.id;
      INSERT INTO company_usage_daily(company_id,metric_date,products_count,orders_count,quotes_count,customers_count,users_count,
        storage_files_count,storage_bytes,storage_by_bucket,database_bytes_estimated,collection_status,collection_error,collected_at)
      VALUES (c.id,_date,(d->>'products')::int,(d->>'orders')::int,(d->>'quotes')::int,(d->>'customers')::int,(d->>'users')::int,
        s.f,s.by_,s.j,(d->>'database_bytes')::bigint,'ok',NULL,now())
      ON CONFLICT (company_id,metric_date) DO UPDATE SET products_count=EXCLUDED.products_count,orders_count=EXCLUDED.orders_count,
        quotes_count=EXCLUDED.quotes_count,customers_count=EXCLUDED.customers_count,users_count=EXCLUDED.users_count,
        storage_files_count=EXCLUDED.storage_files_count,storage_bytes=EXCLUDED.storage_bytes,storage_by_bucket=EXCLUDED.storage_by_bucket,
        database_bytes_estimated=EXCLUDED.database_bytes_estimated,collection_status='ok',collection_error=NULL,collected_at=now();
      ok := ok + 1;
    EXCEPTION WHEN OTHERS THEN
      failed := failed + 1;
      INSERT INTO company_usage_daily(company_id,metric_date,collection_status,collection_error,collected_at)
      VALUES (c.id,_date,'error',SQLERRM,now())
      ON CONFLICT (company_id,metric_date) DO UPDATE SET collection_status='error',collection_error=EXCLUDED.collection_error,collected_at=now();
    END;
  END LOOP;
  RETURN jsonb_build_object('date',_date,'ok',ok,'failed',failed);
END $$;

REVOKE ALL ON FUNCTION public.usage_storage_by_company() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.usage_storage_orphans() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.usage_company_data(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.collect_company_usage(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.usage_storage_by_company() TO service_role;
GRANT EXECUTE ON FUNCTION public.usage_storage_orphans() TO service_role;
GRANT EXECUTE ON FUNCTION public.usage_company_data(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.collect_company_usage(date) TO service_role;

SELECT cron.schedule('collect-company-usage-daily', '0 6 * * *', $$SELECT public.collect_company_usage();$$);
SELECT public.collect_company_usage();