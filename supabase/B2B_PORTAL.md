# Portal B2B Multidistribuidora — Etapa 7 (interface do portal do lojista)

Ambiente centralizado onde o lojista administra seus relacionamentos
comerciais, acessa as distribuidoras autorizadas, monta carrinhos e
acompanha pedidos — **sem duplicar o CRM, sem duplicar a autenticação e sem
criar lojas virtuais paralelas**.

> **Estado atual:** a migration foi **escrita e versionada**, mas **NÃO foi
> aplicada no banco** e o script de testes **NÃO foi executado** (não há
> backend Supabase disponível para as ferramentas desta etapa). Aplicar
> manualmente pelo SQL Editor do Supabase, na ordem indicada na seção 6, e
> rodar o script de testes da seção 8.

---

## 1. Escopo da etapa

| # | Requisito do brief | Entregue em |
|---|---|---|
| 1 | Home do lojista (saudação, distribuidoras, pendências, carrinhos, pedidos recentes, resumo) | `src/routes/portal.index.tsx` + `b2b_my_summary` |
| 2 | Minhas Distribuidoras (cartões por distribuidora, separados por situação) | `src/routes/portal.distribuidoras.tsx` + `b2b_my_relationships` |
| 3 | Loja virtual reaproveitada (aprovado libera preço/carrinho; pendente avisa) | loja virtual existente `/store/$slug` + `src/components/store-access-panel.tsx` |
| 4 | Meus Carrinhos (um por distribuidora, continuação da compra) | `src/routes/portal.carrinhos.tsx` + `b2b_my_carts` |
| 5 | Meus Pedidos (histórico consolidado com a distribuidora identificada) | `src/routes/portal.pedidos.tsx` + `b2b_my_orders` (Etapa 6) |
| 6 | Meu Cadastro (ver/alterar dados globais; dados comerciais por distribuidora) | `src/routes/portal.cadastro.tsx` + `b2b_my_profile` / `b2b_update_my_profile` |
| 7 | Navegação (Início, Minhas Distribuidoras, Meus Carrinhos, Meus Pedidos, Meu Cadastro, Sair) | `src/components/portal/portal-shell.tsx` |
| 8 | Design mobile-first, responsivo, com feedback visual | ver seção 7 |

**Restrições respeitadas:** nenhuma tabela/função/mecanismo de alerta novo
além das 5 RPCs do portal; nenhuma alteração em funcionalidades
administrativas; nenhum dado fictício inserido; nenhum preço protegido
exposto ao lojista sem vínculo aprovado; nenhuma loja virtual paralela
(cada distribuidora continua sendo acessada em `/store/$slug`).

---

## 2. Rotas do portal

| Rota | Arquivo | Tela |
|---|---|---|
| `/portal` | `src/routes/portal.index.tsx` | **Início** — saudação, resumo das compras, distribuidoras autorizadas, solicitações pendentes, carrinhos em aberto, pedidos recentes |
| `/portal/distribuidoras` | `src/routes/portal.distribuidoras.tsx` | **Minhas Distribuidoras** — seções Aprovadas / Pendentes / Rejeitadas / Bloqueadas |
| `/portal/carrinhos` | `src/routes/portal.carrinhos.tsx` | **Meus Carrinhos** — um cartão por distribuidora, com "Continuar compra" |
| `/portal/pedidos` | `src/routes/portal.pedidos.tsx` | **Meus Pedidos** — histórico consolidado com filtros e paginação no banco |
| `/portal/cadastro` | `src/routes/portal.cadastro.tsx` | **Meu Cadastro** — leitura e atualização dos dados globais |
| `/portal` (layout) | `src/routes/portal.tsx` | Casca: navegação + guarda de sessão |

A rota de layout monta a navegação e protege o acesso: sem sessão, o
usuário é redirecionado para `/auth` com `search.redirect` apontando para a
tela pretendida.

Rotas já registradas em `src/routeTree.gen.ts` (gerado pelo TanStack Router).

---

## 3. Componentes

