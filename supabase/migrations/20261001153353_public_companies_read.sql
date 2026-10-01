-- Permite leitura pública da tabela companies
-- para que a loja virtual (/store/:slug) funcione sem autenticação.
-- Sem isso, supabase.from('companies').select() retorna vazio para
-- usuários não logados, causando 404 em todas as lojas.

ALTER TABLE companies ENABLE ROW LEVEL SECURITY;

-- Policy pública: qualquer pessoa pode ler qualquer empresa
-- (o slug da empresa já é a 'chave pública' — não expõe dados sensíveis)
CREATE POLICY "Public read access on companies"
ON companies
FOR SELECT
TO anon
USING (true);
