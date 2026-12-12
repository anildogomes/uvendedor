ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS store_access_mode text NOT NULL DEFAULT 'public';

ALTER TABLE public.companies
  DROP CONSTRAINT IF EXISTS companies_store_access_mode_check;

ALTER TABLE public.companies
  ADD CONSTRAINT companies_store_access_mode_check CHECK (store_access_mode IN ('public', 'approval'));

COMMENT ON COLUMN public.companies.store_access_mode IS
  'Modo de acesso da loja virtual: public (acesso livre) ou approval (somente lojistas com vinculo aprovado).';

GRANT SELECT (store_access_mode) ON public.companies TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.b2b_store_access_mode(p_company_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
           (SELECT c.store_access_mode FROM public.companies c WHERE c.id = p_company_id),
           'public');
$$;
REVOKE ALL ON FUNCTION public.b2b_store_access_mode(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_store_access_mode(uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.b2b_store_access_mode(uuid) IS
  'Modo de acesso da loja virtual da empresa: public (livre) ou approval (apenas com autorizacao).';

CREATE OR REPLACE FUNCTION public.b2b_can_manage_store_access(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.has_role(auth.uid(), 'admin'), false)
    OR EXISTS (
         SELECT 1
           FROM public.memberships m
          WHERE m.company_id = p_company_id
            AND m.user_id = auth.uid()
            AND m.status = 'ACTIVE'
            AND (
                  m.role = 'OWNER'
               OR EXISTS (
                    SELECT 1
                      FROM public.member_permissions mp
                     WHERE mp.membership_id = m.id
                       AND mp.permission_key IN ('customize_storefront', 'manage_access_requests')
                       AND mp.allowed
                  )
            )
       );
$$;
REVOKE ALL ON FUNCTION public.b2b_can_manage_store_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_can_manage_store_access(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.b2b_can_manage_store_access(uuid) IS
  'Pode definir o modo de acesso da loja virtual: OWNER, administrador da plataforma ou membro ativo com a permissao explicita customize_storefront / manage_access_requests.';

CREATE OR REPLACE FUNCTION public.b2b_set_store_access_mode(
  p_company_id uuid,
  p_mode       text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mode text := lower(btrim(COALESCE(p_mode, '')));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'E necessario estar autenticado para alterar o acesso da loja virtual.'
      USING ERRCODE = '42501';
  END IF;

  IF v_mode NOT IN ('public', 'approval') THEN
    RAISE EXCEPTION 'Modo de acesso invalido: %. Use "public" (livre) ou "approval" (apenas com autorizacao).', p_mode
      USING ERRCODE = '22023';
  END IF;

  IF NOT public.b2b_can_manage_store_access(p_company_id) THEN
    RAISE EXCEPTION 'Apenas o dono da distribuidora ou um usuario autorizado pode alterar o acesso da loja virtual.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.companies
     SET store_access_mode = v_mode,
         updated_at = now()
   WHERE id = p_company_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Empresa nao encontrada.' USING ERRCODE = '22023';
  END IF;

  RETURN v_mode;
END;
$$;
REVOKE ALL ON FUNCTION public.b2b_set_store_access_mode(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_set_store_access_mode(uuid, text) TO authenticated, service_role;
COMMENT ON FUNCTION public.b2b_set_store_access_mode(uuid, text) IS
  'Define o modo de acesso da loja virtual (public | approval). Exige o dono da distribuidora ou um usuario explicitamente autorizado.';

CREATE OR REPLACE FUNCTION public.protect_company_store_access_mode()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.store_access_mode IS DISTINCT FROM OLD.store_access_mode
     AND coalesce(auth.role(), 'service_role') <> 'service_role'
     AND NOT COALESCE(public.has_role(auth.uid(), 'admin'), false)
     AND NOT public.b2b_can_manage_store_access(NEW.id) THEN
    RAISE EXCEPTION 'Apenas o dono da distribuidora ou um usuario autorizado pode alterar o modo de acesso da loja virtual.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.protect_company_store_access_mode() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS protect_company_store_access_mode ON public.companies;
CREATE TRIGGER protect_company_store_access_mode
  BEFORE UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.protect_company_store_access_mode();

CREATE OR REPLACE FUNCTION public.protect_company_store_type()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.store_type IS DISTINCT FROM OLD.store_type
     AND coalesce(auth.role(), 'service_role') <> 'service_role'
     AND NOT COALESCE(public.has_role(auth.uid(), 'admin'), false)
     AND NOT public.b2b_can_manage_store_access(NEW.id) THEN
    RAISE EXCEPTION 'Apenas o dono da distribuidora ou um usuario autorizado pode alterar o tipo da loja virtual.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.protect_company_store_type() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS protect_company_store_type ON public.companies;
CREATE TRIGGER protect_company_store_type
  BEFORE UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.protect_company_store_type();
