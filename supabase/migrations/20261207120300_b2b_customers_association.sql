-- =====================================================================
-- PORTAL B2B MULTIDISTRIBUIDORA — ETAPA 2 — migration 4/4
-- Associação com os clientes existentes + APIs de acesso
-- =====================================================================
--
-- OBJETIVO
--   1. Associar o cadastro comercial EXISTENTE (`public.customers`, 1.413
--      registros) ao perfil global do lojista, sem substituir nada:
--      a coluna nova é nullable e nasce NULL — nenhum cadastro é
--      trocado, renomeado ou duplicado, e o `id` histórico continua
--      valendo.
--   2. Regras anti-duplicidade:
--        - um lojista tem no máximo UM cadastro comercial por
--          distribuidora (`uq_customers_company_customer_profile`);
--        - um cadastro comercial não pode ser associado a dois perfis
--          globais diferentes (trigger de guarda).
--   3. APIs (RPC) de solicitação e de decisão, com a autorização
--      validada NO BANCO:
--        - `b2b_request_distributor_access`  (lojista solicita)
--        - `b2b_decide_distributor_access`    (OWNER da distribuidora decide)
--        - `b2b_claim_customer_profile`       (lojista associa o próprio
--                                               cadastro já existente)
--        - `b2b_associate_customer_profile`   (OWNER reconcilia um
--                                               cadastro da distribuidora
--                                               ao perfil global)
--   4. Views de leitura (security_invoker) para as telas do portal e
--      para a reconciliação de clientes.
--
-- COMPATIBILIDADE
--   `public.customers` só ganha uma coluna nullable e um índice.
--   Nenhuma linha é alterada, nenhum dado é excluído.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Coluna de associação no cadastro comercial existente
-- ---------------------------------------------------------------------
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS customer_profile_id uuid
    REFERENCES public.customer_profiles(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.customers.customer_profile_id IS
  'Perfil GLOBAL do lojista (public.customer_profiles.id). NULL = cadastro ainda não reconciliado. Não substitui o cadastro nem o histórico.';

-- Índices -------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_customers_customer_profile
  ON public.customers (customer_profile_id)
  WHERE customer_profile_id IS NOT NULL;

-- Anti-duplicidade: no máximo um cadastro comercial por lojista por
-- distribuidora.
CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_company_customer_profile
  ON public.customers (company_id, customer_profile_id)
  WHERE customer_profile_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- 2. Guarda de consistência do cadastro comercial
--    (um cadastro não pode ser atrelado a dois perfis globais)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_guard_customer_profile_link()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
BEGIN
  IF NEW.customer_profile_id IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
        FROM public.distributor_customers dc
       WHERE dc.linked_customer_id = NEW.id
         AND dc.customer_id IS DISTINCT FROM NEW.customer_profile_id
    ) THEN
      RAISE EXCEPTION 'Este cadastro comercial já está associado a outro perfil global.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.b2b_guard_customer_profile_link() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_guard_customer_profile_link() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_b2b_guard_customer_profile_link ON public.customers;
CREATE TRIGGER trg_b2b_guard_customer_profile_link
  BEFORE INSERT OR UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.b2b_guard_customer_profile_link();

