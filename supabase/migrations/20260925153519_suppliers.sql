CREATE TABLE IF NOT EXISTS suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  contact_name text,
  email text,
  phone text,
  whatsapp text,
  document text,
  address text,
  city text,
  state text,
  cep text,
  logo_url text,
  notes text,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Suppliers are viewable by company members"
  ON suppliers FOR SELECT
  USING (is_member_of(company_id));

CREATE POLICY "Suppliers are insertable by company members"
  ON suppliers FOR INSERT
  WITH CHECK (is_member_of(company_id));

CREATE POLICY "Suppliers are updatable by company members"
  ON suppliers FOR UPDATE
  USING (is_member_of(company_id))
  WITH CHECK (is_member_of(company_id));

CREATE POLICY "Suppliers are deletable by company members"
  ON suppliers FOR DELETE
  USING (is_member_of(company_id));

CREATE TRIGGER suppliers_set_updated_at
  BEFORE UPDATE ON suppliers
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE POLICY "Suppliers are viewable by authenticated users"
  ON suppliers FOR SELECT
  TO authenticated
  USING (true);