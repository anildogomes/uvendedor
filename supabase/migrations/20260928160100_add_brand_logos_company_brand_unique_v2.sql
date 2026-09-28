-- Garante que cada empresa não cadastre nomes de marca duplicados em brand_logos
-- drop existing constraint if it exists, then add
DO $$
BEGIN
  -- Try to detect if constraint exists
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'brand_logos_company_id_brand_name_unique'
  ) THEN
    RAISE NOTICE 'Constraint brand_logos_company_id_brand_name_unique already exists';
  ELSE
    ALTER TABLE brand_logos
      ADD CONSTRAINT brand_logos_company_id_brand_name_unique
      UNIQUE (company_id, brand_name);
  END IF;
END
$$;
