ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS store_type text NOT NULL DEFAULT 'public';

ALTER TABLE public.companies
  DROP CONSTRAINT IF EXISTS companies_store_type_check;

ALTER TABLE public.companies
  ADD CONSTRAINT companies_store_type_check CHECK (store_type IN ('public', 'private'));

COMMENT ON COLUMN public.companies.store_type IS
  'Tipo da loja virtual: public (visitante anonimo ve o catalogo e o preco) ou private (preco liberado apenas para vinculo de lojista aprovado).';

GRANT SELECT (store_type) ON public.companies TO anon, authenticated;

CREATE TABLE IF NOT EXISTS public.distribuidor_lojistas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  distribuidor_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  usuario_id uuid NOT NULL,
  nome_loja text,
  cnpj text,
  telefone text,
  status text NOT NULL DEFAULT 'pendente'
    CHECK (status IN ('pendente', 'aprovado', 'bloqueado')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT distribuidor_lojistas_unq UNIQUE (distribuidor_id, usuario_id)
);

COMMENT ON TABLE public.distribuidor_lojistas IS
  'Vinculo entre a distribuidora (empresa) e o lojista (usuario autenticado). Unico por (distribuidor_id, usuario_id).';

CREATE INDEX IF NOT EXISTS distribuidor_lojistas_distribuidor_idx
  ON public.distribuidor_lojistas (distribuidor_id);
CREATE INDEX IF NOT EXISTS distribuidor_lojistas_usuario_idx
  ON public.distribuidor_lojistas (usuario_id);
CREATE INDEX IF NOT EXISTS distributor_lojistas_status_idx
  ON public.distribuidor_lojistas (distribuidor_id, status);

ALTER TABLE public.distribuidor_lojistas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "lojista le o proprio vinculo" ON public.distribuidor_lojistas;
CREATE POLICY "lojista le o proprio vinculo"
  ON public.distribuidor_lojistas FOR SELECT TO authenticated
  USING (usuario_id = auth.uid());

GRANT SELECT ON public.distribuidor_lojistas TO authenticated;
GRANT ALL ON public.distribuidor_lojistas TO service_role;
