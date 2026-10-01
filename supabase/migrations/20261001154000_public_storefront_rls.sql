-- RLS público para loja virtual (store.$slug)
-- A loja virtual é acessada por qualquer pessoa sem login,
-- então as tabelas que ela consulta precisam de policies públicas.

-- ============================================================
-- companies: já existia policy em 20261001153353, mas garante
-- ============================================================
DROP POLICY IF EXISTS "Public read access on companies" ON companies;
CREATE POLICY "Public read access on companies"
  ON companies FOR SELECT
  TO anon, authenticated
  USING (true);

-- ============================================================
-- products: a loja só exibe produtos não-ocultos ao público
-- ============================================================
DROP POLICY IF EXISTS "Public read non-hidden products" ON products;
CREATE POLICY "Public read non-hidden products"
  ON products FOR SELECT
  TO anon, authenticated
  USING (hidden = false);

-- ============================================================
-- storefront_sections: expõe as seções do catálogo
-- ============================================================
DROP POLICY IF EXISTS "Public read storefront_sections" ON storefront_sections;
CREATE POLICY "Public read storefront_sections"
  ON storefront_sections FOR SELECT
  TO anon, authenticated
  USING (true);

-- ============================================================
-- brand_logos: expõe logos das marcas visíveis
-- ============================================================
DROP POLICY IF EXISTS "Public read brand_logos" ON brand_logos;
CREATE POLICY "Public read brand_logos"
  ON brand_logos FOR SELECT
  TO anon, authenticated
  USING (true);
