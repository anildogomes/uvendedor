
-- 1) customer_contacts table
CREATE TABLE public.customer_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  name text NOT NULL,
  role text,
  birth_date date,
  whatsapp text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX customer_contacts_customer_id_idx ON public.customer_contacts(customer_id);
CREATE INDEX customer_contacts_company_id_idx ON public.customer_contacts(company_id);
CREATE INDEX customer_contacts_birthday_idx ON public.customer_contacts(company_id, (extract(month from birth_date)), (extract(day from birth_date)));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_contacts TO authenticated;
GRANT ALL ON public.customer_contacts TO service_role;

ALTER TABLE public.customer_contacts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members view company customer contacts"
  ON public.customer_contacts FOR SELECT TO authenticated
  USING (public.is_member_of(company_id));

CREATE POLICY "Members insert company customer contacts"
  ON public.customer_contacts FOR INSERT TO authenticated
  WITH CHECK (public.is_member_of(company_id));

CREATE POLICY "Members update company customer contacts"
  ON public.customer_contacts FOR UPDATE TO authenticated
  USING (public.is_member_of(company_id))
  WITH CHECK (public.is_member_of(company_id));

CREATE POLICY "Owners delete company customer contacts"
  ON public.customer_contacts FOR DELETE TO authenticated
  USING (public.has_company_role(company_id, 'OWNER'::membership_role));

CREATE TRIGGER update_customer_contacts_updated_at
  BEFORE UPDATE ON public.customer_contacts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2) Restrict customer deletion to OWNER
DROP POLICY IF EXISTS "Members can delete company customers" ON public.customers;
CREATE POLICY "Owners delete company customers"
  ON public.customers FOR DELETE TO authenticated
  USING (public.has_company_role(company_id, 'OWNER'::membership_role));
