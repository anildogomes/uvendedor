-- =============================================
-- Tabela: brand_logos
-- Armazena logos de marcas de fornecedores
-- =============================================
CREATE TABLE IF NOT EXISTS brand_logos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  logo_url text,
  created_by uuid,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS brand_logos_company_name_idx
  ON brand_logos(company_id, lower(name));

ALTER TABLE brand_logos ENABLE ROW LEVEL SECURITY;

-- Owners da empresa podem ver e gerenciar
CREATE POLICY "brand_logos_select_company" ON brand_logos
  FOR SELECT USING (
    company_id IN (
      SELECT company_id FROM memberships
      WHERE user_id = auth.uid()
        AND role = 'OWNER'
        AND status = 'ACTIVE'
    )
  );

CREATE POLICY "brand_logos_insert_own" ON brand_logos
  FOR INSERT WITH CHECK (
    company_id IN (
      SELECT company_id FROM memberships
      WHERE user_id = auth.uid()
        AND role = 'OWNER'
        AND status = 'ACTIVE'
    )
  );

CREATE POLICY "brand_logos_update_own" ON brand_logos
  FOR UPDATE USING (
    company_id IN (
      SELECT company_id FROM memberships
      WHERE user_id = auth.uid()
        AND role = 'OWNER'
        AND status = 'ACTIVE'
    )
  );

CREATE POLICY "brand_logos_delete_own" ON brand_logos
  FOR DELETE USING (
    company_id IN (
      SELECT company_id FROM memberships
      WHERE user_id = auth.uid()
        AND role = 'OWNER'
        AND status = 'ACTIVE'
    )
  );

-- Auto-update updated_at
CREATE OR REPLACE FUNCTION update_brand_logos_timestamp()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS brand_logos_updated_at ON brand_logos;
CREATE TRIGGER brand_logos_updated_at
  BEFORE UPDATE ON brand_logos
  FOR EACH ROW EXECUTE FUNCTION update_brand_logos_timestamp();
