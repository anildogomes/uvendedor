ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS source_product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS resale_margin numeric;
CREATE INDEX IF NOT EXISTS idx_products_source_product_id ON public.products(source_product_id) WHERE source_product_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.sync_resold_products()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.price IS DISTINCT FROM OLD.price OR NEW.stock IS DISTINCT FROM OLD.stock
     OR NEW.image_url IS DISTINCT FROM OLD.image_url OR NEW.name IS DISTINCT FROM OLD.name
     OR NEW.brand IS DISTINCT FROM OLD.brand OR NEW.category IS DISTINCT FROM OLD.category
     OR NEW.description IS DISTINCT FROM OLD.description THEN
    UPDATE public.products r SET
      name = NEW.name, brand = NEW.brand, category = NEW.category, description = NEW.description,
      stock = NEW.stock,
      image_url = COALESCE(NULLIF(NEW.image_url, ''), r.image_url),
      cost_price = NEW.price,
      price = ROUND(NEW.price / (1 - LEAST(GREATEST(COALESCE(r.resale_margin, 0), 0), 95) / 100.0), 2)
    WHERE r.source_product_id = NEW.id AND r.id <> NEW.id;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_sync_resold_products ON public.products;
CREATE TRIGGER trg_sync_resold_products AFTER UPDATE ON public.products
FOR EACH ROW EXECUTE FUNCTION public.sync_resold_products();