| Componente | Arquivo | Responsabilidade |
|---|---|---|
| `PortalShell` | `src/components/portal/portal-shell.tsx` | Layout do portal: menu lateral (desktop), barra superior + navegação inferior de 5 itens (celular/tablet), botão **Sair** (`performLogout()`), guarda de sessão |
| `DistributorCard` | `src/components/portal/distributor-card.tsx` | Cartão da distribuidora: logotipo (ou iniciais), nome, badge de situação, motivo da decisão, itens no carrinho, nº de pedidos, total (só quando **aprovada**), botão **Acessar loja** (`/store/$slug`) e **Solicitar novamente** (só `rejected` com `can_request`) |
| `PortalPageHeader` / `PortalRefreshButton` | `src/components/portal/distributor-card.tsx` | Cabeçalho reutilizável e botão "Atualizar" das listas |
| `SummaryCard` | `src/components/portal/summary-card.tsx` | Cartão de indicador do resumo da home (valores prontos do backend) |
| `MyOrdersView` | `src/components/portal/my-orders-view.tsx` | Tabela de pedidos com filtro por distribuidora, status e período, busca por número, paginação (20 por página, filtragem no banco) e detalhe em diálogo (`b2b_my_order_detail`) |
| Tipos e rótulos | `src/lib/b2b-portal.ts` | Tipos `B2bRelationship`, `B2bCartSummary`, `B2bPortalSummary`, `B2bPortalProfile`; `RELATIONSHIP_STATUS_META` (verde primário = aprovada, âmbar = pendente, destrutivo = rejeitada, neutro = bloqueada); `groupByStatus`, `greetingForHour`, `formatItemsLabel`, `formatBRL` |

Estados visuais: item ativo/selecionado usa o **verde primário do SaaS**
(`bg-primary/10 text-primary`) — nenhum azul foi introduzido. Estados
selecionados e badges são reutilizados entre as telas.

---

## 4. Backend — migration da Etapa 7

Arquivo: **`supabase/migrations/20261207170000_b2b_portal.sql`** (482 linhas).

Nenhuma tabela nova: o portal lê `distributor_customers`, `buyer_carts`,
`buyer_cart_items`, `quotes` e `customer_profiles`.

### 4.1 RPCs novas

| RPC | Retorna | Para quê |
|---|---|---|
| `b2b_my_relationships()` | `company_id, name, slug, logo_url, primary_color, store_enabled, status, requested_at, decided_at, decision_reason, can_request, order_count, cart_item_count, cart_total` | "Minhas Distribuidoras" |
| `b2b_my_carts()` | `company_id, name, slug, logo_url, primary_color, cart_id, item_count, quantity_total, total, updated_at` | "Meus Carrinhos" |
| `b2b_my_summary()` | `jsonb` com `distributors{approved,pending,rejected,blocked,total}`, `carts{count,items,total}`, `orders{total,in_progress,completed,canceled,total_value,completed_value,last_order_at}` | Home / resumo das compras |
| `b2b_my_profile()` | `id, email, name, company_name, phone, document, customer_type, status, created_at, updated_at` | "Meu Cadastro" (leitura) |
| `b2b_update_my_profile(text,text,text,text,text)` | o mesmo conjunto de colunas | "Meu Cadastro" (atualização) |

Todas são `SECURITY DEFINER`, `SET search_path = public`, com
`REVOKE ALL ... FROM PUBLIC, anon` e `GRANT EXECUTE ... TO authenticated,
service_role`. Nenhuma delas recebe o id do lojista: o filtro vem sempre de
`b2b_current_customer_profile()` (→ `auth.uid()`).

### 4.2 Regras de preço e de vazamento

1. **O total do carrinho é calculado NO BANCO.** `b2b_my_carts` e
   `b2b_my_relationships` chamam `public.b2b_effective_price(company, profile,
   product)` — executável apenas pelo `service_role` — de dentro da função
   `SECURITY DEFINER`. O navegador nunca recebe preço protegido.
2. **`cart_total` só é exposto com vínculo `approved`**
   (`CASE WHEN l.status = 'approved' THEN ... ELSE 0 END`). A contagem de
   *itens* (`cart_item_count`) continua visível — contagem não é preço.
3. **Vínculo sem aprovação não abre carrinho.** `b2b_my_carts` exige
   `EXISTS (... dc.status = 'approved')`, e o próprio
   `b2b_my_summary` só soma carrinhos de distribuidoras aprovadas.
