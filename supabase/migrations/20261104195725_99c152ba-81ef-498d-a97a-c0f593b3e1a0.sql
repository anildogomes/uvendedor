UPDATE public.products SET internal_code = '' WHERE internal_code IS NULL;
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_company_id_sku_key;
DROP INDEX IF EXISTS public.products_company_sku_unique;
CREATE UNIQUE INDEX IF NOT EXISTS products_company_identity_unique
  ON public.products (company_id, sku, brand, internal_code) NULLS NOT DISTINCT;