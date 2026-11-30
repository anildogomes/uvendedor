DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'public' AND p.proname IN ('accept_invite','create_company_with_owner') AND NOT p.prosecdef)
     OR (SELECT count(DISTINCT p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname IN ('accept_invite','create_company_with_owner')) < 2 THEN
    RAISE EXCEPTION 'membership creation routines missing or not security definer';
  END IF;
END $$;

-- Memberships are only created by create_company_with_owner / accept_invite.
DROP POLICY IF EXISTS "Users insert own membership" ON public.memberships;

-- Own audit rows only while still an active member of that company.
DROP POLICY IF EXISTS "Seller can view own audit logs" ON public.audit_log;
CREATE POLICY "Members view own audit logs" ON public.audit_log
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() AND public.is_member_of(company_id));

-- Remove the catch-all policy that let any member delete quotes; per-command policies remain (delete = owner).
DROP POLICY IF EXISTS "Company quotes access" ON public.quotes;

-- Caller-bound permission check for policies.
CREATE OR REPLACE FUNCTION public.member_can(_company uuid, _key text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.memberships m
    WHERE m.user_id = auth.uid() AND m.company_id = _company AND m.status = 'ACTIVE'
      AND (m.role = 'OWNER' OR m.is_manager
           OR EXISTS (SELECT 1 FROM public.member_permissions mp
                      WHERE mp.membership_id = m.id AND mp.permission_key = _key AND mp.allowed))
  )
$$;
REVOKE ALL ON FUNCTION public.member_can(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.member_can(uuid, text) TO authenticated, service_role;

DROP POLICY IF EXISTS "Members can delete company interactions" ON public.service_interactions;
CREATE POLICY "Permitted members delete company interactions" ON public.service_interactions
  FOR DELETE TO authenticated
  USING (public.member_can(company_id, 'delete_interactions'));

-- Numbering: only members of the company (or trusted server code).
CREATE OR REPLACE FUNCTION public.next_quote_number(_company uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(auth.role(), 'service_role') <> 'service_role' AND NOT public.is_member_of(_company) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT COALESCE(MAX(number), 0) + 1 FROM public.quotes WHERE company_id = _company);
END $$;
CREATE OR REPLACE FUNCTION public.next_order_number(_company uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(auth.role(), 'service_role') <> 'service_role' AND NOT public.is_member_of(_company) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT COALESCE(MAX(number), 0) + 1 FROM public.orders WHERE company_id = _company);
END $$;
REVOKE ALL ON FUNCTION public.next_quote_number(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.next_order_number(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_quote_number(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.next_order_number(uuid) TO authenticated, service_role;

-- Permission lookup: only for the caller's own membership, or by the company owner.
CREATE OR REPLACE FUNCTION public.has_permission(_membership_id uuid, _key text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.memberships m
    WHERE m.id = _membership_id
      AND (coalesce(auth.role(), 'service_role') = 'service_role'
           OR m.user_id = auth.uid()
           OR public.has_company_role(m.company_id, 'OWNER'))
      AND (m.role = 'OWNER'::membership_role
           OR COALESCE((SELECT mp.allowed FROM public.member_permissions mp
                        WHERE mp.membership_id = m.id AND mp.permission_key = _key), false))
  )
$$;
REVOKE ALL ON FUNCTION public.has_permission(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_permission(uuid, text) TO authenticated, service_role;

-- Role / company lookups answer only about the caller.
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role user_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (_user_id = auth.uid() OR coalesce(auth.role(), 'service_role') = 'service_role')
     AND EXISTS (SELECT 1 FROM public.profiles WHERE id = _user_id AND role = _role)
$$;
CREATE OR REPLACE FUNCTION public.get_user_company_id(_user_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT company_id FROM public.profiles
  WHERE id = _user_id
    AND (_user_id = auth.uid() OR coalesce(auth.role(), 'service_role') = 'service_role')
$$;
REVOKE ALL ON FUNCTION public.get_user_company_id(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_company_id(uuid) TO authenticated, service_role;

-- Audit purge runs only from the scheduled job.
REVOKE ALL ON FUNCTION public.purge_old_audit_log() FROM PUBLIC, anon, authenticated;

-- Only the platform admin (or trusted server code) may change a company's access block.
CREATE OR REPLACE FUNCTION public.protect_company_access_block()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.access_blocked IS DISTINCT FROM OLD.access_blocked
     AND coalesce(auth.role(), 'service_role') <> 'service_role'
     AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Apenas o administrador da plataforma pode alterar o bloqueio de acesso.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.protect_company_access_block() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS protect_company_access_block ON public.companies;
CREATE TRIGGER protect_company_access_block BEFORE UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.protect_company_access_block();