4. **Loja virtual existente preservada.** O acesso à loja continua em
   `/store/$slug`, que já aplica a regra de preço protegido no backend; o
   portal apenas navega para lá (`DistributorCard` → `/store/$slug`) — nenhuma
   loja paralela foi criada.

### 4.3 Endurecimento do cadastro global (`customer_profiles`)

A policy de `UPDATE` era de **linha**, o que permitiria ao lojista alterar
`status`, `email` e `user_id`. A migration troca o UPDATE para **colunas**:

```sql
REVOKE UPDATE ON public.customer_profiles FROM authenticated;
GRANT UPDATE (name, company_name, phone, document, customer_type)
  ON public.customer_profiles TO authenticated;
```

* `b2b_update_my_profile` grava **somente** `name`, `company_name`, `phone`,
  `document` e `customer_type` (PF/PJ validado; quando omitido, o valor
  cadastrado é preservado; nome em branco é recusado com `22023`).
* `status`, `email` e `user_id` **nunca** são alterados pelo lojista.
* `b2b_my_profile` cria o perfil global uma única vez, se ainda não existir
  (idempotente por `customer_profiles.user_id`).
* Dados comerciais **por distribuidora** continuam em `public.customers` e
  `price_lists` — não são tocados por esta etapa.

### 4.4 Regras de solicitação de acesso reaproveitadas

* `can_request` = distribuidora aceita novas solicitações **e** o lojista não
  está bloqueado globalmente **e** o vínculo está `rejected`.
* `rejected` → `b2b_request_distributor_access` reabre o **mesmo** vínculo como
  `pending` (sem linha duplicada, `rejected_at` preservado).
* `blocked` → a solicitação é recusada pelo banco (a reativação é decisão da
  distribuidora).
* Nenhuma aprovação automática: `b2b_distributor_customers_guard` força
  `pending` no `INSERT` e só admite transições manuais.

---

## 5. Lojas virtuais (reaproveitamento, sem duplicação)

| Cenário | Comportamento | Onde |
|---|---|---|
| Aprovado | Preço protegido, inclusion no carrinho e operações comerciais liberados | `/store/$slug` + `b2b_store_prices` |
| Pendente | Aviso de aprovação pendente quando aplicável; **sem** preço protegido | `/store/$slug` (estado lido do banco) |
| Rejeitado / Bloqueado | Sem preço protegido; mensagem conforme a situação | `/store/$slug` (estado lido do banco) |

**Atualização:** o card de solicitação de acesso foi **retirado** da página da
loja virtual (`/store/$slug`): o estado do acesso continua sendo resolvido
direto no banco (`b2b_is_distributor_member`, `b2b_customer_access_state` e, em
loja privada, `b2b_ensure_customer_profile` + `b2b_store_private_access_granted`),
sem card na tela. Em loja privada o visitante anônimo vê o botão **“Ver preço”**
e o convite para entrar/criar conta; em loja com acesso restrito o gate
“acesso restrito” permanece, sem pedido de acesso na tela.

O painel de acesso da loja virtual ganhou um atalho **"Meu portal"** para
`/portal`, e o portal linka de volta para a loja — a identidade visual e o
catálogo de cada distribuidora permanecem os da loja existente
(`logo_url`, `primary_color`, `store_display_name`).

---

## 6. Ordem de execução

Esta etapa tem **uma única migration nova** (5 RPCs + endurecimento de
colunas) e **não altera** nenhuma tabela. Aplicar **depois** da Etapa 6
(`20261207160000_b2b_orders_history.sql`).

| # | Arquivo | O que faz |
|---|---------|-----------|
| 17 | `20261207170000_b2b_portal.sql` | Etapa 7 — agregação do portal do lojista + UPDATE por coluna no cadastro global |

### Passo a passo (SQL Editor do Supabase)

1. SQL Editor → **New query** → cole o conteúdo **inteiro** de
   `supabase/migrations/20261207170000_b2b_portal.sql` → **Run**.
2. Se falhar, **pare** e envie a mensagem de erro completa.
3. Nada é apagado: a migration usa `CREATE OR REPLACE` / `REVOKE` / `GRANT`
   e pode ser reexecutada com segurança.

### Registro em `supabase_migrations.schema_migrations`

