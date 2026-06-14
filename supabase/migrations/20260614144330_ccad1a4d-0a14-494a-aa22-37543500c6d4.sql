
CREATE TABLE public.member_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id uuid NOT NULL REFERENCES public.memberships(id) ON DELETE CASCADE,
  permission_key text NOT NULL,
  allowed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (membership_id, permission_key)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.member_permissions TO authenticated;
GRANT ALL ON public.member_permissions TO service_role;

ALTER TABLE public.member_permissions ENABLE ROW LEVEL SECURITY;

-- Membro vê as próprias permissões; gestor vê de toda a empresa
CREATE POLICY "view own or owner of company"
ON public.member_permissions FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.memberships m
    WHERE m.id = member_permissions.membership_id
      AND (
        m.user_id = auth.uid()
        OR public.has_company_role(m.company_id, 'OWNER'::membership_role)
      )
  )
);

-- Apenas o gestor da empresa pode inserir/alterar/remover
CREATE POLICY "owner manages permissions"
ON public.member_permissions FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.memberships m
    WHERE m.id = member_permissions.membership_id
      AND public.has_company_role(m.company_id, 'OWNER'::membership_role)
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.memberships m
    WHERE m.id = member_permissions.membership_id
      AND public.has_company_role(m.company_id, 'OWNER'::membership_role)
  )
);

CREATE TRIGGER update_member_permissions_updated_at
BEFORE UPDATE ON public.member_permissions
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Helper: gestor sempre tem; vendedor depende do flag
CREATE OR REPLACE FUNCTION public.has_permission(_membership_id uuid, _key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    CASE
      WHEN EXISTS (
        SELECT 1 FROM public.memberships m
        WHERE m.id = _membership_id AND m.role = 'OWNER'::membership_role
      ) THEN true
      ELSE COALESCE((
        SELECT allowed FROM public.member_permissions
        WHERE membership_id = _membership_id AND permission_key = _key
      ), false)
    END
$$;
