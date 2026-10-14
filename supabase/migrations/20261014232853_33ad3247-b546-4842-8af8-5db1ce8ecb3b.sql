ALTER TABLE public.memberships ADD COLUMN IF NOT EXISTS is_manager boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS job_title text;
ALTER TABLE public.invites ADD COLUMN IF NOT EXISTS is_manager boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS job_title text;

CREATE OR REPLACE FUNCTION public.accept_invite(_token text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_invite public.invites%ROWTYPE;
  v_user_email text;
  v_slug text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000'; END IF;
  SELECT email INTO v_user_email FROM auth.users WHERE id = auth.uid();
  SELECT * INTO v_invite FROM public.invites WHERE token = _token;
  IF NOT FOUND THEN RAISE EXCEPTION 'invite_not_found' USING ERRCODE = 'P0002'; END IF;
  IF v_invite.status <> 'PENDING' THEN RAISE EXCEPTION 'invite_not_pending' USING ERRCODE = 'P0001'; END IF;
  IF v_invite.expires_at < now() THEN RAISE EXCEPTION 'invite_expired' USING ERRCODE = 'P0001'; END IF;
  IF lower(v_invite.email) <> lower(v_user_email) THEN RAISE EXCEPTION 'invite_email_mismatch' USING ERRCODE = 'P0001'; END IF;

  INSERT INTO public.memberships (user_id, company_id, role, status, is_manager, job_title)
  VALUES (auth.uid(), v_invite.company_id, v_invite.role, 'ACTIVE', v_invite.is_manager, v_invite.job_title)
  ON CONFLICT (user_id, company_id)
  DO UPDATE SET role = EXCLUDED.role, status = 'ACTIVE', is_manager = EXCLUDED.is_manager, job_title = EXCLUDED.job_title;

  UPDATE public.invites SET status = 'ACCEPTED' WHERE id = v_invite.id;
  SELECT slug INTO v_slug FROM public.companies WHERE id = v_invite.company_id;
  RETURN jsonb_build_object('company_id', v_invite.company_id, 'slug', v_slug);
END;
$function$;