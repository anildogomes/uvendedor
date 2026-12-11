-- =====================================================================
-- PORTAL B2B MULTIDISTRIBUIDORA — ETAPA 2 — migration 1/4
-- Identidade global do lojista: `public.customer_profiles`
-- =====================================================================
--
-- OBJETIVO
--   Um único perfil global por lojista, vinculado ao usuário do
--   Supabase Auth (`auth.users`). O perfil NÃO pertence a uma
--   distribuidora: não tem `company_id`, não gera `memberships` e não
--   recebe papel OWNER/SELLER. Uma conta = um perfil = acesso a N
--   distribuidoras, cada uma com seu próprio relacionamento comercial.
--
-- DECISÕES ESTRUTURAIS
--   1. `user_id` NOT NULL + UNIQUE -> uma conta Auth, um perfil.
--      Impede duplicidade de contas de lojista.
--   2. `email` com índice único sobre `lower(email)` -> a identidade
--      global do lojista é única por e-mail, independente da empresa.
--   3. Nenhuma coluna de `company_id`: o perfil é GLOBAL.
--   4. O perfil guarda os dados cadastrais do lojista (nome, documento,
--      telefone, PF/PJ) uma única vez. Cada distribuidora mantém o seu
--      próprio cadastro comercial em `public.customers` (inalterado).
--   5. Exclusão só pelo `service_role` (o lojista não apaga o próprio
--      cadastro) -> preserva o histórico comercial.
--
-- COMPATIBILIDADE
--   Nenhuma tabela existente é alterada nesta migration. A associação
--   com `public.customers` e com `public.distributor_customers` é
--   feita nas migrations 2/4, 3/4 e 4/4.
--
-- IDEMPOTÊNCIA
--   Pode ser reexecutada com segurança (`IF NOT EXISTS` /
--   `CREATE OR REPLACE` / `DROP POLICY IF EXISTS`).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tabela do perfil global do lojista
-- ---------------------------------------------------------------------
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

COMMENT ON TABLE public.customer_profiles IS
  'Perfil GLOBAL do lojista (portal B2B). Vinculado a auth.users, sem company_id e sem memberships. Os relacionamentos comerciais com distribuidoras ficam em distributor_customers.';
COMMENT ON COLUMN public.customer_profiles.user_id IS
  'Usuário do Supabase Auth. Único: uma conta = um perfil global do lojista.';
COMMENT ON COLUMN public.customer_profiles.email IS
  'E-mail do lojista (identidade global única, indexado por lower(email)).';
COMMENT ON COLUMN public.customer_profiles.status IS
  'active = lojista operable; blocked = bloqueio global (loja na Distribuidora continua válida).';

-- Índices -------------------------------------------------------------
-- Identidade global única por e-mail (case-insensitive).
CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_profiles_email_lower
  ON public.customer_profiles (lower(email));

-- Apoio à reconciliação de cadastros comerciais (busca por documento).
CREATE INDEX IF NOT EXISTS idx_customer_profiles_document
  ON public.customer_profiles (document)
  WHERE document IS NOT NULL;

-- ---------------------------------------------------------------------
-- 2. Timestamp automático
-- ---------------------------------------------------------------------
DROP TRIGGER IF EXISTS update_customer_profiles_updated_at ON public.customer_profiles;
CREATE TRIGGER update_customer_profiles_updated_at
  BEFORE UPDATE ON public.customer_profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ---------------------------------------------------------------------
-- 3. Funções auxiliares (SECURITY DEFINER)
-- ---------------------------------------------------------------------
-- 3.1 Perfil global do usuário autenticado (NULL se ainda não existir).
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

-- 3.2 O usuário autenticado é o dono deste perfil global?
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

-- 3.3 A distribuidora aceita novas solicitações de acesso?
--     (loja habilitada, empresa não bloqueada)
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

-- 3.4 Garante (cria se faltar) o perfil global do lojista autenticado.
--     NUNCA cria usuário no Auth: apenas o perfil comercial global.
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
    RAISE EXCEPTION 'É necessário estar autenticado para usar o portal B2B.'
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
    RAISE EXCEPTION 'A conta do lojista não possui e-mail válido.'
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

-- ---------------------------------------------------------------------
-- 4. RLS — o lojista só enxerga o próprio perfil
-- ---------------------------------------------------------------------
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

-- DELETE: sem policy para `authenticated` (exclusão apenas pelo
-- service_role) -> preserva o histórico comercial do lojista.

-- ---------------------------------------------------------------------
-- 5. Privilégios
-- ---------------------------------------------------------------------
REVOKE ALL ON public.customer_profiles FROM anon;
REVOKE ALL ON public.customer_profiles FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.customer_profiles TO authenticated;
GRANT ALL ON public.customer_profiles TO service_role;
