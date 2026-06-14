CREATE TABLE public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text,
  phone text,
  document text,
  address text,
  city text,
  state text,
  notes text,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.customers TO authenticated;
GRANT ALL ON public.customers TO service_role;

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view company customers"
  ON public.customers FOR SELECT TO authenticated
  USING (public.is_member_of(company_id));

CREATE POLICY "Members can insert company customers"
  ON public.customers FOR INSERT TO authenticated
  WITH CHECK (public.is_member_of(company_id));

CREATE POLICY "Members can update company customers"
  ON public.customers FOR UPDATE TO authenticated
  USING (public.is_member_of(company_id));

CREATE POLICY "Members can delete company customers"
  ON public.customers FOR DELETE TO authenticated
  USING (public.is_member_of(company_id));

CREATE TRIGGER update_customers_updated_at
  BEFORE UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX idx_customers_company ON public.customers(company_id);