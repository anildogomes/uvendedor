-- Migration: adiciona campos de personalização OG (Open Graph) por empresa
-- Permite que cada loja virtual tenha título, descrição e imagem customizados
-- quando o link for compartilhado no WhatsApp, Facebook, etc.

BEGIN;

-- 1. Adiciona colunas de meta OG na tabela companies
ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS og_title        TEXT,
  ADD COLUMN IF NOT EXISTS og_description   TEXT,
  ADD COLUMN IF NOT EXISTS og_image_url     TEXT,
  ADD COLUMN IF NOT EXISTS og_updated_at    TIMESTAMPTZ;

-- 2. Comentários para documentação
COMMENT ON COLUMN companies.og_title       IS 'Título customizado para compartilhamento (og:title). Se nulo, usa store_display_name ou name.';
COMMENT ON COLUMN companies.og_description IS 'Descrição customizada para compartilhamento (og:description).';
COMMENT ON COLUMN companies.og_image_url   IS 'URL pública da imagem OG customizada. Se nulo, usa logo_url.';
COMMENT ON COLUMN companies.og_updated_at  IS 'Data da última atualização manual das configurações OG.';

-- 3. Garante que as políticas RLS existentes continuem funcionando
-- (companies já tem RLS ativa; as colunas novas herdam as políticas existentes)

-- 4. Policy pública: qualquer pessoa pode ler os campos OG de qualquer empresa
-- (dados públicos de compartilhamento — sem segredo comercial)
DROP POLICY IF EXISTS "Public read companies og" ON companies;
CREATE POLICY "Public read companies og"
  ON companies FOR SELECT
  USING (true);

COMMIT;
