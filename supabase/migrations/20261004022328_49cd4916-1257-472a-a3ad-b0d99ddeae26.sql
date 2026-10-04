ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS store_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS store_maintenance_message text,
  ADD COLUMN IF NOT EXISTS store_show_stock boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS store_show_brand_showcase boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS store_search_filter text NOT NULL DEFAULT 'brand' CHECK (store_search_filter IN ('brand','category'));