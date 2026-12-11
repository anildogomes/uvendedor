# Portal B2B Multidistribuidora — Etapa 3 (segurança, RLS e isolamento comercial)

Módulo de segurança do portal B2B do Uvendedor, dividido em **5 migrations**
versionadas em `supabase/migrations/`. Precisam ser aplicadas **em ordem** e
**uma execução por arquivo**, depois das 4 migrations da Etapa 2.

> **Estado atual:** as migrations foram **escritas e versionadas**, mas
> **NÃO foram aplicadas no banco** (a ferramenta de execução de SQL não está
> disponível nesta etapa). Aplicação manual pelo SQL Editor do Supabase,
> seguindo a ordem abaixo, ou `supabase db push` depois de registrar as
> versões em `supabase_migrations.schema_migrations`.

---

## 1. Modelo de autorização (3 camadas)

| Camada | Quem acessa | O que devolve | Onde está implementada |
|---|---|---|---|
| **A — Catálogo público** | visitante (`anon`) e lojista | dados públicos do produto; **preço = `NULL`** quando `companies.show_prices = false` | view `store_catalog_public` + policy `b2b_visitantes_leem_catalogo_publico` |
| **B — Preço protegido / negociado** | lojista **autenticado** com vínculo `approved` | preço efetivo (lista de preços do lojista) | RPCs `b2b_store_prices`, `b2b_store_catalog_priced`, `b2b_effective_price_for_current` |
| **C — Dados da distribuidora** | **membros** (`memberships.status = 'ACTIVE'`) | clientes, catálogo interno, pedidos, carrinhos da equipe | RLS por `company_id` com `public.is_member_of(company_id)` |

Regras transversais:

1. **A identidade do lojista vem sempre de `auth.uid()`** — o navegador nunca
   informa qual perfil está sendo usado. `b2b_current_customer_profile()`
   deriva o perfil do `auth.users` correspondente.
2. **`customer_id` enviado pelo cliente é ignorado** em toda RPC de preço e
   carrinho: o perfil é resolvido no servidor.
3. **`pending`, `rejected` e `blocked` não acessam preço nem compram.**
   O único status que libera preço e compra é `approved`.
4. **Não existe preço protegido escondido por CSS/JavaScript**: o dado não é
   enviado ao cliente. As views e RPCs públicas não retornam a coluna de preço
   quando a distribuidora não publica preços.
5. **`service_role` nunca é exposto ao frontend** — só existe em
   `src/lib/supabase.server.ts` / `client.server.ts` (backend).

---

## 2. O que foi corrigido nesta etapa

| # | Correção | Onde |
|---|---|---|
| 1 | `b2b_effective_price` deixou de aceitar `p_customer_profile_id` vindo do navegador — agora só `service_role` executa; o lojista usa `b2b_effective_price_for_current` (perfil derivado de `auth.uid()`) | `20261207130400_b2b_security_hardening.sql` |
| 2 | A policy permissiva `"Anyone can register a demand"` (`WITH CHECK true`) foi removida; a demanda pública passa a validar loja pública + produto da mesma empresa + `source = 'suggestion'` quando não há produto | `20261207130400_b2b_security_hardening.sql` |
| 3 | O catálogo público passou a expor **somente dados públicos** do produto (sem `internal_code`, `resale_margin`, `source_product_id`) e a mascarar o preço quando `companies.show_prices = false` | `20261207130400_b2b_security_hardening.sql` |
| 4 | Policies de `anon`/`public` (abertas) foram removidas de `quotes`, `quote_items`, `customers`, `audit_log`, `memberships`, `price_lists`, `products`, `product_demands` | `20261207130300_b2b_orders_and_quotes_rls.sql` |
| 5 | `orders` / `order_items` receberam um conjunto completo e estrito de policies (equipe da própria empresa + lojista do próprio pedido com vínculo aprovado) | `20261207130300_b2b_orders_and_quotes_rls.sql` |
| 6 | Carrinho (`buyer_carts` / `buyer_cart_items`) com RLS por dono do perfil + membro da empresa; o preço do item é resolvido no backend | `20261207130200_b2b_carts.sql` |
| 7 | `b2b_create_order` (carrinho → pedido) calcula o preço no servidor a partir do carrinho; o navegador não informa valores | `20261207130100_b2b_protected_price_access.sql` |
| 8 | `b2b_store_prices` / `b2b_store_catalog_priced` exigem vínculo `approved` do **perfil derivado de `auth.uid()`** | `20261207130100_b2b_protected_price_access.sql` |
| 9 | View `store_catalog_public` + política pública de leitura do catálogo (sem `hidden`) | `20261207130000_b2b_public_catalog_and_price_mask.sql` |

