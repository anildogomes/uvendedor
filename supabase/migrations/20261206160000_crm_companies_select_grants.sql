-- ETAPA 6 (correção) — Permissões de leitura em `public.companies`.
--
-- Diagnóstico: a tabela `public.companies` NÃO tem privilégio de SELECT no nível
-- da tabela para `anon`/`authenticated` (apenas INSERT/UPDATE/DELETE/TRUNCATE).
-- A leitura é concedida por COLUNA (`pg_attribute.attacl`). As colunas
-- `timezone`, `tax_id` e `legal_name` nunca receberam o GRANT de coluna e,
-- por isso, qualquer consulta que as leia (inclusive `select("*")`) falhava com
-- "permission denied for table companies".
--
-- A correção é apenas de PRIVILÉGIO DE COLUNA: nenhuma linha passa a ser
-- visível sem a política RLS "Public read active companies"
-- (`access_blocked = false OR is_member_of(id) OR has_role(auth.uid(),'admin')`),
-- que continua sendo o filtro real do acesso.
--
-- `timezone` (fuso da empresa) é lida tanto pelo CRM quanto pela vitrine
-- pública — liberada para `anon` e `authenticated`.
-- `tax_id` e `legal_name` (CNPJ/CPF e razão social) são dados fiscais da
-- empresa — liberados apenas para `authenticated` (área logada).

GRANT SELECT (timezone) ON public.companies TO anon;
GRANT SELECT (timezone, tax_id, legal_name) ON public.companies TO authenticated;
