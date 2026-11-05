CREATE TABLE public.product_image_archive (
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  sku_key text NOT NULL,
  brand_key text NOT NULL,
  image_url text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, sku_key, brand_key)
);
GRANT ALL ON public.product_image_archive TO service_role;
ALTER TABLE public.product_image_archive ENABLE ROW LEVEL SECURITY;

-- Seed from today's deleted products in the audit log
INSERT INTO public.product_image_archive(company_id, sku_key, brand_key, image_url)
SELECT DISTINCT ON (company_id, lower(btrim(metadata->'old_data'->>'sku')), public.brand_visibility_key(metadata->'old_data'->>'brand'))
  company_id, lower(btrim(metadata->'old_data'->>'sku')), public.brand_visibility_key(metadata->'old_data'->>'brand'), metadata->'old_data'->>'image_url'
FROM public.audit_log
WHERE entity_type='products' AND action='DELETE' AND coalesce(metadata->'old_data'->>'image_url','')<>''
  AND metadata->'old_data'->>'sku' IS NOT NULL
ORDER BY 1,2,3, created_at DESC
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.archive_product_image_on_delete()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(OLD.image_url,'') <> '' THEN
    INSERT INTO product_image_archive(company_id, sku_key, brand_key, image_url)
    VALUES (OLD.company_id, lower(btrim(OLD.sku)), brand_visibility_key(OLD.brand), OLD.image_url)
    ON CONFLICT (company_id, sku_key, brand_key) DO UPDATE SET image_url = EXCLUDED.image_url, updated_at = now();
  END IF;
  RETURN OLD;
END $$;

CREATE OR REPLACE FUNCTION public.restore_archived_product_image()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(NEW.image_url,'') = '' THEN
    SELECT image_url INTO NEW.image_url FROM product_image_archive
    WHERE company_id = NEW.company_id AND sku_key = lower(btrim(NEW.sku)) AND brand_key = brand_visibility_key(NEW.brand);
  END IF;
  RETURN NEW;
END $$;

REVOKE EXECUTE ON FUNCTION public.archive_product_image_on_delete() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.restore_archived_product_image() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER archive_product_image_before_delete BEFORE DELETE ON public.products
FOR EACH ROW EXECUTE FUNCTION public.archive_product_image_on_delete();
CREATE TRIGGER restore_product_image_before_insert BEFORE INSERT ON public.products
FOR EACH ROW EXECUTE FUNCTION public.restore_archived_product_image();

-- Restore images on current products now
UPDATE public.products p SET image_url = a.image_url
FROM public.product_image_archive a
WHERE coalesce(p.image_url,'') = '' AND a.company_id = p.company_id
  AND a.sku_key = lower(btrim(p.sku)) AND a.brand_key = public.brand_visibility_key(p.brand);