CREATE TABLE public.storefront_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  title text NOT NULL,
  product_ids uuid[] NOT NULL DEFAULT '{}',
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX storefront_sections_company_idx ON public.storefront_sections(company_id, position);

GRANT SELECT ON public.storefront_sections TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.storefront_sections TO authenticated;
GRANT ALL ON public.storefront_sections TO service_role;

ALTER TABLE public.storefront_sections ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public can read storefront sections"
  ON public.storefront_sections FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Owners can insert storefront sections"
  ON public.storefront_sections FOR INSERT
  TO authenticated
  WITH CHECK (public.has_company_role(company_id, 'OWNER'::membership_role));

CREATE POLICY "Owners can update storefront sections"
  ON public.storefront_sections FOR UPDATE
  TO authenticated
  USING (public.has_company_role(company_id, 'OWNER'::membership_role))
  WITH CHECK (public.has_company_role(company_id, 'OWNER'::membership_role));

CREATE POLICY "Owners can delete storefront sections"
  ON public.storefront_sections FOR DELETE
  TO authenticated
  USING (public.has_company_role(company_id, 'OWNER'::membership_role));

CREATE TRIGGER update_storefront_sections_updated_at
  BEFORE UPDATE ON public.storefront_sections
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();