### Frontend ajustado (tipagem e runtime)

| Arquivo | Ajuste |
|---|---|
| `src/routes/store.$slug.tsx` | Removidos 6 filtros `.eq("hidden" as any, false)` sobre a view `store_catalog_public` (a coluna `hidden` não existe na view — o filtro do banco já é feito por ela; manter quebraria a loja em runtime). Removidos os `as any` da view e das RPCs `b2b_store_prices` / `b2b_has_recent_demand`. Corrigido `primaryColor` inexistente (usado `primary`). |
| `src/integrations/supabase/types.ts` | `store_catalog_public.Relationships` = `[]` (views não têm FK; era a causa do `SelectQueryError` e do `as any`). |
| `src/lib/store-order.functions.ts` | `buyerProfileId` / `buyerLinkedCustomerId` tipados e derivados do **perfil derivado de `auth.uid()`**; o `customer_id` do pedido vem do vínculo do servidor, nunca do navegador. |

---

## 3. Ordem de execução

| # | Arquivo | O que faz |
|---|---------|-----------|
| 1 | `20261207120000_b2b_customer_profiles.sql` | Etapa 2 — perfil global do lojista + helpers + RLS |
| 2 | `20261207120100_b2b_distributor_customers.sql` | Etapa 2 — enum de status + relacionamento comercial + guarda de integridade |
| 3 | `20261207120200_b2b_distributor_customer_status_history.sql` | Etapa 2 — histórico de status + trigger de auditoria |
| 4 | `20261207120300_b2b_customers_association.sql` | Etapa 2 — `customers.customer_profile_id` + APIs de solicitação/decisão |
| 5 | `20261207130000_b2b_public_catalog_and_price_mask.sql` | Etapa 3 — catálogo público + máscara de preço |
| 6 | `20261207130100_b2b_protected_price_access.sql` | Etapa 3 — acesso a preço protegido, helpers de status e `b2b_create_order` |
| 7 | `20261207130200_b2b_carts.sql` | Etapa 3 — carrinho (RLS + RPCs de itens) |
| 8 | `20261207130300_b2b_orders_and_quotes_rls.sql` | Etapa 3 — RLS de pedidos e `orders`/`order_items` |
| 9 | `20261207130400_b2b_security_hardening.sql` | Etapa 3 — endurecimento (perfil do servidor, demanda validada, catálogo público final) |

### Passo a passo (SQL Editor do Supabase)

1. SQL Editor → **New query** → cole o conteúdo **inteiro** do arquivo da etapa 1
   (não reescreva) → **Run**.
2. Repita para as etapas 2 a 9, **na ordem**. Se alguma etapa falhar, **pare**
   e envie a mensagem de erro completa.
3. Nada é apagado: todas as migrations usam `IF NOT EXISTS` /
   `CREATE OR REPLACE` / `DROP POLICY IF EXISTS` / `DROP TRIGGER IF EXISTS`
   e podem ser reexecutadas com segurança.

### Registro em `supabase_migrations.schema_migrations`

```sql
INSERT INTO supabase_migrations.schema_migrations (version, statements, name)
VALUES
  ('20261207120000', ARRAY['b2b_customer_profiles'], 'b2b_customer_profiles'),
  ('20261207120100', ARRAY['b2b_distributor_customers'], 'b2b_distributor_customers'),
  ('20261207120200', ARRAY['b2b_distributor_customer_status_history'], 'b2b_distributor_customer_status_history'),
  ('20261207120300', ARRAY['b2b_customers_association'], 'b2b_customers_association'),
  ('20261207130000', ARRAY['b2b_public_catalog_and_price_mask'], 'b2b_public_catalog_and_price_mask'),
  ('20261207130100', ARRAY['b2b_protected_price_access'], 'b2b_protected_price_access'),
  ('20261207130200', ARRAY['b2b_carts'], 'b2b_carts'),
  ('20261207130300', ARRAY['b2b_orders_and_quotes_rls'], 'b2b_orders_and_quotes_rls'),
  ('20261207130400', ARRAY['b2b_security_hardening'], 'b2b_security_hardening')
ON CONFLICT (version) DO NOTHING;
```