```sql
INSERT INTO supabase_migrations.schema_migrations (version, statements, name)
VALUES
  ('20261207170000', ARRAY['b2b_portal'], 'b2b_portal')
ON CONFLICT (version) DO NOTHING;
```

---

## 7. Interface — desempenho, responsividade e feedback

* **Mobile-first**: navegação inferior de 5 itens no celular/tablet
  (com `env(safe-area-inset-bottom)`), menu lateral fixo a partir de `lg`;
  cartões em uma coluna no celular e duas colunas a partir de `sm`.
* **Carregamento rápido**: uma chamada de RPC por tela
  (`b2b_my_summary`, `b2b_my_relationships`, `b2b_my_carts`), sem refetch em
  loop; `skeletons` durante o carregamento.
* **Feedback visual**: `toast` (sonner) nas ações (solicitação de acesso),
  banners de erro com botão "Tentar novamente" e botão "Atualizar" no
  cabeçalho de cada lista.
* **Componentes reutilizáveis**: `PortalPageHeader`, `PortalRefreshButton`,
  `SummaryCard`, `DistributorCard` compartilhados entre as telas.
* **Filtros e paginação no banco**: "Meus Pedidos" usa `b2b_my_orders` com
  filtros de distribuidora, status, período e número, paginação no servidor
  (20 por página; a RPC limita a 100).

---

## 8. Testes

Script: **`supabase/b2b_portal_tests.sql`** — 8 testes (T01–T08). Todas as
escritas rodam em `BEGIN/ROLLBACK`; os contadores usam parâmetros
personalizados (GUCs) da sessão, que **não** dependem de ACL e podem ser
lidos na query final de resumo.

**Como rodar:** SQL Editor → **New query** → cole o arquivo **inteiro** →
**Run** (não envolver o arquivo inteiro em `BEGIN/COMMIT`).

**Saída esperada:** um `NOTICE` por teste no formato `[b2b][Txx] PASS | FAIL |
SKIP` e, na última query, o resumo (`testes_aprovados`, `testes_reprovados`,
`testes_ignorados`, `testes_previstos`).

| # | Cenário do brief | Verificação no script |
|---|---|---|
| T01 | Isolamento entre lojistas | A (aprovado nas duas) e B (aprovado só na Um): `b2b_my_relationships` filtrado por perfil; o carrinho do A não aparece para o B; resumo de aprovadas confere |
| T02 | Carrinhos separados por distribuidora | dois `cart_id` distintos, um carrinho por distribuidora, `item_count` correto e **total do portal idêntico ao carrinho oficial** (`sum(quantity * effective_price)` de `b2b_cart_get`) |
| T03 | Sem vazamento de preço | vínculo bloqueado com carrinho montado: `cart_total = 0`, distribuidora ausente de `b2b_my_carts`, resumo de carrinhos zerado e `b2b_effective_price` inacessível ao `authenticated` (erro de privilégio esperado) |
| T04 | Meu Cadastro | `b2b_my_profile` devolve o cadastro; `b2b_update_my_profile` grava os 5 campos permitidos; `status`/`email`/`user_id` intactos; `UPDATE customer_profiles SET status=...` direto é **recusado** pelo banco |
| T05 | Resumo coerente com as listas | contagem por status do resumo = `b2b_my_relationships`; `carts.count` = nº de carrinhos; `carts.items`/`carts.total` = somas da lista; carrinho de distribuidora **pendente** não aparece nem no resumo nem na lista |
| T06 | Regra de solicitação | `rejected` → `can_request = true` e a solicitação reabre como `pending` sem duplicar linha; `blocked` → `can_request = false` e a solicitação é recusada ("bloqueado") |
| T07 | Pedido no resumo e na lista | `b2b_create_order` → +1 pedido; `order_count` da distribuidora confere; `orders.total` do resumo = total no banco; o pedido aparece em `b2b_my_orders` com `distributor_name` e `company_id` |
| T08 | Dados de exibição | nome e slug não vazios, `status` dentro do conjunto válido, status batendo com o banco, `store_enabled` vindo de `companies` e **nenhum vínculo duplicado** por distribuidora |

