-- Remove duplicates keeping the most recent record per (company_id, sku)
DELETE FROM public.products p
USING public.products q
WHERE p.company_id = q.company_id
  AND p.sku = q.sku
  AND p.ctid < q.ctid;

-- Add unique constraint required by upsert(onConflict: company_id,sku)
ALTER TABLE public.products
  ADD CONSTRAINT products_company_id_sku_key UNIQUE (company_id, sku);