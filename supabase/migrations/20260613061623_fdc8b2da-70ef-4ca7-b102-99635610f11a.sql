CREATE TABLE public.price_lists (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, name)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.price_lists TO authenticated;
GRANT ALL ON public.price_lists TO service_role;

ALTER TABLE public.price_lists ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view price lists"
  ON public.price_lists FOR SELECT TO authenticated
  USING (public.is_member_of(company_id));

CREATE POLICY "Owners can insert price lists"
  ON public.price_lists FOR INSERT TO authenticated
  WITH CHECK (public.has_company_role(company_id, 'OWNER'));

CREATE POLICY "Owners can update price lists"
  ON public.price_lists FOR UPDATE TO authenticated
  USING (public.has_company_role(company_id, 'OWNER'))
  WITH CHECK (public.has_company_role(company_id, 'OWNER'));

CREATE POLICY "Owners can delete price lists"
  ON public.price_lists FOR DELETE TO authenticated
  USING (public.has_company_role(company_id, 'OWNER'));

CREATE TRIGGER update_price_lists_updated_at
  BEFORE UPDATE ON public.price_lists
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Seed default "Padrão" price list for every existing company
INSERT INTO public.price_lists (company_id, name, is_default)
SELECT id, 'Padrão', true FROM public.companies
ON CONFLICT DO NOTHING;