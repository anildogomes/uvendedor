-- Renomeia coluna 'name' para 'brand_name' na tabela brand_logos
-- para compatibilizar com o código da página Marcas

ALTER TABLE brand_logos RENAME COLUMN name TO brand_name;

-- Garante que a coluna existe (caso a migration anterior tenha criado com 'name')
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'brand_logos' AND column_name = 'brand_name'
  ) THEN
    ALTER TABLE brand_logos ADD COLUMN brand_name TEXT;
  END IF;
END $$;
