CREATE TYPE public.distributor_customer_status AS ENUM ('pending', 'approved', 'rejected', 'blocked');

COMMENT ON TYPE public.distributor_customer_status IS 'Status do relacionamento comercial lojista x distribuidora: pending, approved, rejected, blocked.';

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
  CONSTRAINT distributor_customers_company_customer_unique UNIQUE (company_id, customer_id),
  CONSTRAINT distributor_customers_status_timestamps_chk CHECK (
    (status <> 'approved' OR approved_at IS NOT NULL)
    AND (status <> 'rejected' OR rejected_at  IS NOT NULL)
    AND (status <> 'blocked'  OR blocked_at   IS NOT NULL)
  )
);

COMMENT ON TABLE public.distributor_customers IS 'Relacionamento comercial entre um lojista (perfil global) e UMA distribuidora.';
COMMENT ON COLUMN public.distributor_customers.customer_id IS 'Perfil GLOBAL do lojista (public.customer_profiles.id).';
COMMENT ON COLUMN public.distributor_customers.linked_customer_id IS 'Cadastro comercial existente na distribuidora (public.customers.id).';

CREATE UNIQUE INDEX IF NOT EXISTS uq_distributor_customers_linked_customer
  ON public.distributor_customers (company_id, linked_customer_id)
  WHERE linked_customer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_distributor_customers_company_status
  ON public.distributor_customers (company_id, status);

CREATE INDEX IF NOT EXISTS idx_distributor_customers_customer
  ON public.distributor_customers (customer_id, status);

DROP TRIGGER IF EXISTS update_distributor_customers_updated_at ON public.distributor_customers;
CREATE TRIGGER update_distributor_customers_updated_at
  BEFORE UPDATE ON public.distributor_customers
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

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
      RAISE EXCEPTION 'A distribuidora do relacionamento nao pode ser alterada.'
        USING ERRCODE = '22023';
    END IF;
    IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
      RAISE EXCEPTION 'O lojista do relacionamento nao pode ser alterado.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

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
      RAISE EXCEPTION 'O cadastro comercial ja esta associado a outro perfil global.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  v_new_status := NEW.status;

  IF TG_OP = 'INSERT' THEN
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
    IF NOT (
         (v_old_status = 'pending'  AND v_new_status IN ('approved', 'rejected', 'blocked'))
      OR (v_old_status = 'approved' AND v_new_status IN ('blocked', 'rejected', 'pending'))
      OR (v_old_status = 'rejected' AND v_new_status IN ('pending', 'approved', 'blocked'))
      OR (v_old_status = 'blocked'  AND v_new_status IN ('pending', 'approved', 'rejected'))
    ) THEN
      RAISE EXCEPTION 'Transicao de status nao permitida: % -> %.', v_old_status, v_new_status
        USING ERRCODE = '22023';
    END IF;

    IF v_new_status = 'pending' THEN
      NEW.requested_at := now();
      NEW.decided_by   := NULL;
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

DROP POLICY IF EXISTS "Distribuidora le o perfil do lojista vinculado" ON public.customer_profiles;
CREATE POLICY "Distribuidora le o perfil do lojista vinculado"
  ON public.customer_profiles FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1
      FROM public.distributor_customers dc
     WHERE dc.customer_id = customer_profiles.id
       AND public.b2b_is_distributor_member(dc.company_id)
  ));

REVOKE ALL ON public.distributor_customers FROM anon;
REVOKE ALL ON public.distributor_customers FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.distributor_customers TO authenticated;
GRANT ALL ON public.distributor_customers TO service_role;
