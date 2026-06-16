
CREATE TYPE public.service_type AS ENUM ('venda','financeiro','suporte','prospeccao');
CREATE TYPE public.service_channel AS ENUM ('telefone','whatsapp','presencial_interno','presencial_externo');
CREATE TYPE public.service_status AS ENUM ('aberto','em_andamento','aguardando_retorno','concluido');
CREATE TYPE public.service_result AS ENUM ('sem_resposta','interessado','negociando','venda_concluida','nao_interessado');

CREATE TABLE public.service_interactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  prospect_name text,
  prospect_phone text,
  type public.service_type NOT NULL DEFAULT 'venda',
  channel public.service_channel NOT NULL DEFAULT 'telefone',
  status public.service_status NOT NULL DEFAULT 'aberto',
  result public.service_result,
  subject text,
  description text,
  assigned_to uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  last_contact_at timestamptz,
  scheduled_at timestamptz,
  completed_at timestamptz,
  visit_address text,
  check_in_at timestamptz,
  check_out_at timestamptz,
  visit_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_service_interactions_company_status ON public.service_interactions(company_id, status);
CREATE INDEX idx_service_interactions_company_scheduled ON public.service_interactions(company_id, scheduled_at);
CREATE INDEX idx_service_interactions_company_customer ON public.service_interactions(company_id, customer_id);
CREATE INDEX idx_service_interactions_company_assigned ON public.service_interactions(company_id, assigned_to);
CREATE INDEX idx_service_interactions_company_channel ON public.service_interactions(company_id, channel);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.service_interactions TO authenticated;
GRANT ALL ON public.service_interactions TO service_role;

ALTER TABLE public.service_interactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view company interactions"
  ON public.service_interactions FOR SELECT TO authenticated
  USING (public.is_member_of(company_id));

CREATE POLICY "Members can insert company interactions"
  ON public.service_interactions FOR INSERT TO authenticated
  WITH CHECK (public.is_member_of(company_id));

CREATE POLICY "Members can update company interactions"
  ON public.service_interactions FOR UPDATE TO authenticated
  USING (public.is_member_of(company_id))
  WITH CHECK (public.is_member_of(company_id));

CREATE POLICY "Members can delete company interactions"
  ON public.service_interactions FOR DELETE TO authenticated
  USING (public.is_member_of(company_id));

CREATE TRIGGER update_service_interactions_updated_at
  BEFORE UPDATE ON public.service_interactions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
