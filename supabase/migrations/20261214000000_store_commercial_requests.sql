-- =============================================================================
-- SOLICITAÇÕES COMERCICAIS DA LOJA VIRTUAL
--
-- Pedidos de cadastro enviados por visitantes da loja virtual que ainda
-- não são clientes da distribuidora. Cada solicitação pertence a UMA
-- distribuidora (`company_id`), preservando a separação multiempresa.
--
-- A tabela NÃO concede preço, não cria cliente e não altera `customers`:
-- a solicitação nasce com a situação "Pendente de análise" e é tratada
-- pela equipe comercial no CRM.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.store_commercial_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL,
  tipo_pessoa text NOT NULL CHECK (tipo_pessoa IN ('fisica', 'juridica')),
  documento text NOT NULL,
  razao_social text NOT NULL,
  nome_fantasia text,
  nome_responsavel text NOT NULL,
  telefone text NOT NULL,
  email text NOT NULL,
  cep text NOT NULL,
  estado text NOT NULL,
  cidade text NOT NULL,
  bairro text NOT NULL,
  endereco text NOT NULL,
  numero text,
  complemento text,
  situacao text NOT NULL DEFAULT 'Pendente de análise',
  origem text NOT NULL DEFAULT 'loja virtual',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS store_commercial_requests_company_idx
  ON public.store_commercial_requests (company_id, created_at DESC);

CREATE INDEX IF NOT EXISTS store_commercial_requests_documento_idx
  ON public.store_commercial_requests (company_id, documento);

-- RLS ativo: o visitante da loja (não cliente) não tem nenhuma política
-- de leitura/escrita. A gravação é feita pelo servidor da aplicação com
-- a service role, que ignora as políticas.
ALTER TABLE public.store_commercial_requests ENABLE ROW LEVEL SECURITY;

-- Nenhuma política é criada de propósito: somente o backend (service
-- role) grava e a equipe comercial lê dentro do CRM (com sessão do
-- distributor). Qualquer.policy anônima deixaria a solicitação visível
-- a qualquer visitante da loja.
