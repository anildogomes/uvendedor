CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS products_company_id_idx
  ON public.products (company_id);

CREATE INDEX IF NOT EXISTS products_name_trgm_idx
  ON public.products USING gin (name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS products_sku_trgm_idx
  ON public.products USING gin (sku gin_trgm_ops)
  WHERE sku IS NOT NULL;

CREATE INDEX IF NOT EXISTS products_brand_trgm_idx
  ON public.products USING gin (brand gin_trgm_ops)
  WHERE brand IS NOT NULL;

CREATE INDEX IF NOT EXISTS products_category_trgm_idx
  ON public.products USING gin (category gin_trgm_ops)
  WHERE category IS NOT NULL;

CREATE INDEX IF NOT EXISTS products_description_trgm_idx
  ON public.products USING gin (description gin_trgm_ops)
  WHERE description IS NOT NULL;

CREATE INDEX IF NOT EXISTS products_company_stock_idx
  ON public.products (company_id, stock);