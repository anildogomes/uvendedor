# Portal B2B Multidistribuidora — Etapa 2 (estrutura de dados)

Módulo de dados do portal B2B do Uvendedor, dividido em **4 migrations**
versionadas em `supabase/migrations/`. Precisam ser aplicadas **em ordem** e
**uma execução por arquivo**.

> **Estado atual:** as migrations foram **escritas e versionadas**, mas
> **NÃO foram aplicadas no banco** (a ferramenta de execução de SQL não está
> disponível nesta etapa). Aplicação manual pelo SQL Editor do Supabase,
> seguindo a ordem abaixo, ou `supabase db push` depois de confirmar o
> bloco 4 do diagnóstico.

## O que foi criado

| Objeto | Tipo | Finalidade |
|---|---|---|
| `public.customer_profiles` | tabela | Perfil **global** do lojista (vinculado a `auth.users`, sem `company_id`, sem `memberships`) |
| `public.distributor_customers` | tabela | Relacionamento comercial **lojista x distribuidora** (status independente por distribuidora) |
| `public.distributor_customer_status_history` | tabela | Histórico/auditoria das alterações de status |
| `public.distributor_customer_status` | enum | `pending` \| `approved` \| `rejected` \| `blocked` |
| `public.customers.customer_profile_id` | coluna (nova, nullable) | Associação do cadastro comercial **existente** ao perfil global |
| `b2b_*` (10 funções) | funções | Helpers de autorização + APIs de solicitação/decisão/associação |
| `b2b_distributor_customer_directory`, `b2b_customer_reconciliation_candidates` | views | Leitura do portal e reconciliação de clientes (com `security_invoker`) |

## Ordem de execução

| # | Arquivo | O que faz |
|---|---------|-----------|
| 1 | `20261207120000_b2b_customer_profiles.sql` | Perfil global do lojista + helpers + RLS |
| 2 | `20261207120100_b2b_distributor_customers.sql` | Enum de status + relacionamento comercial + guarda de integridade + RLS |
| 3 | `20261207120200_b2b_distributor_customer_status_history.sql` | Histórico de status + trigger de auditoria |
| 4 | `20261207120300_b2b_customers_association.sql` | Coluna `customers.customer_profile_id` + APIs (`request`/`decide`/`claim`/`associate`) + views |

### Passo a passo (SQL Editor do Supabase)

1. Abra o projeto `wioommkwagemepenepcl` → **SQL Editor** → **New query**.
2. Abra o arquivo da etapa 1 em `supabase/migrations/`, **copie o conteúdo
   inteiro** (não reescreva) e cole na query. Clique em **Run**.
3. Repita para as etapas 2, 3 e 4, **na ordem**. Se alguma etapa falhar,
   **pare** e envie a mensagem de erro completa.
4. Nada é apagado: todas as migrations usam `IF NOT EXISTS` /
   `CREATE OR REPLACE` / `DROP POLICY IF EXISTS` / `DROP TRIGGER IF EXISTS`
   e podem ser reexecutadas com segurança.

### Registro em `supabase_migrations.schema_migrations`

Após aplicar, registre as versões para que um `supabase db push` futuro não
tente reaplicá-las:

```sql
INSERT INTO supabase_migrations.schema_migrations (version, statements, name)
VALUES
  ('20261207120000', ARRAY['b2b_customer_profiles'], 'b2b_customer_profiles'),
  ('20261207120100', ARRAY['b2b_distributor_customers'], 'b2b_distributor_customers'),
  ('20261207120200', ARRAY['b2b_distributor_customer_status_history'], 'b2b_distributor_customer_status_history'),
  ('20261207120300', ARRAY['b2b_customers_association'], 'b2b_customers_association')
ON CONFLICT (version) DO NOTHING;
```

## Diagnóstico

Execute `supabase/b2b_check_state.sql` (somente leitura) antes e depois:
lista as tabelas, colunas, funções, views, policies e índices esperados.

## Regras garantidas pelo banco

1. **Um lojista = uma conta = um perfil global** (`customer_profiles.user_id`
   UNIQUE, e-mail único por `lower(email)`). Nenhum usuário do Auth é criado
   pelo módulo.
2. **Lojista não é OWNER/SELLER**: não existe `membership` para ele e o perfil
   global não tem `company_id`. O acesso ao portal é regido por
   `distributor_customers`.
3. **Sem duplicidade de relacionamento**: `UNIQUE (company_id, customer_id)`.
4. **Aprovação manual**: toda solicitação nasce `pending`; a decisão exige
   OWNER da **própria** distribuidora (`b2b_can_decide_customer_access`) e
   é gravada com status anterior, novo status, responsável e motivo.
5. **Aprovação não cascateia**: cada distribuidora decide o seu próprio
   relacionamento; não existe herança entre distribuidoras.
6. **Clientes existentes preservados**: `customers.customer_profile_id` é
   nullable e nasce NULL; o `customers.id` original continua válido e há
   no máximo um cadastro comercial por lojista por distribuidora.
7. **Histórico imutável**: `distributor_customer_status_history` não aceita
   escrita da API (somente trigger `SECURITY DEFINER`).
