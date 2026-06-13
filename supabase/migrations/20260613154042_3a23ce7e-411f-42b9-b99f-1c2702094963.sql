CREATE TABLE public.product_demands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  requested_qty integer NOT NULL DEFAULT 1 CHECK (requested_qty > 0),
  source text NOT NULL DEFAULT 'crm' CHECK (source IN ('crm','store')),
  requester_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  requester_contact text,
  notes text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','done','dismissed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_demands TO authenticated;
GRANT INSERT ON public.product_demands TO anon;
GRANT ALL ON public.product_demands TO service_role;

ALTER TABLE public.product_demands ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can register a demand"
  ON public.product_demands FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

CREATE POLICY "Company members can read demands"
  ON public.product_demands FOR SELECT
  TO authenticated
  USING (public.is_member_of(company_id));

CREATE POLICY "Company members can update demands"
  ON public.product_demands FOR UPDATE
  TO authenticated
  USING (public.is_member_of(company_id))
  WITH CHECK (public.is_member_of(company_id));

CREATE POLICY "Company members can delete demands"
  ON public.product_demands FOR DELETE
  TO authenticated
  USING (public.is_member_of(company_id));

CREATE TRIGGER update_product_demands_updated_at
  BEFORE UPDATE ON public.product_demands
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX product_demands_company_status_idx ON public.product_demands (company_id, status, created_at DESC);
