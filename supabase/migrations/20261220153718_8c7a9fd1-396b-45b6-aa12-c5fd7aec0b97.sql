-- Administrador suspenso nao conserva privilegios em sessoes ja emitidas.
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.user_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (_user_id = auth.uid() OR coalesce(auth.role(), '') = 'service_role')
     AND EXISTS (
       SELECT 1 FROM public.profiles
       WHERE id = _user_id AND role = _role AND COALESCE(suspended, false) = false
     )
$$;
REVOKE ALL ON FUNCTION public.has_role(uuid, public.user_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.user_role) TO authenticated, service_role;

-- A leitura publica nao depende de funcoes reservadas a usuarios autenticados.
DROP POLICY IF EXISTS "Public read active companies" ON public.companies;
CREATE POLICY "Public read active companies" ON public.companies
FOR SELECT TO anon USING (NOT COALESCE(access_blocked, false));
CREATE POLICY "Authenticated read active companies" ON public.companies
FOR SELECT TO authenticated USING (
  NOT COALESCE(access_blocked, false)
  OR public.is_member_of(id)
  OR COALESCE(public.has_role(auth.uid(), 'admin'), false)
);

-- Preco negociado exige perfil global ativo e vinculo aprovado.
CREATE OR REPLACE FUNCTION public.b2b_can_view_protected_price(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.distributor_customers dc
      JOIN public.customer_profiles cp ON cp.id = dc.customer_id
     WHERE dc.company_id = p_company_id
       AND cp.user_id = auth.uid()
       AND COALESCE(cp.status, 'active') <> 'blocked'
       AND dc.status = 'approved'
  )
$$;
REVOKE ALL ON FUNCTION public.b2b_can_view_protected_price(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_can_view_protected_price(uuid) TO authenticated, service_role;

-- Acesso a loja privada tambem honra o bloqueio global no vinculo novo.
CREATE OR REPLACE FUNCTION public.b2b_store_private_access_granted(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.has_role(auth.uid(), 'admin'), false)
    OR public.is_member_of(p_company_id)
    OR (
      auth.uid() IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.distribuidor_lojistas dl
        WHERE dl.distribuidor_id = p_company_id
          AND dl.usuario_id = auth.uid()
          AND dl.status = 'aprovado'
          AND NOT EXISTS (
            SELECT 1 FROM public.customer_profiles cp
            WHERE cp.user_id = auth.uid() AND cp.status = 'blocked'
          )
      )
    )
    OR (
      auth.uid() IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.customer_profiles cp
        JOIN public.distributor_customers dc ON dc.customer_id = cp.id
        WHERE cp.user_id = auth.uid()
          AND COALESCE(cp.status, 'active') <> 'blocked'
          AND dc.company_id = p_company_id
          AND dc.status = 'approved'
      )
    )
