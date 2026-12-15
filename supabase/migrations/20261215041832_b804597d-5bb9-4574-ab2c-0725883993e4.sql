DO $migration$
DECLARE
  v_oid regprocedure := 'public.obter_produtos_loja_pagina(uuid,text,text,text,uuid,uuid[],text,boolean,integer,integer)'::regprocedure;
  v_definition text := pg_get_functiondef(v_oid);
  v_old text := $old$OR COALESCE(p.description, '') ILIKE '%' || tok || '%'
             )$old$;
  v_new text := $new$OR COALESCE(p.description, '') ILIKE '%' || tok || '%'
                OR EXISTS (
                  SELECT 1 FROM public.product_category_assignments a
                  JOIN public.product_categories c ON c.id = a.category_id AND c.company_id = a.company_id
                  WHERE a.company_id = p_empresa_id AND a.product_id = p.id
                    AND c.is_active = true AND c.name ILIKE '%' || tok || '%'
                )
             )$new$;
BEGIN
  IF strpos(v_definition, v_old) = 0 THEN
    RAISE EXCEPTION 'Expected search predicate not found; no changes applied';
  END IF;
  v_definition := replace(v_definition, v_old, v_new);
  v_definition := replace(v_definition, 'ORDER BY' || chr(10) || '     CASE WHEN p_ordem', $sort$ORDER BY
     CASE WHEN p_ordem = 'sku_asc' AND v_tokens IS NOT NULL THEN
       CASE WHEN lower(p.name) = lower(btrim(p_busca)) THEN 0
            WHEN p.name ILIKE btrim(p_busca) || '%' THEN 1
            WHEN p.name ILIKE '%' || btrim(p_busca) || '%' THEN 2
            ELSE 3 END END ASC,
     CASE WHEN p_ordem$sort$);
  EXECUTE v_definition;
END;
$migration$;