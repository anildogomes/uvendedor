-- Identificador de versão da falha: regenerado a cada nova tentativa registrada.
-- Não altera RLS, UNIQUE (company_id, image_url) nem remove dados.
ALTER TABLE public.thumbnail_failures
  ADD COLUMN IF NOT EXISTS attempt_token uuid NOT NULL DEFAULT gen_random_uuid();
