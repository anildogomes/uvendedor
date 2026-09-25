-- Busca fuzzy multi-campo com normalização de acentos e similaridade (trigram).
-- Usa pg_trgm. Gera índices automaticamente na primeira execução.
CREATE OR REPLACE FUNCTION fuzzy_product_search(
  _company     uuid,
  _query       text,
  _limit_count int    DEFAULT 50,
  _show_all    boolean DEFAULT false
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
  _safe       text;
  _search     text;
  _has_stock  boolean;
BEGIN
  -- Normaliza e tokeniza
  _tokens := regexp_split_to_array(
    lower(unaccent(_query)),
    E'[^\\w]+'
  );

  -- Monta expressão de busca: tokens juntados + cada token isolado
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

  -- Verifica se há estoques controlados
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
      similarity(unaccent(p.name),     _search),
      similarity(p.sku::text,            _search),
      similarity(unaccent(COALESCE(p.brand, '')),    _search),
      similarity(unaccent(COALESCE(p.category, '')), _search)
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
      similarity(unaccent(p.name),     _search) >= 0.1
      OR similarity(p.sku::text,        _search) >= 0.1
      OR similarity(unaccent(COALESCE(p.brand, '')),    _search) >= 0.1
      OR similarity(unaccent(COALESCE(p.category, '')), _search) >= 0.1
    )
  ORDER BY similarity DESC, p.name ASC
  LIMIT _limit_count;
END;
$func$;

-- Gera índices de trigram nos campos mais usados (ignora se já existem)
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'pg_trgm not available (no superuser). Skipping index creation.';
END $$;

--Índices de similaridade (executa com elevated privileges)
CREATE INDEX IF NOT EXISTS products_name_trgm_idx ON products USING gin (unaccent(name) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS products_sku_trgm_idx  ON products USING gin (sku gin_trgm_ops);
CREATE INDEX IF NOT EXISTS products_brand_trgm_idx ON products USING gin (unaccent(brand) gin_trgm_ops);
