ALTER TABLE public.products ADD COLUMN internal_code text NOT NULL DEFAULT '';
ALTER TABLE public.products DROP CONSTRAINT products_company_id_sku_key;
DROP INDEX IF EXISTS public.products_company_sku_unique;
ALTER TABLE public.products ADD CONSTRAINT products_company_identity_key UNIQUE NULLS NOT DISTINCT (company_id, sku, brand, internal_code);
CREATE INDEX products_company_sku_lookup_idx ON public.products (company_id, sku);
CREATE OR REPLACE VIEW public.visible_products WITH (security_invoker = true) AS
SELECT p.* FROM public.products p
WHERE p.hidden = false AND NOT EXISTS (
 SELECT 1 FROM public.brand_logos b WHERE b.company_id = p.company_id
 AND b.hidden_from_store = true
 AND public.brand_visibility_key(b.brand_name) = public.brand_visibility_key(p.brand)
);
GRANT SELECT ON public.visible_products TO anon, authenticated, service_role;