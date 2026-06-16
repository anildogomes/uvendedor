CREATE OR REPLACE FUNCTION public.preserve_product_image_on_data_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.image_url IS NOT NULL
     AND NEW.image_url IS NULL
     AND (
       NEW.company_id IS DISTINCT FROM OLD.company_id OR
       NEW.name IS DISTINCT FROM OLD.name OR
       NEW.brand IS DISTINCT FROM OLD.brand OR
       NEW.category IS DISTINCT FROM OLD.category OR
       NEW.description IS DISTINCT FROM OLD.description OR
       NEW.sku IS DISTINCT FROM OLD.sku OR
       NEW.stock IS DISTINCT FROM OLD.stock OR
       NEW.price IS DISTINCT FROM OLD.price
     ) THEN
    NEW.image_url := OLD.image_url;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS preserve_product_image_on_data_update ON public.products;
CREATE TRIGGER preserve_product_image_on_data_update
BEFORE UPDATE ON public.products
FOR EACH ROW
EXECUTE FUNCTION public.preserve_product_image_on_data_update();