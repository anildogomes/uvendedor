-- Atualiza fuzzy_product_search com ordenação por descrição, SKU e fornecedor
CREATE OR REPLACE FUNCTION fuzzy_product_search(
  _company     uuid,
  _query       text,
  _limit_count int    DEFAULT 50,
  _show_all    boolean DEFAULT false,
  _order_by    text    DEFAULT 'relevance',
  _order_dir   text    DEFAULT 'asc'
) RETURNS TABLE(
  id          uuid,
  name        text,
  sku         text,
  price       numeric,
  brand       text,
  category    text,
  stock       bigint,
  image_url   text,
  similarity  float4
) LANGUAGE plpgsql STABLE AS $func$
DECLARE
  _tokens     text[];
  _tok        text;
  _search     text;
  _has_stock  boolean;
BEGIN
  _tokens := regexp_split_to_array(
    lower(unaccent(_query)),
    E'[^\\w]+'
  );

  _search := '';
  FOREACH _tok IN ARRAY _tokens LOOP
    IF _tok = '' THEN CONTINUE; END IF;
    IF _search = '' THEN
      _search := _tok;
    ELSE
      _search := _search || ' ' || _tok;
    END IF;
    _search := _search || ' ' || _tok;
  END LOOP;

  SELECT EXISTS(
    SELECT 1 FROM products WHERE company_id = _company AND stock IS NOT NULL LIMIT 1
  ) INTO _has_stock;

  RETURN QUERY
  SELECT
    p.id,
    p.name,
    p.sku,
    p.price,
    p.brand,
    p.category,
    p.stock,
    p.image_url,
    GREATEST(
      similarity(unaccent(p.name),                        _search),
      similarity(p.sku::text,                             _search),
      similarity(unaccent(COALESCE(p.brand,    '')),      _search),
      similarity(unaccent(COALESCE(p.category, '')),      _search)
    )::float4 AS similarity
  FROM products p
  WHERE p.company_id = _company
    AND p.hidden = false
    AND (
      _show_all
      OR NOT _has_stock
      OR p.stock IS NULL
      OR p.stock > 0
    )
    AND (
      similarity(unaccent(p.name),                        _search) >= 0.1
      OR similarity(p.sku::text,                          _search) >= 0.1
      OR similarity(unaccent(COALESCE(p.brand,    '')),    _search) >= 0.1
      OR similarity(unaccent(COALESCE(p.category, '')),    _search) >= 0.1
    )
  ORDER BY
    CASE WHEN _order_by = 'relevance'  THEN similarity                                 END DESC,
    CASE WHEN _order_by = 'description' THEN unaccent(p.name)                            END ASC,
    CASE WHEN _order_by = 'sku'        THEN COALESCE(p.sku, '')                         END ASC,
    CASE WHEN _order_by = 'supplier'   THEN COALESCE(p.brand, '')                       END ASC,
    CASE WHEN _order_dir  = 'desc'     THEN 1                                          END ASC,
    p.name ASC
  LIMIT _limit_count;
END;
$func$;
