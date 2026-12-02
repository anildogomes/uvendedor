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
        WHERE t.tok <> '' AND NOT COALESCE((
          p.name ILIKE '%' || t.tok || '%' OR p.sku ILIKE '%' || t.tok || '%'
          OR p.brand ILIKE '%' || t.tok || '%' OR p.category ILIKE '%' || t.tok || '%'
          OR p.category_names ILIKE '%' || t.tok || '%' OR p.description ILIKE '%' || t.tok || '%'), false))
  ) s
$$;