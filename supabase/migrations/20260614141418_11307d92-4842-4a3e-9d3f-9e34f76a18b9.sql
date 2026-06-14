
-- Onda 1: corrigir vulnerabilidades em invites
-- C1: remover leitura pública direta da tabela invites (vazava emails/tokens)
DROP POLICY IF EXISTS "Anyone can view invite by token" ON public.invites;

-- C3: restringir WITH CHECK do UPDATE (antes era true, permitia mover convite entre empresas)
DROP POLICY IF EXISTS "Owners update invites" ON public.invites;
CREATE POLICY "Owners update invites"
ON public.invites
FOR UPDATE
TO authenticated
USING (has_company_role(company_id, 'OWNER'::membership_role) OR has_role(auth.uid(), 'admin'::user_role))
WITH CHECK (has_company_role(company_id, 'OWNER'::membership_role) OR has_role(auth.uid(), 'admin'::user_role));

-- Função pública (SECURITY DEFINER) para olhar convite pelo token,
-- retornando somente o necessário para a tela /invite — sem expor token/email em listagem.
CREATE OR REPLACE FUNCTION public.get_invite_by_token(_token text)
RETURNS TABLE (
  id uuid,
  email text,
  role membership_role,
  company_id uuid,
  status text,
  expires_at timestamptz,
  company_name text,
  company_slug text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT i.id, i.email, i.role, i.company_id, i.status, i.expires_at,
         c.name, c.slug
  FROM public.invites i
  LEFT JOIN public.companies c ON c.id = i.company_id
  WHERE i.token = _token
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.get_invite_by_token(text) TO anon, authenticated;

-- C2: aceitação de convite valida que o e-mail logado bate com o e-mail do convite
CREATE OR REPLACE FUNCTION public.accept_invite(_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invite public.invites%ROWTYPE;
  v_user_email text;
  v_slug text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000';
  END IF;

  SELECT email INTO v_user_email FROM auth.users WHERE id = auth.uid();

  SELECT * INTO v_invite FROM public.invites WHERE token = _token;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invite_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_invite.status <> 'PENDING' THEN
    RAISE EXCEPTION 'invite_not_pending' USING ERRCODE = 'P0001';
  END IF;

  IF v_invite.expires_at < now() THEN
    RAISE EXCEPTION 'invite_expired' USING ERRCODE = 'P0001';
  END IF;

  IF lower(v_invite.email) <> lower(v_user_email) THEN
    RAISE EXCEPTION 'invite_email_mismatch' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.memberships (user_id, company_id, role, status)
  VALUES (auth.uid(), v_invite.company_id, v_invite.role, 'ACTIVE')
  ON CONFLICT (user_id, company_id)
  DO UPDATE SET role = EXCLUDED.role, status = 'ACTIVE';

  UPDATE public.invites SET status = 'ACCEPTED' WHERE id = v_invite.id;

  SELECT slug INTO v_slug FROM public.companies WHERE id = v_invite.company_id;

  RETURN jsonb_build_object('company_id', v_invite.company_id, 'slug', v_slug);
END;
$$;

GRANT EXECUTE ON FUNCTION public.accept_invite(text) TO authenticated;
