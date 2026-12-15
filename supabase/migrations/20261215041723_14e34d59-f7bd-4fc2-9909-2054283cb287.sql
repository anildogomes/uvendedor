DO $migration$
DECLARE
  v_oid regprocedure := 'public.obter_produtos_loja_pagina(uuid,text,text,text,uuid,uuid[],text,boolean,integer,integer)'::regprocedure;
  v_definition text;
  v_old text := $old$OR EXISTS (
            SELECT 1
              FROM unnest(v_tokens) AS tok
             WHERE p.name ILIKE '%' || tok || '%'
                OR COALESCE(p.brand, '') ILIKE '%' || tok || '%'
                OR COALESCE(p.sku, '') ILIKE '%' || tok || '%'
                OR COALESCE(p.category, '') ILIKE '%' || tok || '%'
                OR COALESCE(p.description, '') ILIKE '%' || tok || '%'
          )$old$;
  v_new text := $new$OR NOT EXISTS (
            SELECT 1
              FROM unnest(v_tokens) AS tok
             WHERE NOT (
                   COALESCE(p.name, '') ILIKE '%' || tok || '%'
                OR COALESCE(p.brand, '') ILIKE '%' || tok || '%'
                OR COALESCE(p.sku, '') ILIKE '%' || tok || '%'
                OR COALESCE(p.category, '') ILIKE '%' || tok || '%'
                OR COALESCE(p.description, '') ILIKE '%' || tok || '%'
             )
          )$new$;
BEGIN
  v_definition := pg_get_functiondef(v_oid);
  IF strpos(v_definition, v_old) = 0 THEN
    RAISE EXCEPTION 'Expected search predicate not found; no changes applied';
  END IF;
  v_definition := replace(v_definition, v_old, v_new);
  v_definition := replace(v_definition, 'string_to_array(trim(p_busca), '' '')', 'regexp_split_to_array(trim(p_busca), ''\s+'')');
  EXECUTE v_definition;
END;
$migration$;