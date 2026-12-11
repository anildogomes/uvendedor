-- =====================================================================
-- PORTAL B2B MULTIDISTRIBUIDORA — ETAPA 2 — migration 2/4
-- Relacionamento comercial: `public.distributor_customers`
-- =====================================================================
--
-- OBJETIVO
--   Um registro = o relacionamento entre UM lojista (perfil global) e
--   UMA distribuidora. O relacionamento é INDEPENDENTE por
--   distribuidora: status, timestamps e decisão são próprios de cada
--   par. A aprovação de uma distribuidora NÃO concede acesso às
--   demais (não existe herança nem cascata).
--
-- COLUNAS
--   id                  uuid PK
--   company_id          -> public.companies (a distribuidora)
--   customer_id         -> public.customer_profiles (o lojista global)
--   linked_customer_id  -> public.customers (cadastro comercial JÁ
--                         existente na distribuidora; NULL enquanto não
--                         houver associação — nada é substituído)
--   status              pending | approved | rejected | blocked
--   requested_at        última solicitação
--   approved_at         última aprovação
--   rejected_at         última rejeição
--   blocked_at          último bloqueio
--   decided_by          usuário que decidiu (auth.users)
--   decision_reason     motivo informado
--   created_at/updated_at
--
-- REGRAS
--   1. UNIQUE (company_id, customer_id) -> não existe relacionamento
--      duplicado entre a mesma distribuidora e o mesmo lojista.
--   2. Todo relacionamento nasce `pending` (decisão é sempre manual).
--   3. A decisão exige usuário administrativo da PRÓPRIA
--      distribuidora (`b2b_can_decide_customer_access`), validada no
--      banco — o frontend não decide nada.
--   4. `linked_customer_id` deve pertencer à mesma distribuidora e, se já
--      estiver associado, ao mesmo perfil global (trigger de guarda).
--   5. Nenhum DELETE por `authenticated`: o histórico comercial é
--      preservado.
--
-- COMPATIBILIDADE
--   Nenhuma tabela existente é alterada (o vínculo com o cadastro
--   comercial é feito na migration 4/4, que adiciona a coluna
--   `customers.customer_profile_id`).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Enum de status do relacionamento
-- ---------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_type t
      JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE t.typname = 'distributor_customer_status'
       AND n.nspname = 'public'
  ) THEN
    CREATE TYPE public.distributor_customer_status AS ENUM
      ('pending', 'approved', 'rejected', 'blocked');
  END IF;
END $$;

COMMENT ON TYPE public.distributor_customer_status IS
  'Status do relacionamento comercial lojista x distribuidora: pending (solicitado), approved (aprovado), rejected (rejeitado), blocked (bloqueado).';

-- ---------------------------------------------------------------------
-- 2. Tabela do relacionamento comercial
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.distributor_customers (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id         uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  customer_id        uuid NOT NULL REFERENCES public.customer_profiles(id) ON DELETE CASCADE,
  linked_customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  status             public.distributor_customer_status NOT NULL DEFAULT 'pending',
  requested_at       timestamptz NOT NULL DEFAULT now(),
  approved_at        timestamptz,
  rejected_at        timestamptz,
  blocked_at         timestamptz,
  decided_by         uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decision_reason    text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT distributor_customers_company_customer_unique
    UNIQUE (company_id, customer_id),
  CONSTRAINT distributor_customers_status_timestamps_chk CHECK (
    (status <> 'approved' OR approved_at IS NOT NULL)
    AND (status <> 'rejected' OR rejected_at  IS NOT NULL)
    AND (status <> 'blocked'  OR blocked_at   IS NOT NULL)
  )
);

COMMENT ON TABLE public.distributor_customers IS
  'Relacionamento comercial entre um lojista (perfil global) e UMA distribuidora. Status independente por distribuidora; decisão sempre manual.';
COMMENT ON COLUMN public.distributor_customers.customer_id IS
  'Perfil GLOBAL do lojista (public.customer_profiles.id) — não é o cadastro comercial da distribuidora.';
COMMENT ON COLUMN public.distributor_customers.linked_customer_id IS
  'Cadastro comercial existente na distribuidora (public.customers.id). NULL enquanto não houver associação — nenhum cadastro existente é substituído.';
COMMENT ON COLUMN public.distributor_customers.status IS
  'pending = aguardando decisão manual; approved = acesso liberado nesta distribuidora; rejected = recusado; blocked = bloqueado.';