$$;
REVOKE ALL ON FUNCTION public.b2b_store_private_access_granted(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_store_private_access_granted(uuid) TO anon, authenticated, service_role;

-- Acesso ao catalogo com aprovacao aceita somente vinculos aprovados e ativos.
CREATE OR REPLACE FUNCTION public.b2b_store_access_granted(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN public.b2b_store_access_mode(p_company_id) = 'approval' THEN
      COALESCE(public.has_role(auth.uid(), 'admin'), false)
      OR public.is_member_of(p_company_id)
      OR EXISTS (
        SELECT 1 FROM public.distributor_customers dc
        JOIN public.customer_profiles cp ON cp.id = dc.customer_id
        WHERE dc.company_id = p_company_id
          AND dc.status = 'approved'
          AND cp.user_id = auth.uid()
          AND COALESCE(cp.status, 'active') <> 'blocked'
      )
      OR EXISTS (
        SELECT 1 FROM public.distribuidor_lojistas dl
        WHERE dl.distribuidor_id = p_company_id
          AND dl.usuario_id = auth.uid()
          AND dl.status = 'aprovado'
          AND NOT EXISTS (
            SELECT 1 FROM public.customer_profiles cp
            WHERE cp.user_id = auth.uid() AND cp.status = 'blocked'
          )
      )
    ELSE true
  END
$$;
REVOKE ALL ON FUNCTION public.b2b_store_access_granted(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_store_access_granted(uuid) TO anon, authenticated, service_role;

-- Toda RPC mascarada que usa este helper passa a exigir a aprovacao no banco.
CREATE OR REPLACE FUNCTION public.loja_catalogo_acesso(p_empresa_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_enabled boolean;
  v_bloqueada boolean;
BEGIN
  IF p_empresa_id IS NULL THEN RETURN false; END IF;
  SELECT COALESCE(c.store_enabled, true), COALESCE(c.access_blocked, false)
    INTO v_enabled, v_bloqueada
    FROM public.companies c WHERE c.id = p_empresa_id;
  IF NOT FOUND OR COALESCE(v_bloqueada, false) THEN RETURN false; END IF;
  RETURN COALESCE(v_enabled, true) AND public.b2b_store_access_granted(p_empresa_id);
END
$$;
REVOKE ALL ON FUNCTION public.loja_catalogo_acesso(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_catalogo_acesso(uuid) TO anon, authenticated, service_role;

-- O estado de acesso nao revela o nome de uma empresa bloqueada a terceiros.
CREATE OR REPLACE FUNCTION public.b2b_customer_access_state(p_company_id uuid)
RETURNS TABLE (
  status text, decision_reason text, previous_reason text,
  requested_at timestamptz, decided_at timestamptz, attempts integer,
  can_request boolean, company_name text, company_accepts_requests boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile uuid; v_link uuid; v_status public.distributor_customer_status;
  v_reason text; v_requested_at timestamptz; v_approved_at timestamptz;
  v_rejected_at timestamptz; v_blocked_at timestamptz; v_attempts integer := 0;
  v_previous_reason text; v_profile_state text; v_company_name text;
  v_accepts boolean := false; v_can_request boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'E necessario estar autenticado para consultar o acesso.' USING ERRCODE = '42501';
  END IF;
  SELECT c.name INTO v_company_name FROM public.companies c
   WHERE c.id = p_company_id
     AND (NOT COALESCE(c.access_blocked, false)
          OR public.is_member_of(c.id)
          OR COALESCE(public.has_role(auth.uid(), 'admin'), false));
  v_accepts := public.b2b_company_accepts_access_requests(p_company_id);
  v_profile := public.b2b_current_customer_profile();
  IF v_profile IS NOT NULL THEN
    SELECT cp.status INTO v_profile_state FROM public.customer_profiles cp WHERE cp.id = v_profile;
    SELECT dc.id, dc.status, dc.decision_reason, dc.requested_at,
           dc.approved_at, dc.rejected_at, dc.blocked_at
      INTO v_link, v_status, v_reason, v_requested_at, v_approved_at, v_rejected_at, v_blocked_at
      FROM public.distributor_customers dc
     WHERE dc.company_id = p_company_id AND dc.customer_id = v_profile LIMIT 1;
    IF v_link IS NOT NULL THEN
      SELECT count(*)::integer INTO v_attempts FROM public.distributor_customer_status_history h
       WHERE h.distributor_customer_id = v_link AND h.new_status = 'pending';
      SELECT h.reason INTO v_previous_reason FROM public.distributor_customer_status_history h
       WHERE h.distributor_customer_id = v_link AND h.new_status = 'rejected'
       ORDER BY h.created_at DESC LIMIT 1;
    END IF;
  END IF;
  IF v_accepts AND COALESCE(v_profile_state, 'active') <> 'blocked'
     AND (v_status IS NULL OR v_status = 'rejected') THEN v_can_request := true; END IF;
  RETURN QUERY SELECT COALESCE(v_status::text, 'none'), v_reason, v_previous_reason,
    v_requested_at, COALESCE(v_approved_at, v_rejected_at, v_blocked_at),
    v_attempts, v_can_request, v_company_name, v_accepts;
END
$$;
REVOKE ALL ON FUNCTION public.b2b_customer_access_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_customer_access_state(uuid) TO authenticated, service_role;

-- O lojista pode editar seus dados, mas nunca o proprio bloqueio global.
CREATE OR REPLACE FUNCTION public.protect_customer_profile_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status
     AND COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'A situacao da conta so pode ser alterada pela distribuidora.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS protect_customer_profile_status ON public.customer_profiles;
CREATE TRIGGER protect_customer_profile_status
BEFORE UPDATE ON public.customer_profiles
FOR EACH ROW EXECUTE FUNCTION public.protect_customer_profile_status();

-- Empresa bloqueada: membros nao leem produtos pelo acesso direto.
DROP POLICY IF EXISTS "Members view visible company products" ON public.products;
CREATE POLICY "Members view visible company products" ON public.products
FOR SELECT TO authenticated USING (
  hidden = false AND public.is_member_of(company_id)
  AND EXISTS (SELECT 1 FROM public.companies c WHERE c.id = company_id AND NOT COALESCE(c.access_blocked, false))
);
DROP POLICY IF EXISTS "Managers view hidden company products" ON public.products;
CREATE POLICY "Managers view hidden company products" ON public.products
FOR SELECT TO authenticated USING (
  hidden = true AND app_private.has_company_management(company_id)
  AND EXISTS (SELECT 1 FROM public.companies c WHERE c.id = company_id AND NOT COALESCE(c.access_blocked, false))
);
DROP POLICY IF EXISTS "Public read non-hidden products" ON public.products;
CREATE POLICY "Public read non-hidden products" ON public.products
FOR SELECT TO anon, authenticated
USING (hidden = false AND public.loja_catalogo_acesso(company_id));

-- Painel de imagens: somente nomes e horarios das primeiras insercoes.
CREATE OR REPLACE FUNCTION public.company_image_upload_summary(
  _company uuid, _from timestamptz, _to timestamptz
)
RETURNS TABLE(user_name text, created_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH historico AS (
    SELECT a.*, row_number() OVER (PARTITION BY a.entity_id ORDER BY a.created_at, a.id) AS ordem
      FROM public.audit_log a
     WHERE a.company_id = _company AND a.action = 'product.image.upload'
       AND a.user_id IS NOT NULL AND a.entity_id IS NOT NULL
  )
  SELECT COALESCE(NULLIF(p.name, ''), NULLIF(h.user_name, ''), 'Usuário'), h.created_at
    FROM historico h LEFT JOIN public.profiles p ON p.id = h.user_id
   WHERE public.is_member_of(_company) AND h.ordem = 1
     AND COALESCE(h.metadata->>'had_previous_image', 'false') <> 'true'
     AND h.created_at >= _from AND h.created_at < _to
   ORDER BY h.created_at
$$;
REVOKE ALL ON FUNCTION public.company_image_upload_summary(uuid, timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.company_image_upload_summary(uuid, timestamptz, timestamptz) TO authenticated, service_role;

-- Verificacoes estruturais da correcao.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'protect_customer_profile_status') THEN
    RAISE EXCEPTION 'Falha ao instalar a protecao do perfil do lojista.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='company_image_upload_summary') THEN
    RAISE EXCEPTION 'Falha ao instalar a agregacao de imagens.';
  END IF;
END
$$;