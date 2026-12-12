CREATE TABLE IF NOT EXISTS public.customer_profiles (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  email         text NOT NULL,
  name          text NOT NULL,
  company_name  text,
  phone         text,
  document      text,
  customer_type text CHECK (customer_type IN ('PF', 'PJ')),
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_profiles_name_not_blank CHECK (btrim(name) <> '')
);

COMMENT ON TABLE public.customer_profiles IS 'Perfil GLOBAL do lojista (portal B2B). Vinculado a auth.users, sem company_id e sem memberships.';
COMMENT ON COLUMN public.customer_profiles.user_id IS 'Usuario do Supabase Auth. Unico: uma conta = um perfil global do lojista.';
COMMENT ON COLUMN public.customer_profiles.email IS 'E-mail do lojista (identidade global unica, indexado por lower(email)).';
COMMENT ON COLUMN public.customer_profiles.status IS 'active = lojista operable; blocked = bloqueio global.';

CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_profiles_email_lower
  ON public.customer_profiles (lower(email));

CREATE INDEX IF NOT EXISTS idx_customer_profiles_document
  ON public.customer_profiles (document)
  WHERE document IS NOT NULL;

DROP TRIGGER IF EXISTS update_customer_profiles_updated_at ON public.customer_profiles;
CREATE TRIGGER update_customer_profiles_updated_at
  BEFORE UPDATE ON public.customer_profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.b2b_current_customer_profile()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public AS $$
  SELECT cp.id
    FROM public.customer_profiles cp
   WHERE cp.user_id = auth.uid()
   LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.b2b_current_customer_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_current_customer_profile() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.b2b_owns_customer_profile(p_customer_profile_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.customer_profiles cp
     WHERE cp.id = p_customer_profile_id
       AND cp.user_id = auth.uid()
  );
$$;
REVOKE ALL ON FUNCTION public.b2b_owns_customer_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_owns_customer_profile(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.b2b_company_accepts_access_requests(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.companies c
     WHERE c.id = p_company_id
       AND COALESCE(c.store_enabled, false) = true
       AND COALESCE(c.access_blocked, false) = false
  );
$$;
REVOKE ALL ON FUNCTION public.b2b_company_accepts_access_requests(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_company_accepts_access_requests(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.b2b_ensure_customer_profile()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_id    uuid;
  v_email text;
  v_name  text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'E necessario estar autenticado para usar o portal B2B.'
      USING ERRCODE = '42501';
  END IF;

  SELECT cp.id INTO v_id
    FROM public.customer_profiles cp
   WHERE cp.user_id = v_uid;

  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  SELECT u.email,
         COALESCE(p.name, u.raw_user_meta_data ->> 'full_name', u.email)
    INTO v_email, v_name
    FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
   WHERE u.id = v_uid;

  IF v_email IS NULL OR btrim(v_email) = '' THEN
    RAISE EXCEPTION 'A conta do lojista nao possui e-mail valido.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.customer_profiles (user_id, email, name)
  VALUES (
    v_uid,
    lower(btrim(v_email)),
    COALESCE(NULLIF(btrim(v_name), ''), lower(btrim(v_email)))
  )
  ON CONFLICT (user_id) DO UPDATE SET updated_at = now()
  RETURNING id INTO v_id;

  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.b2b_ensure_customer_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_ensure_customer_profile() TO authenticated, service_role;

ALTER TABLE public.customer_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Lojista le o proprio perfil global" ON public.customer_profiles;
CREATE POLICY "Lojista le o proprio perfil global"
  ON public.customer_profiles FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Lojista cria o proprio perfil global" ON public.customer_profiles;
CREATE POLICY "Lojista cria o proprio perfil global"
  ON public.customer_profiles FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Lojista atualiza o proprio perfil global" ON public.customer_profiles;
CREATE POLICY "Lojista atualiza o proprio perfil global"
  ON public.customer_profiles FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

REVOKE ALL ON public.customer_profiles FROM anon;
REVOKE ALL ON public.customer_profiles FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.customer_profiles TO authenticated;
GRANT ALL ON public.customer_profiles TO service_role;
