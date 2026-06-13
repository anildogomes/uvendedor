
-- =========================================================
-- ENUMS
-- =========================================================
DO $$ BEGIN
  CREATE TYPE public.membership_role AS ENUM ('OWNER', 'SELLER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.membership_status AS ENUM ('ACTIVE', 'INVITED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.invite_status AS ENUM ('PENDING', 'ACCEPTED', 'REVOKED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- =========================================================
-- TABLE: memberships
-- =========================================================
CREATE TABLE IF NOT EXISTS public.memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  role public.membership_role NOT NULL DEFAULT 'SELLER',
  status public.membership_status NOT NULL DEFAULT 'ACTIVE',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, company_id)
);

CREATE INDEX IF NOT EXISTS memberships_user_idx ON public.memberships(user_id);
CREATE INDEX IF NOT EXISTS memberships_company_idx ON public.memberships(company_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.memberships TO authenticated;
GRANT ALL ON public.memberships TO service_role;

ALTER TABLE public.memberships ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS update_memberships_updated_at ON public.memberships;
CREATE TRIGGER update_memberships_updated_at
  BEFORE UPDATE ON public.memberships
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- =========================================================
-- TABLE: invites
-- =========================================================
CREATE TABLE IF NOT EXISTS public.invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  role public.membership_role NOT NULL DEFAULT 'SELLER',
  token text NOT NULL UNIQUE,
  status public.invite_status NOT NULL DEFAULT 'PENDING',
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '14 days')
);

CREATE INDEX IF NOT EXISTS invites_company_idx ON public.invites(company_id);
CREATE INDEX IF NOT EXISTS invites_email_idx ON public.invites(lower(email));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.invites TO authenticated;
GRANT SELECT ON public.invites TO anon;
GRANT ALL ON public.invites TO service_role;

ALTER TABLE public.invites ENABLE ROW LEVEL SECURITY;

-- =========================================================
-- SECURITY DEFINER HELPERS
-- =========================================================
CREATE OR REPLACE FUNCTION public.is_member_of(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.memberships
    WHERE user_id = auth.uid()
      AND company_id = _company
      AND status = 'ACTIVE'
  )
$$;

CREATE OR REPLACE FUNCTION public.has_company_role(_company uuid, _role public.membership_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.memberships
    WHERE user_id = auth.uid()
      AND company_id = _company
      AND status = 'ACTIVE'
      AND role = _role
  )
$$;

CREATE OR REPLACE FUNCTION public.current_user_companies()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT company_id FROM public.memberships
  WHERE user_id = auth.uid() AND status = 'ACTIVE'
$$;

-- =========================================================
-- BACKFILL memberships from existing profiles.company_id
-- =========================================================
INSERT INTO public.memberships (user_id, company_id, role, status)
SELECT p.id, p.company_id,
       CASE WHEN p.role = 'owner' THEN 'OWNER'::public.membership_role ELSE 'SELLER'::public.membership_role END,
       'ACTIVE'::public.membership_status
FROM public.profiles p
WHERE p.company_id IS NOT NULL
ON CONFLICT (user_id, company_id) DO NOTHING;

