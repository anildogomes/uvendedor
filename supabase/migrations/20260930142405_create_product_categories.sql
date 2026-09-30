-- Tabela de categorias e subcategorias de produtos
CREATE TABLE product_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  slug text NOT NULL,
  description text,
  image_url text,
  parent_id uuid REFERENCES product_categories(id) ON DELETE SET NULL,
  position integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX product_categories_company_slug_idx ON product_categories(company_id, slug) WHERE parent_id IS NULL;
CREATE UNIQUE INDEX product_categories_company_parent_slug_idx ON product_categories(company_id, parent_id, slug);
CREATE INDEX product_categories_company_idx ON product_categories(company_id);
CREATE INDEX product_categories_parent_idx ON product_categories(parent_id);

ALTER TABLE product_categories ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Categories readable by company members"
  ON product_categories FOR SELECT
  USING (company_id IN (SELECT company_id FROM memberships WHERE user_id = auth.uid() AND status = 'ACTIVE'));

CREATE POLICY "Categories writable by owners and admins"
  ON product_categories FOR ALL
  USING (company_id IN (
    SELECT m.company_id FROM memberships m
    JOIN profiles p ON p.id = m.user_id
    WHERE m.user_id = auth.uid() AND m.status = 'ACTIVE'
    AND (m.role = 'OWNER' OR p.role IN ('admin','owner'))
  ));

CREATE TRIGGER update_product_categories_updated_at
  BEFORE UPDATE ON product_categories
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
