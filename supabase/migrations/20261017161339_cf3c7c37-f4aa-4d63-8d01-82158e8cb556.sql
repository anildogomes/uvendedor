CREATE OR REPLACE FUNCTION public.brand_visibility_key(value text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public
AS $$ SELECT lower(translate(regexp_replace(btrim(coalesce(value, '')), '[[:space:]]+', ' ', 'g'), 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ', 'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')) $$;
GRANT EXECUTE ON FUNCTION public.brand_visibility_key(text) TO anon, authenticated, service_role;
CREATE INDEX IF NOT EXISTS brand_logos_visibility_idx ON public.brand_logos (company_id, public.brand_visibility_key(brand_name)) WHERE hidden_from_store = true;
CREATE OR REPLACE VIEW public.visible_products WITH (security_invoker = true) AS
SELECT p.* FROM public.products p
WHERE p.hidden = false AND NOT EXISTS (
 SELECT 1 FROM public.brand_logos b WHERE b.company_id = p.company_id
 AND b.hidden_from_store = true
 AND public.brand_visibility_key(b.brand_name) = public.brand_visibility_key(p.brand)
);
GRANT SELECT ON public.visible_products TO anon, authenticated, service_role;
COMMENT ON VIEW public.visible_products IS 'Discovery catalog only: excludes individual and company-scoped brand hiding without changing products or historical records.';