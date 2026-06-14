CREATE TABLE public.payment_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL UNIQUE REFERENCES public.companies(id) ON DELETE CASCADE,
  min_installment_value numeric(12,2) NOT NULL DEFAULT 0,
  max_term_days integer NOT NULL DEFAULT 0,
  single_payment_max_days integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.payment_rules TO authenticated;
GRANT ALL ON public.payment_rules TO service_role;

ALTER TABLE public.payment_rules ENABLE ROW LEVEL SECURITY;

CREATE POLICY "members view payment rules" ON public.payment_rules
  FOR SELECT TO authenticated USING (public.is_member_of(company_id));

CREATE POLICY "owners manage payment rules" ON public.payment_rules
  FOR ALL TO authenticated
  USING (public.has_company_role(company_id, 'OWNER'::membership_role))
  WITH CHECK (public.has_company_role(company_id, 'OWNER'::membership_role));

CREATE TRIGGER update_payment_rules_updated_at
  BEFORE UPDATE ON public.payment_rules
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();