**Fixtures:** descobertos automaticamente (duas distribuidoras com loja
ativa, não bloqueada e com produto com preço; dois lojistas com perfil global
ativo; produto visível em cada distribuidora). Fixture ausente ⇒ **SKIP** com
a orientação do que criar. Para fixar manualmente:

```sql
SELECT set_config('b2b.company_um',   '<uuid Distribuidora Um>', false);
SELECT set_config('b2b.company_dois', '<uuid Distribuidora Dois>', false);
```

Observações do harness:

* o papel do lojista é simulado com `SET LOCAL ROLE authenticated` +
  `request.jwt.claims` (mesmo mecanismo do PostgREST). **A troca de papel é
  feita dentro de cada bloco `DO $t$`** (`EXECUTE 'SET LOCAL ROLE authenticated'`
  / `EXECUTE 'RESET ROLE'`), e não em nível de statement: no PostgreSQL 15+
  o esquema temporário (`pg_temp`) concede `USAGE` **somente ao dono da
  sessão**, e o papel `authenticated` não enxergaria nem as sequências nem os
  ajudantes `pg_temp.b2b7_*`. Por isso os contadores migraram para GUCs
  (`b2b7.passed` / `b2b7.failed` / `b2b7.skipped`) e todos os pontos de
  chamada dos ajudantes `pg_temp.b2b7_*` ficam na fase bruta (papel do dono
  da sessão);
* os ajustes de cenário (limpeza de carrinhos, reconciliação do cadastro
  comercial, mudança de status do vínculo, ajuste de estoque) são feitos por
  ajudantes `pg_temp.b2b7_*` (`SECURITY DEFINER`), **dentro** da transação
  do teste e revertidos pelo `ROLLBACK` — nenhum registro existente é
  removido do banco;
* o helper `pg_temp.b2b7_set_status` muda **apenas** o status do vínculo,
  preservando o carrinho e o cadastro comercial (necessário para provar que
  o valor existe no banco e mesmo assim não é exposto);
* as contagens de vínculos/carrinhos são sempre restringidas às **duas**
  distribuidoras do cenário — um lojista real pode ter vínculos com outras
  distribuidoras, e isso não pode ser tratado como falha. O helper
  `pg_temp.b2b7_count_links` conta **apenas** os vínculos do lojista com a
  distribuidora informada no cenário (antes contava todos, o que gerava
  falso-positivo quando o lojista tinha vínculos com outras distribuidoras);
* o `store_enabled` da distribuidora é lido de `public.companies` na fase
  bruta, porque o lojista não tem SELECT direto nessa tabela — a comparação
  é feita contra o valor devolvido por `b2b_my_relationships`.

---

## 9. Riscos residuais e pendências

1. **Migration não aplicada e testes não executados** — não há backend
   Supabase disponível para as ferramentas desta etapa. Antes de considerar a
   Etapa 7 validada, aplicar `20261207170000_b2b_portal.sql` e rodar
   `supabase/b2b_portal_tests.sql` no projeto Supabase.
2. **Sem suíte automatizada de frontend** — não há harness de teste
   autenticado (Vitest/Playwright) no repositório; a validação do frontend é
   de typecheck/lint e a de regras de negócio é o script SQL.
3. **Erro de typecheck pré-existente** em
   `src/components/app-topbar.tsx(63,46)` — **fora do escopo** desta etapa
   (módulo de CRM/Atendimento); mantido intacto. O typecheck do portal não
   apresenta erros.
4. **`npm run lint` do repositório já falha** com milhares de ocorrências de
   `prettier/prettier` e de `no-explicit-any` — dívida de formatação
   pré-existente, não introduzida nesta etapa.
5. **`b2b_my_orders` limita a 100 registros por página** (limite do backend);
   a tela "Meus Pedidos" pagina a partir disso — acima de 100 pedidos é
   preciso filtrar por distribuidora ou período.
6. **Sem envio automático por WhatsApp/e-mail** — não implementado (restrição
   permanente do projeto).
7. **RLS é a fonte da verdade** — as regras acima são exercitadas no banco;
   validação apenas no frontend é insuficiente.
8. **Nenhum dado fictício foi inserido** na implementação: o portal lê
   apenas dados reais (vínculos, carrinhos, pedidos e cadastro do lojista
   autenticado).
