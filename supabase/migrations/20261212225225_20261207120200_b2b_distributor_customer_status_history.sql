CREATE TABLE IF NOT EXISTS public.distributor_customer_status_history (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  distributor_customer_id uuid REFERENCES public.distributor_customers(id) ON DELETE CASCADE,
  company_id            uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  customer_id           uuid REFERENCES public.customer_profiles(id) ON DELETE SET NULL,
  customer_email        text,
  customer_name         text,
  previous_status       public.distributor_customer_status,
  new_status            public.distributor_customer_status NOT NULL,
  decided_by            uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_by_name       text,
  reason                text,
  created_at            timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.distributor_customer_status_history IS 'Historico de alteracoes de status do relacionamento lojista x distribuidora. Escrita exclusivamente por trigger.';

CREATE INDEX IF NOT EXISTS idx_distributor_customer_history_company_created
  ON public.distributor_customer_status_history (company_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_distributor_customer_history_link_created
  ON public.distributor_customer_status_history (distributor_customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_distributor_customer_history_customer
  ON public.distributor_customer_status_history (customer_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.b2b_log_distributor_customer_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_email      text;
  v_name       text;
  v_actor_name text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  SELECT cp.email, cp.name
    INTO v_email, v_name
    FROM public.customer_profiles cp
   WHERE cp.id = NEW.customer_id;

  SELECT p.name::text
    INTO v_actor_name
    FROM public.profiles p
   WHERE p.id = auth.uid();

  INSERT INTO public.distributor_customer_status_history (
    distributor_customer_id, company_id, customer_id, customer_email, customer_name,
    previous_status, new_status, decided_by, decided_by_name, reason
  ) VALUES (
    NEW.id, NEW.company_id, NEW.customer_id, v_email, v_name,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.status ELSE NULL END,
    NEW.status,
    CASE WHEN TG_OP = 'UPDATE' THEN NEW.decided_by ELSE NULL END,
    v_actor_name,
    NEW.decision_reason
  );

  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.b2b_log_distributor_customer_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_log_distributor_customer_status() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_b2b_log_distributor_customer_status ON public.distributor_customers;
CREATE TRIGGER trg_b2b_log_distributor_customer_status
  AFTER INSERT OR UPDATE ON public.distributor_customers
  FOR EACH ROW EXECUTE FUNCTION public.b2b_log_distributor_customer_status();

ALTER TABLE public.distributor_customer_status_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Lojista le o historico dos proprios vinculos" ON public.distributor_customer_status_history;
CREATE POLICY "Lojista le o historico dos proprios vinculos"
  ON public.distributor_customer_status_history FOR SELECT TO authenticated
  USING (public.b2b_owns_customer_profile(customer_id));

DROP POLICY IF EXISTS "Distribuidora le o historico da propria empresa" ON public.distributor_customer_status_history;
CREATE POLICY "Distribuidora le o historico da propria empresa"
  ON public.distributor_customer_status_history FOR SELECT TO authenticated
  USING (public.b2b_is_distributor_member(company_id));

REVOKE ALL ON public.distributor_customer_status_history FROM anon;
REVOKE ALL ON public.distributor_customer_status_history FROM authenticated;
GRANT SELECT ON public.distributor_customer_status_history TO authenticated;
GRANT ALL ON public.distributor_customer_status_history TO service_role;

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS customer_profile_id uuid
    REFERENCES public.customer_profiles(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.customers.customer_profile_id IS 'Perfil GLOBAL do lojista (public.customer_profiles.id). NULL = cadastro ainda nao reconciliado.';

CREATE INDEX IF NOT EXISTS idx_customers_customer_profile
  ON public.customers (customer_profile_id)
  WHERE customer_profile_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_company_customer_profile
  ON public.customers (company_id, customer_profile_id)
  WHERE customer_profile_id IS NOT NULL;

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
      RAISE EXCEPTION 'Este cadastro comercial ja esta associado a outro perfil global.'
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