-- ---------------------------------------------------------------------
-- 3. API: solicitação de acesso (lojista)
--    Idempotente: não duplica relacionamento nem renova pedido ativo.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_request_distributor_access(p_company_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_profile uuid;
  v_id      uuid;
  v_status  public.distributor_customer_status;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado para solicitar acesso.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.b2b_company_accepts_access_requests(p_company_id) THEN
    RAISE EXCEPTION 'Esta loja não está disponível para novas solicitações.'
      USING ERRCODE = '22023';
  END IF;

  v_profile := public.b2b_ensure_customer_profile();

  SELECT dc.id, dc.status INTO v_id, v_status
    FROM public.distributor_customers dc
   WHERE dc.company_id = p_company_id
     AND dc.customer_id = v_profile;

  IF v_id IS NOT NULL THEN
    IF v_status IN ('pending', 'approved') THEN
      RETURN v_id;            -- já está em curso ou já aprovado
    END IF;
    -- Rejeitado/bloqueado: reabre a solicitação (nova tentativa).
    UPDATE public.distributor_customers
       SET status = 'pending'::public.distributor_customer_status
     WHERE id = v_id;
    RETURN v_id;
  END IF;

  INSERT INTO public.distributor_customers (company_id, customer_id, status)
  VALUES (p_company_id, v_profile, 'pending'::public.distributor_customer_status)
  RETURNING id INTO v_id;

  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.b2b_request_distributor_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_request_distributor_access(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 4. API: decisão comercial (administrador da PRÓPRIA distribuidora)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_decide_distributor_access(
  p_link_id uuid,
  p_approved boolean,
  p_reason  text DEFAULT NULL
)
RETURNS public.distributor_customer_status
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_company uuid;
  v_status  public.distributor_customer_status;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado para decidir um acesso.'
      USING ERRCODE = '42501';
  END IF;

  SELECT dc.company_id INTO v_company
    FROM public.distributor_customers dc
   WHERE dc.id = p_link_id
     FOR UPDATE;

  IF v_company IS NULL THEN
    RAISE EXCEPTION 'Relacionamento inexistente.' USING ERRCODE = '22023';
  END IF;

  IF NOT public.b2b_can_decide_customer_access(v_company) THEN
    RAISE EXCEPTION 'Apenas o administrador desta distribuidora pode decidir o acesso.'
      USING ERRCODE = '42501';
  END IF;

  IF p_approved IS NULL THEN
    RAISE EXCEPTION 'Informe a decisão (aprovar ou rejeitar).'
      USING ERRCODE = '22023';
  END IF;

  IF NOT p_approved AND (p_reason IS NULL OR btrim(p_reason) = '') THEN
    RAISE EXCEPTION 'Informe o motivo da rejeição.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.distributor_customers
     SET status = CASE
                    WHEN p_approved THEN 'approved'::public.distributor_customer_status
                    ELSE 'rejected'::public.distributor_customer_status
                  END,
         decision_reason = NULLIF(btrim(COALESCE(p_reason, '')), '')
   WHERE id = p_link_id
  RETURNING status INTO v_status;

  RETURN v_status;
END $$;
REVOKE ALL ON FUNCTION public.b2b_decide_distributor_access(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_decide_distributor_access(uuid, boolean, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 5. API: o lojista associa o seu cadastro comercial já existente
--    (sem duplicar: reaproveita o `customers.id` original)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_claim_customer_profile(p_customer_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_profile uuid;
  v_company uuid;
  v_current uuid;
  v_link    uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado.' USING ERRCODE = '42501';
  END IF;

  v_profile := public.b2b_ensure_customer_profile();

  SELECT c.company_id, c.customer_profile_id INTO v_company, v_current
    FROM public.customers c
   WHERE c.id = p_customer_id;

  IF v_company IS NULL THEN
    RAISE EXCEPTION 'Cadastro comercial inexistente.' USING ERRCODE = '22023';
  END IF;

  IF v_current IS NOT NULL THEN
    IF v_current = v_profile THEN
      RETURN v_profile;
    END IF;
    RAISE EXCEPTION 'Este cadastro comercial já está associado a outro perfil global.'
      USING ERRCODE = '22023';
  END IF;

  SELECT dc.id INTO v_link
    FROM public.distributor_customers dc
   WHERE dc.company_id = v_company
     AND dc.customer_id = v_profile
     AND dc.status = 'approved'::public.distributor_customer_status;

  IF v_link IS NULL THEN
    RAISE EXCEPTION 'Você não tem acesso aprovado a esta distribuidora.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.customers
     SET customer_profile_id = v_profile
   WHERE id = p_customer_id
     AND customer_profile_id IS NULL;

  UPDATE public.distributor_customers
     SET linked_customer_id = p_customer_id
   WHERE id = v_link
     AND linked_customer_id IS NULL;

  RETURN v_profile;
END $$;
REVOKE ALL ON FUNCTION public.b2b_claim_customer_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_claim_customer_profile(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 6. API: o administrador da distribuidora reconcilia um cadastro
--    comercial existente ao perfil global do lojista
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_associate_customer_profile(
  p_customer_id        uuid,
  p_customer_profile_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_company uuid;
  v_link    uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'É necessário estar autenticado.' USING ERRCODE = '42501';
  END IF;

  SELECT c.company_id INTO v_company
    FROM public.customers c
   WHERE c.id = p_customer_id;

  IF v_company IS NULL THEN
    RAISE EXCEPTION 'Cadastro comercial inexistente.' USING ERRCODE = '22023';
  END IF;

  IF NOT public.b2b_can_decide_customer_access(v_company) THEN
    RAISE EXCEPTION 'Apenas o administrador desta distribuidora pode associar clientes.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.customer_profiles cp WHERE cp.id = p_customer_profile_id) THEN
    RAISE EXCEPTION 'Perfil global do lojista inexistente.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.customers
     SET customer_profile_id = p_customer_profile_id
   WHERE id = p_customer_id;

  SELECT dc.id INTO v_link
    FROM public.distributor_customers dc
   WHERE dc.company_id = v_company
     AND dc.customer_id = p_customer_profile_id;

  IF v_link IS NOT NULL THEN
    UPDATE public.distributor_customers
       SET linked_customer_id = p_customer_id
     WHERE id = v_link
       AND linked_customer_id IS NULL;
  END IF;

  RETURN p_customer_profile_id;
END $$;
REVOKE ALL ON FUNCTION public.b2b_associate_customer_profile(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_associate_customer_profile(uuid, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 7. Views de leitura (security_invoker: a RLS das tabelas base
--    continua valendo — nada é exposto além do que o papel enxerga)
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW public.b2b_distributor_customer_directory
WITH (security_invoker = true) AS
SELECT
  dc.id,
  dc.company_id,
  dc.customer_id,
  dc.linked_customer_id,
  dc.status,
  dc.requested_at,
  dc.approved_at,
  dc.rejected_at,
  dc.blocked_at,
  dc.decided_by,
  dc.decision_reason,
  dc.created_at,
  dc.updated_at,
  cp.email      AS customer_email,
  cp.name       AS customer_name,
  cp.company_name AS customer_company_name,
  cp.phone      AS customer_phone,
  cp.document   AS customer_document,
  cp.customer_type,
  cu.name       AS linked_customer_name,
  cu.customer_profile_id AS linked_customer_profile_id,
  co.name       AS company_name
FROM public.distributor_customers dc
JOIN public.customer_profiles cp ON cp.id = dc.customer_id
JOIN public.companies co ON co.id = dc.company_id
LEFT JOIN public.customers cu ON cu.id = dc.linked_customer_id;

COMMENT ON VIEW public.b2b_distributor_customer_directory IS
  'Relacionamentos comerciais visíveis para o tenant: o lojista vê os próprios vínculos e a distribuidora vê os vínculos da própria empresa.';

GRANT SELECT ON public.b2b_distributor_customer_directory TO authenticated;
REVOKE ALL ON public.b2b_distributor_customer_directory FROM anon;
GRANT ALL ON public.b2b_distributor_customer_directory TO service_role;

CREATE OR REPLACE VIEW public.b2b_customer_reconciliation_candidates
WITH (security_invoker = true) AS
SELECT
  c.id,
  c.company_id,
  c.name,
  c.email,
  c.phone,
  c.document,
  c.customer_type,
  c.price_list_id,
  c.customer_profile_id
FROM public.customers c
WHERE c.customer_profile_id IS NULL;

COMMENT ON VIEW public.b2b_customer_reconciliation_candidates IS
  'Cadastros comerciais ainda não reconciliados com um perfil global (visível apenas ao tenant da distribuidora, pela RLS de customers).';

GRANT SELECT ON public.b2b_customer_reconciliation_candidates TO authenticated;
REVOKE ALL ON public.b2b_customer_reconciliation_candidates FROM anon;
GRANT ALL ON public.b2b_customer_reconciliation_candidates TO service_role;
