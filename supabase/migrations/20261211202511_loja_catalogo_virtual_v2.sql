CREATE OR REPLACE FUNCTION public.loja_catalogo_publico(p_empresa_id uuid DEFAULT NULL)
RETURNS TABLE (
  id                  uuid,
  company_id          uuid,
  name                text,
  brand               text,
  category            text,
  description         text,
  sku                 text,
  stock               numeric,
  price               numeric,
  image_url           text,
  image_thumbnail_url text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT p.id,
         p.company_id,
         p.name,
         p.brand,
         p.category,
         p.description,
         p.sku,
         p.stock::numeric,
         CASE
           WHEN public.loja_precos_publicos(p.company_id) THEN p.price::numeric
           ELSE NULL
         END,
         p.image_url,
         p.image_thumbnail_url
    FROM public.products p
    JOIN public.companies c ON c.id = p.company_id
   WHERE p.hidden = false
     AND COALESCE(c.store_enabled, true) = true
     AND COALESCE(c.access_blocked, false) = false
     AND (p_empresa_id IS NULL OR p.company_id = p_empresa_id)
     AND NOT EXISTS (
           SELECT 1
             FROM public.brand_logos b
            WHERE b.company_id = p.company_id
              AND b.hidden_from_store = true
              AND public.brand_visibility_key(b.brand_name) = public.brand_visibility_key(p.brand)
          )
   ORDER BY p.sku NULLS LAST, p.name;
END $$;

COMMENT ON FUNCTION public.loja_catalogo_publico(uuid) IS
  'Catalogo publico da loja: preco mascarado (NULL) quando a loja nao publica precos ou quando a visibilidade e''privada'' e o visitante nao tem acesso aprovado. Marcas ocultas da loja nao aparecem.';

REVOKE ALL ON FUNCTION public.loja_catalogo_publico(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_catalogo_publico(uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE VIEW public.store_catalog_public WITH (security_invoker = true) AS
SELECT f.id,
       f.company_id,
       f.name,
       f.brand,
       f.category,
       f.description,
       f.sku,
       f.stock::integer AS stock,
       f.price,
       f.image_url,
       f.image_thumbnail_url
  FROM public.loja_catalogo_publico(NULL) AS f;

COMMENT ON VIEW public.store_catalog_public IS
  'Catalogo publico por loja (preco mascarado no banco).';

GRANT SELECT ON public.store_catalog_public TO anon, authenticated;
GRANT ALL ON public.store_catalog_public TO service_role;

CREATE OR REPLACE FUNCTION public.store_catalog_facets(_company uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'brands', COALESCE((SELECT jsonb_agg(x.b) FROM (
        SELECT DISTINCT f.brand AS b
          FROM public.loja_catalogo_publico(_company) f
         WHERE NULLIF(btrim(f.brand), '') IS NOT NULL) x), '[]'::jsonb),
    'categories', COALESCE((SELECT jsonb_agg(y.c) FROM (
        SELECT DISTINCT f.category AS c
          FROM public.loja_catalogo_publico(_company) f
         WHERE NULLIF(btrim(f.category), '') IS NOT NULL) y), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.store_catalog_facets(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.store_catalog_facets(uuid) TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.store_catalog_facets(uuid) IS
  'Marcas e categorias do catalogo publico da loja (agregacao no banco).';