-- Índices -------------------------------------------------------------
-- Um cadastro comercial por lojista por distribuidora (anti-duplicidade).
CREATE UNIQUE INDEX IF NOT EXISTS uq_distributor_customers_linked_customer
  ON public.distributor_customers (company_id, linked_customer_id)
  WHERE linked_customer_id IS NOT NULL;

-- Fila de trabalho da distribuidora (pendências).
CREATE INDEX IF NOT EXISTS idx_distributor_customers_company_status
  ON public.distributor_customers (company_id, status);

-- "Minhas lojas" do lojista.
CREATE INDEX IF NOT EXISTS idx_distributor_customers_customer
  ON public.distributor_customers (customer_id, status);

-- ---------------------------------------------------------------------
-- 3. Timestamp automático
-- ---------------------------------------------------------------------
DROP TRIGGER IF EXISTS update_distributor_customers_updated_at ON public.distributor_customers;
CREATE TRIGGER update_distributor_customers_updated_at
  BEFORE UPDATE ON public.distributor_customers
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ---------------------------------------------------------------------
-- 4. Autorização da decisão (validada no banco)
-- ---------------------------------------------------------------------
-- 4.1 Apenas o OWNER da PRÓPRIA distribuidora decide o acesso.
CREATE OR REPLACE FUNCTION public.b2b_can_decide_customer_access(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.memberships m
     WHERE m.company_id = p_company_id
       AND m.user_id = auth.uid()
       AND m.status = 'ACTIVE'
       AND m.role = 'OWNER'
  );
$$;
REVOKE ALL ON FUNCTION public.b2b_can_decide_customer_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_can_decide_customer_access(uuid) TO authenticated, service_role;

-- 4.2 O usuário autenticado é membro ativo desta distribuidora?
CREATE OR REPLACE FUNCTION public.b2b_is_distributor_member(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.memberships m
     WHERE m.company_id = p_company_id
       AND m.user_id = auth.uid()
       AND m.status = 'ACTIVE'
  );