---

## 4. Testes de segurança

Script: **`supabase/b2b_security_tests.sql`** (somente leitura; as escritas
testadas rodam em `BEGIN/ROLLBACK`).

**Como rodar:** SQL Editor → **New query** → cole o arquivo inteiro → **Run**.
O script **não** deve ser envolvido em `BEGIN/COMMIT` (o editor executa cada
bloco em autocommit).

**Saída esperada:** um `NOTICE` por teste no formato `[b2b][Txx] PASS | FAIL |
SKIP` e, na última query, o resumo (`testes_aprovados`, `testes_reprovados`,
`testes_ignorados`).

**Fixtures:** descobertos automaticamente (duas distribuidoras com loja ativa,
membros `OWNER`, lojistas `approved`/`pending`/`blocked`, lojista aprovado nas
duas). Fixture ausente ⇒ o teste sai como **SKIP** com a orientação do que
criar. Para fixar manualmente:

```sql
SELECT set_config('b2b.company_um',   '<uuid Distribuidora Um>', false);
SELECT set_config('b2b.company_dois', '<uuid Distribuidora Dois>', false);
```

### Cenários × mecanismos verificados

| # | Cenário do brief | Verificação no script | Mecanismo exercido |
|---|---|---|---|
| T01 | Dist. Um acessando preços da Dois | `b2b_store_prices(company_dois)` deve falhar + RLS de `products` | camada B + C |
| T02 | Dist. Um acessando clientes da Dois | `customers` e `distributor_customers` da Dois devem vir vazios | RLS company-scoped |
| T03 | Dist. Um acessando pedidos da Dois | `quotes`, `quote_items`, `orders`, `order_items` da Dois vazios | RLS company-scoped |
| T04 | Lojista `pending` vendo preços | `b2b_store_prices` falha + `b2b_can_view_protected_price` = false | camada B |
| T05 | Lojista `approved` vendo preços | `b2b_store_prices` devolve exatamente 1 linha | camada B |
| T06 | Lojista `blocked` tentando comprar | `b2b_create_order` e `b2b_cart_add_item` falham | camada B (compra) |
| T07 | Lojista `approved` em duas distribuidoras | preço liberado nas **duas** empresas | vínculo por distribuidora |
| T08 | Lojista acessando carrinho de outro | `buyer_carts` / `buyer_cart_items` alheios invisíveis | RLS por dono do perfil |
| T09 | Visitante obtendo preços protegidos | RPC de preço sem `EXECUTE` para `anon` + sem leitura de dados comerciais | privilégios + RLS |
| T10 | Manipulação de `company_id` | preço, carrinho e pedido com `company_id` da outra empresa são negados; `UPDATE quotes SET company_id` não altera linhas | validação no servidor + RLS |

---

## 5. Riscos residuais e pendências

1. **Migrations não aplicadas** — nada foi executado no banco nesta etapa
   (não há ferramenta de SQL no ambiente). As migrations e o script de testes
   precisam ser aplicados/rodados no projeto Supabase antes de considerar a
   Etapa 3 validada.
2. **Sem harness de teste autenticado no repositório** — a validação de sessão
   real (login, claims, RLS via PostgREST) é feita pelo script SQL; não há
   suíte automatizada (ex.: Vitest/Playwright) no projeto.
3. **`quotes.origin`** — o `CHECK (origin IN ('CRM','STORE','B2B'))` foi criado
   `NOT VALID` (tabela existente com histórico fora do domínio). A validação
   completa exige saneamento previo do dado, alinhado com o negócio.
4. **Erro de typecheck pré-existente** em `src/components/app-topbar.tsx(63,46)`
   (tipagem de `subscribeCustomerFormState`) — **fora do escopo** desta etapa e
   pertencente ao módulo do CRM de Atendimento; mantido intacto de propósito.
5. **Retenção do log de auditoria** (7 dias) — a confirmar com o negócio.
6. **Sem envio automático por WhatsApp/e-mail** — não implementado (restrição
   permanente do projeto).
7. **RLS é a fonte da verdade**: regras aplicadas só no frontend são
   insuficientes — por isso todos os cenários acima rodam no banco.
