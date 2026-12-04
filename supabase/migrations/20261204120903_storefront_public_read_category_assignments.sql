-- Libera a leitura pública (loja virtual) dos vínculos entre categoria e produto,
-- para que as categorias/subcategorias do CRM apareçam agrupadas com seus produtos.
GRANT SELECT ON product_category_assignments TO anon, authenticated;
GRANT SELECT ON product_categories TO anon, authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'product_category_assignments'
      AND policyname = 'storefront_public_read_assignments'
  ) THEN
    CREATE POLICY "storefront_public_read_assignments"
      ON product_category_assignments
      FOR SELECT
      TO anon, authenticated
      USING (
        EXISTS (
          SELECT 1
          FROM product_categories c
          WHERE c.id = product_category_assignments.category_id
            AND c.company_id = product_category_assignments.company_id
            AND c.is_active
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'product_categories'
      AND policyname = 'storefront_public_read_categories'
  ) THEN
    CREATE POLICY "storefront_public_read_categories"
      ON product_categories
      FOR SELECT
      TO anon, authenticated
      USING (is_active);
  END IF;
END $$;