$$;
REVOKE ALL ON FUNCTION public.b2b_is_distributor_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_is_distributor_member(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 5. Guarda de integridade do relacionamento
--    (fonte da verdade: banco)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_distributor_customers_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_cust_company uuid;
  v_cust_profile  uuid;
  v_old_status    public.distributor_customer_status;
  v_new_status    public.distributor_customer_status;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN
      RAISE EXCEPTION 'A distribuidora do relacionamento não pode ser alterada.'
        USING ERRCODE = '22023';
    END IF;
    IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
      RAISE EXCEPTION 'O lojista do relacionamento não pode ser alterado.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  -- O cadastro comercial vinculado (quando houver) precisa ser da MESMA
  -- distribuidora e não pode estar atrelado a outro perfil global.
  IF NEW.linked_customer_id IS NOT NULL THEN
    SELECT c.company_id, c.customer_profile_id
      INTO v_cust_company, v_cust_profile
      FROM public.customers c
     WHERE c.id = NEW.linked_customer_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Cadastro comercial inexistente.'
        USING ERRCODE = '22023';
    END IF;

    IF v_cust_company <> NEW.company_id THEN
      RAISE EXCEPTION 'O cadastro comercial informado pertence a outra distribuidora.'
        USING ERRCODE = '22023';
    END IF;

    IF v_cust_profile IS NOT NULL AND v_cust_profile <> NEW.customer_id THEN
      RAISE EXCEPTION 'O cadastro comercial já está associado a outro perfil global.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  v_new_status := NEW.status;

  IF TG_OP = 'INSERT' THEN
    -- Toda solicitação nasce PENDENTE: a aprovação é sempre manual.
    NEW.status := 'pending'::public.distributor_customer_status;
    NEW.requested_at := COALESCE(NEW.requested_at, now());
    NEW.approved_at  := NULL;
    NEW.rejected_at  := NULL;
    NEW.blocked_at   := NULL;
    NEW.decided_by   := NULL;
    NEW.decision_reason := NULL;
    RETURN NEW;
  END IF;

  v_old_status := OLD.status;

  IF v_new_status IS DISTINCT FROM v_old_status THEN
    -- Transições permitidas (decisões explícitas do administrador).
    IF NOT (
         (v_old_status = 'pending'  AND v_new_status IN ('approved', 'rejected', 'blocked'))
      OR (v_old_status = 'approved' AND v_new_status IN ('blocked', 'rejected', 'pending'))
      OR (v_old_status = 'rejected' AND v_new_status IN ('pending', 'approved', 'blocked'))
      OR (v_old_status = 'blocked'  AND v_new_status IN ('pending', 'approved', 'rejected'))
    ) THEN
      RAISE EXCEPTION 'Transição de status não permitida: % -> %.', v_old_status, v_new_status
        USING ERRCODE = '22023';
    END IF;

    IF v_new_status = 'pending' THEN
      -- Nova solicitação: zera a marcação da decisão anterior.
      NEW.requested_at    := now();
      NEW.decided_by      := NULL;
      NEW.decision_reason := NULL;
    ELSE
      NEW.decided_by := auth.uid();
      CASE v_new_status
        WHEN 'approved' THEN NEW.approved_at := now();
        WHEN 'rejected' THEN NEW.rejected_at := now();
        WHEN 'blocked'  THEN NEW.blocked_at  := now();
      END CASE;
    END IF;
  END IF;

  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.b2b_distributor_customers_guard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_distributor_customers_guard() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_b2b_distributor_customers_guard ON public.distributor_customers;
CREATE TRIGGER trg_b2b_distributor_customers_guard
  BEFORE INSERT OR UPDATE ON public.distributor_customers
  FOR EACH ROW EXECUTE FUNCTION public.b2b_distributor_customers_guard();

-- ---------------------------------------------------------------------
-- 6. RLS
--    - o lojista enxerga os PRÓPRIOS relacionamentos;
--    - a distribuidora enxerga os relacionamentos da PRÓPRIA empresa;
--    - a decisão é da distribuidora (OWNER), com validação no banco.
-- ---------------------------------------------------------------------
ALTER TABLE public.distributor_customers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Lojista le os proprios relacionamentos" ON public.distributor_customers;
CREATE POLICY "Lojista le os proprios relacionamentos"
  ON public.distributor_customers FOR SELECT TO authenticated
  USING (public.b2b_owns_customer_profile(customer_id));

DROP POLICY IF EXISTS "Distribuidora le os relacionamentos da propria empresa" ON public.distributor_customers;
CREATE POLICY "Distribuidora le os relacionamentos da propria empresa"
  ON public.distributor_customers FOR SELECT TO authenticated
  USING (public.b2b_is_distributor_member(company_id));

DROP POLICY IF EXISTS "Lojista solicita acesso a uma distribuidora" ON public.distributor_customers;
CREATE POLICY "Lojista solicita acesso a uma distribuidora"
  ON public.distributor_customers FOR INSERT TO authenticated
  WITH CHECK (
    public.b2b_owns_customer_profile(customer_id)
    AND status = 'pending'
    AND public.b2b_company_accepts_access_requests(company_id)
  );

DROP POLICY IF EXISTS "Administrador da distribuidora decide o acesso" ON public.distributor_customers;
CREATE POLICY "Administrador da distribuidora decide o acesso"
  ON public.distributor_customers FOR UPDATE TO authenticated
  USING (public.b2b_can_decide_customer_access(company_id))
  WITH CHECK (public.b2b_can_decide_customer_access(company_id));

-- DELETE: sem policy para `authenticated` (exclusão apenas pelo
-- service_role) -> o histórico comercial do lojista é preservado.

-- ---------------------------------------------------------------------
-- 7. A distribuidora também enxerga o perfil global do lojista vinculado
--    (para decidir a solicitação).
-- ---------------------------------------------------------------------
DROP POLICY IF EXISTS "Distribuidora le o perfil do lojista vinculado" ON public.customer_profiles;
CREATE POLICY "Distribuidora le o perfil do lojista vinculado"
  ON public.customer_profiles FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1
      FROM public.distributor_customers dc
     WHERE dc.customer_id = customer_profiles.id
       AND public.b2b_is_distributor_member(dc.company_id)
  ));

-- ---------------------------------------------------------------------
-- 8. Privilégios
-- ---------------------------------------------------------------------
REVOKE ALL ON public.distributor_customers FROM anon;
REVOKE ALL ON public.distributor_customers FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.distributor_customers TO authenticated;
GRANT ALL ON public.distributor_customers TO service_role;
