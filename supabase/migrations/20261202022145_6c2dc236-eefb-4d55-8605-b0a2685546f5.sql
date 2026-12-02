CREATE INDEX IF NOT EXISTS audit_log_company_action_created_idx ON public.audit_log (company_id, action, created_at DESC);
CREATE INDEX IF NOT EXISTS products_company_brand_idx ON public.products (company_id, brand);

-- Aggregations run in the database with the caller's own permissions (security invoker),
-- so RLS and column grants keep applying exactly as on direct reads.
CREATE OR REPLACE FUNCTION public.company_image_coverage(_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('brand', s.brand, 'total', s.total, 'with_image', s.with_image)), '[]'::jsonb)
  FROM (
    SELECT vp.brand, count(*) AS total,
           count(*) FILTER (WHERE NULLIF(btrim(vp.image_url), '') IS NOT NULL) AS with_image
    FROM public.visible_products vp
    WHERE vp.company_id = _company
    GROUP BY vp.brand
  ) s
$$;

CREATE OR REPLACE FUNCTION public.company_catalog_facets(_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'brands', COALESCE((SELECT jsonb_agg(b) FROM (
        SELECT DISTINCT vp.brand AS b FROM public.visible_products vp
        WHERE vp.company_id = _company AND NULLIF(btrim(vp.brand), '') IS NOT NULL) x), '[]'::jsonb),
    'categories', COALESCE((SELECT jsonb_agg(c) FROM (
        SELECT DISTINCT vp.category AS c FROM public.visible_products vp
        WHERE vp.company_id = _company AND NULLIF(btrim(vp.category), '') IS NOT NULL) y), '[]'::jsonb)
  )
$$;

-- Distinct brands among the products matching every word of the search term
-- (same descriptive fields as the Dashboard discovery search).
CREATE OR REPLACE FUNCTION public.company_search_brands(_company uuid, _term text DEFAULT '')
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(s.b), '[]'::jsonb) FROM (
    SELECT DISTINCT vp.brand AS b FROM public.visible_products vp
    WHERE btrim(COALESCE(_term, '')) = ''
      AND vp.company_id = _company AND NULLIF(btrim(vp.brand), '') IS NOT NULL
    UNION
    SELECT DISTINCT p.brand FROM public.crm_categorized_products p
    WHERE btrim(COALESCE(_term, '')) <> ''
      AND p.company_id = _company AND NULLIF(btrim(p.brand), '') IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM unnest(regexp_split_to_array(btrim(_term), '\s+')) AS t(tok)
        WHERE t.tok <> '' AND NOT (
          p.name ILIKE '%' || t.tok || '%' OR p.sku ILIKE '%' || t.tok || '%'
          OR p.brand ILIKE '%' || t.tok || '%' OR p.category ILIKE '%' || t.tok || '%'
          OR p.category_names ILIKE '%' || t.tok || '%' OR p.description ILIKE '%' || t.tok || '%'))
  ) s
$$;

CREATE OR REPLACE FUNCTION public.company_brand_stats(_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('brand', s.brand, 'total', s.total, 'in_stock', s.in_stock)), '[]'::jsonb)
  FROM (
    SELECT p.brand, count(*) AS total,
           count(*) FILTER (WHERE p.stock IS NULL OR p.stock > 0) AS in_stock
    FROM public.products p
    WHERE p.company_id = _company AND NULLIF(btrim(p.brand), '') IS NOT NULL
    GROUP BY p.brand
  ) s
$$;

REVOKE ALL ON FUNCTION public.company_image_coverage(uuid), public.company_search_brands(uuid, text), public.company_brand_stats(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.company_catalog_facets(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.company_image_coverage(uuid), public.company_search_brands(uuid, text), public.company_brand_stats(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.company_catalog_facets(uuid) TO anon, authenticated, service_role;