-- =========================================================
-- POLICIES: memberships
-- =========================================================
DROP POLICY IF EXISTS "Users view own memberships" ON public.memberships;
CREATE POLICY "Users view own memberships" ON public.memberships
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_company_role(company_id, 'OWNER') OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Users insert own membership" ON public.memberships;
CREATE POLICY "Users insert own membership" ON public.memberships
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Owners manage company memberships" ON public.memberships;
CREATE POLICY "Owners manage company memberships" ON public.memberships
  FOR UPDATE TO authenticated
  USING (public.has_company_role(company_id, 'OWNER') OR public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_company_role(company_id, 'OWNER') OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Owners delete company memberships" ON public.memberships;
CREATE POLICY "Owners delete company memberships" ON public.memberships
  FOR DELETE TO authenticated
  USING (public.has_company_role(company_id, 'OWNER') OR public.has_role(auth.uid(), 'admin') OR user_id = auth.uid());

-- =========================================================
-- POLICIES: invites
-- =========================================================
DROP POLICY IF EXISTS "Owners view company invites" ON public.invites;
CREATE POLICY "Owners view company invites" ON public.invites
  FOR SELECT TO authenticated
  USING (public.has_company_role(company_id, 'OWNER') OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Anyone can view invite by token" ON public.invites;
CREATE POLICY "Anyone can view invite by token" ON public.invites
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Owners create invites" ON public.invites;
CREATE POLICY "Owners create invites" ON public.invites
  FOR INSERT TO authenticated
  WITH CHECK (public.has_company_role(company_id, 'OWNER'));

DROP POLICY IF EXISTS "Owners update invites" ON public.invites;
CREATE POLICY "Owners update invites" ON public.invites
  FOR UPDATE TO authenticated
  USING (public.has_company_role(company_id, 'OWNER') OR public.has_role(auth.uid(), 'admin'))
  WITH CHECK (true);

DROP POLICY IF EXISTS "Owners delete invites" ON public.invites;
CREATE POLICY "Owners delete invites" ON public.invites
  FOR DELETE TO authenticated
  USING (public.has_company_role(company_id, 'OWNER') OR public.has_role(auth.uid(), 'admin'));

-- =========================================================
-- REWRITE POLICIES: companies
-- =========================================================
DROP POLICY IF EXISTS "Companies are viewable by all" ON public.companies;
CREATE POLICY "Companies are viewable by all" ON public.companies
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Companies update by owner or admin" ON public.companies;
CREATE POLICY "Companies update by owner or admin" ON public.companies
  FOR UPDATE TO authenticated USING (
    public.has_role(auth.uid(), 'admin') OR public.has_company_role(id, 'OWNER')
  );

DROP POLICY IF EXISTS "Companies delete by admin" ON public.companies;
CREATE POLICY "Companies delete by admin" ON public.companies
  FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Companies insert by authenticated" ON public.companies;
CREATE POLICY "Companies insert by authenticated" ON public.companies
  FOR INSERT TO authenticated WITH CHECK (true);

-- =========================================================
-- REWRITE POLICIES: profiles
-- =========================================================
DROP POLICY IF EXISTS "Users can view profiles in their company" ON public.profiles;
CREATE POLICY "Users can view profiles in their company" ON public.profiles
  FOR SELECT TO authenticated USING (
    id = auth.uid()
    OR public.has_role(auth.uid(), 'admin')
    OR EXISTS (
      SELECT 1 FROM public.memberships m1
      JOIN public.memberships m2 ON m1.company_id = m2.company_id
      WHERE m1.user_id = auth.uid() AND m1.status = 'ACTIVE'
        AND m2.user_id = profiles.id AND m2.status = 'ACTIVE'
    )
  );

DROP POLICY IF EXISTS "Owner manages company profiles" ON public.profiles;

-- =========================================================
-- REWRITE POLICIES: products
-- =========================================================
DROP POLICY IF EXISTS "Company product isolation" ON public.products;
CREATE POLICY "Members view company products" ON public.products
  FOR SELECT TO authenticated USING (public.is_member_of(company_id));
CREATE POLICY "Owners manage company products" ON public.products
  FOR INSERT TO authenticated WITH CHECK (public.has_company_role(company_id, 'OWNER'));
CREATE POLICY "Owners update company products" ON public.products
  FOR UPDATE TO authenticated USING (public.has_company_role(company_id, 'OWNER'))
  WITH CHECK (public.has_company_role(company_id, 'OWNER'));
CREATE POLICY "Owners delete company products" ON public.products
  FOR DELETE TO authenticated USING (public.has_company_role(company_id, 'OWNER'));

-- =========================================================
-- REWRITE POLICIES: quotes / quote_items / goals / product_conversions / sales_metrics
-- =========================================================
DROP POLICY IF EXISTS "Company quote isolation" ON public.quotes;
CREATE POLICY "Company quotes access" ON public.quotes
  FOR ALL TO authenticated
  USING (public.is_member_of(company_id))
  WITH CHECK (public.is_member_of(company_id));

DROP POLICY IF EXISTS "Company quote items isolation" ON public.quote_items;
CREATE POLICY "Company quote items access" ON public.quote_items
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.quotes q WHERE q.id = quote_items.quote_id AND public.is_member_of(q.company_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.quotes q WHERE q.id = quote_items.quote_id AND public.is_member_of(q.company_id)));

DROP POLICY IF EXISTS "Company goals isolation" ON public.goals;
CREATE POLICY "Company goals access" ON public.goals
  FOR ALL TO authenticated
  USING (public.is_member_of(company_id))
  WITH CHECK (public.has_company_role(company_id, 'OWNER'));

DROP POLICY IF EXISTS "Company conversion isolation" ON public.product_conversions;
CREATE POLICY "Company conversions access" ON public.product_conversions
  FOR ALL TO authenticated
  USING (public.is_member_of(company_id))
  WITH CHECK (public.has_company_role(company_id, 'OWNER'));

DROP POLICY IF EXISTS "Company metrics isolation" ON public.sales_metrics;
CREATE POLICY "Company metrics access" ON public.sales_metrics
  FOR ALL TO authenticated
  USING (public.is_member_of(company_id))
  WITH CHECK (public.is_member_of(company_id));

-- =========================================================
-- handle_new_user: não criar empresa automática (já não criava). Apenas garantir que não use 'owner' como default semântico.
-- =========================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, name, email, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    NEW.email,
    'owner'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;
