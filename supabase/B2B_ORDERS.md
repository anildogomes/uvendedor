# ETAPA 6 — PEDIDOS B2B E HISTÓRICO DE COMPRAS

**Estado atual:** a migration foi **escrita e versionada**, mas **NÃO foi aplicada no banco** e o script de testes **NÃO foi executado**.

> Este documento descreve o que a Etapa 6 entrega, como aplicar e como verificar. Nenhuma alteração destrutiva é feita: pedidos B2B usam as tabelas de pedidos já existentes (`quotes` / `quote_items`) e nenhuma tabela, função ou mecanismo de alerta foi duplicado.

---

## 1. Identificação

| Item | Valor |
| --- | --- |
| Etapa | 6 — Pedidos B2B e histórico de compras |
| Migration | `supabase/migrations/20261207160000_b2b_orders_history.sql` |
| Script de testes | `supabase/b2b_orders_tests.sql` (T01–T12) |
| Frontend | `src/routes/meus-pedidos.tsx`, `src/routes/app.$slug.orders.index.tsx`, `src/routes/store.$slug.carrinho.tsx`, `src/lib/b2b-orders.ts`, `src/lib/quotes-update.functions.ts`, `src/integrations/supabase/types.ts` |

---

## 2. Funcionalidades entregues

1. **Finalização transacional do carrinho** (`b2b_create_order`): valida usuário, perfil global, vínculo aprovado, distribuidora, produtos/estoque e preços; calcula os valores no backend; cria o pedido e os itens; gera o número; registra data e hora; converte o carrinho — tudo numa única transação.
2. **Histórico imutável**: cada item guarda identificação do produto, SKU, descrição no momento da compra, quantidade, preço unitário confirmado, desconto aplicado e subtotal; o pedido guarda distribuidora, lojista, data, número, total e condições comerciais confirmadas.
3. **Domínio de status**: Enviado → Recebido → Em análise → Aprovado → Separação → Faturado → Enviado para entrega → Concluído (+ Cancelado), com histórico de alterações e responsáveis.
4. **Portal do lojista ("Meus Pedidos")**: pedidos de todas as distribuidoras em uma tela, com filtros por distribuidora, período e status, pesquisa por número, detalhe com itens/quantidades/valores e paginação no banco.
5. **CRM da distribuidora**: cada empresa consulta exclusivamente os próprios pedidos, clientes, produtos vendidos e valores comerciais, e conduz o fluxo de status com permissão `create_orders`.
6. **Segurança e integridade**: valores confirmados não podem ser alterados, histórico não pode ser excluído, ninguém enxerga pedidos de outro lojista ou de concorrente, e a finalização é idempotente.

---

## 3. Persistência

**Nenhuma tabela nova de pedidos.** Um pedido B2B é um `quotes` com `origin = 'B2B'` e `buyer_customer_profile_id` preenchido, com seus `quote_items`.

| Estrutura | Papel |
| --- | --- |
| `quotes` (existente) | Cabeçalho do pedido: `number`, `status`, `total`, `customer_id`, `buyer_customer_profile_id`, `created_at` |
| `quote_items` (existente) | Itens do pedido com o snapshot congelado |
| `quotes.b2b_confirmed_at` (nova coluna) | Data e hora da confirmação (finalização) |
| `quotes.commercial_terms` (nova coluna, `jsonb`) | Condições comerciais confirmadas (lista de preços, desconto, parcelamento, moeda, frete) |
| `quote_items.base_price` (nova coluna) | Preço de tabela do produto no momento da compra (base do desconto) |
| `quote_items.discount` (nova coluna) | Desconto **unitário** aplicado no item |
| `quote_status_history` (nova tabela) | Histórico de status com responsável, escrito **exclusivamente por trigger** |
| `buyer_cart_orders` (existente, Etapa 5) | Trava de idempotência: uma linha por carrinho convertido |

`quote_items.subtotal` permanece GENERATED (`quantity * price`) quando criado assim; por isso a migration monta os `INSERT` dinamicamente, funcionando tanto com coluna gerada quanto com coluna comum.

Índices criados: `idx_quotes_b2b_profile_created` (pedidos do perfil, por data) e, em `quote_status_history`, `idx_quote_status_history_quote_created` e `idx_quote_status_history_company_created`.

---

## 4. Independência entre distribuidoras

- A chave do lojista é o **perfil global** (`customer_profiles`), não o cadastro comercial: o mesmo lojista pode comprar de várias distribuidoras.
- A distribuidora é identificada por `quotes.company_id`; cada pedido pertence a **uma** empresa.
- O vínculo por distribuidora vive em `distributor_customers` (`status = 'approved'`), e o vínculo comercial em `customers` (`company_id` + `customer_profile_id`, com índice único parcial).
- Todo filtro de leitura (listagem e detalhe) exige `q.buyer_customer_profile_id = public.b2b_current_customer_profile()` **e** `q.origin = 'B2B'`; no lado da distribuidora, as políticas exigem `public.b2b_is_distributor_member(company_id)`.
- Consequência: um pedido da distribuidora A nunca aparece no CRM da distribuidora B, e o lojista vê, lado a lado, apenas os seus próprios pedidos de ambas.

---

## 5. Preços, estoque e finalização

### 5.1 Preço efetivo determinístico

`public.b2b_effective_price(company_id, customer_profile_id, product_id)` resolve a lista de preços nesta ordem:

1. lista de preços do **cadastro comercial vinculado** (`customers.price_list_id` via `distributor_customers` aprovado);
2. lista **padrão da distribuidora** (`price_lists.is_default`, mais antiga primeiro).

E aplica `adjustment_type` (`INCREASE`/`DECREASE`) sobre `adjustment_percent`, arredondando a 2 casas. A resolução é determinística (a versão anterior usava `OR` + `LIMIT 1` sem ordenação, o que podia devolver a lista errada quando o lojista tinha lista própria).

A função é `SECURITY DEFINER` e teve o `EXECUTE` **revogado** de `PUBLIC`, `anon` e `authenticated` — permanece apenas para `service_role`. Ela é chamada de dentro de outras funções `SECURITY DEFINER` (carrinho e finalização), portanto o preço continua sendo resolvido **no servidor**, no mesmo código de preço nas duas pontas: o carrinho e a finalização usam exatamente a mesma função.

### 5.2 Etapas da finalização (`b2b_create_order`)

| # | Validação | Comportamento |
| --- | --- | --- |
| 1 | Usuário autenticado | `auth.uid() IS NULL` → erro `42501` |
| 2 | Distribuidora existe | → erro `22023` |
| 3 | Perfil global + vínculo aprovado | `public.b2b_require_approved_relationship(company_id)` |
| 4 | Cadastro comercial vinculado | Se `quotes.customer_id` é `NOT NULL` no banco e não há vínculo, o pedido não é emitido |
| 5 | Carrinho aberto e não vazio | Carrinho travado com `FOR UPDATE` |
| 6 | Produtos e estoque | Produto da distribuidora, não oculto, estoque suficiente (revalidado no servidor) |
| 7 | Preços e condições comerciais | Preço resolvido no backend; material congelado em `jsonb` antes de gravar |
| 8 | Cálculo dos valores | Total, desconto e quantidade somados no servidor |
| 9 | Criação do pedido | `INSERT` em `quotes` já com o total (sem `UPDATE` posterior) |
| 10 | Criação dos itens | `INSERT` em `quote_items` com `base_price`, `price` e `discount` unitário |
| 11 | Número identificador | `public.b2b_next_quote_number(company_id)` |
| 12 | Data e horário | `created_at` + `b2b_confirmed_at` |
| 13 | Conversão do carrinho | Carrinho → `converted` e um novo carrinho vazio é aberto |

**Transacionalidade:** a função é `plpgsql` e roda dentro da transação do Postgres; qualquer falha (estoque insuficiente, preço não resolvido, vínculo revogado) aborta tudo — não existe pedido sem item, nem item sem pedido. A flag de sessão `b2b.finalizing` (`set_config(..., true)` = local à transação) é ligada dentro da função e é o que autoriza as triggers a gravarem o pedido e os itens.

**Duplicidade de finalização:** o `INSERT` em `buyer_cart_orders` usa `ON CONFLICT DO NOTHING`, e o `SELECT ... FOR UPDATE` no carrinho serializa duas finalizações simultâneas do mesmo carrinho. A segunda chamada devolve **o mesmo pedido** (idempotência), sem criar um segundo.

---

## 6. Fluxo de status

Estados do pedido B2B, adaptedos ao fluxo comercial já existente no CRM:

```
SENT (Enviado) → RECEIVED (Recebido) → IN_ANALYSIS (Em análise)
→ APPROVED (Aprovado) → SEPARATION (Separação) → INVOICED (Faturado)
→ OUT_FOR_DELIVERY (Enviado para entrega) → COMPLETED (Concluído)
```

`CANCELED` (Cancelado) é liberado fora dos estados finais.

- A transição é feita por `public.b2b_set_order_status(quote_id, new_status, note)`, que valida a sequência, exige `public.member_can(company_id, 'create_orders')` e grava a alteração em `quote_status_history` com `changed_by` (`auth.uid()`), `changed_by_name`, status anterior e novo, observação e data/hora.
- Sem permissão: `Sem permissao para alterar o status de pedidos desta empresa.` (`42501`).
- Transição fora da sequência: recusada com erro.
- A constraint `quotes_status_check` foi ampliada (marcada `NOT VALID`) para incluir os novos estados, preservando os estados antigos do CRM (`DRAFT`, `APPROVED`, `REJECTED`, `CONVERTED`, `CANCELED`).
- Pedido B2B **não** entra em `DRAFT`, `REJECTED` ou `CONVERTED`: a trigger `trg_b2b_protect_confirmed_quote` recusa com
  `Use o fluxo de status do pedido B2B (recebido, em analise, aprovado, separacao, faturado, envio, concluido ou cancelado).`
- O histórico é escrito **somente** pela trigger `trg_b2b_log_quote_status` (`AFTER INSERT OR UPDATE OF status`); a tabela não tem política de escrita para `authenticated` — não há como forjar histórico pela API.

---

## 7. Segurança e integridade

### 7.1 Imutabilidade

| Trigger | Efeito |
| --- | --- |
| `trg_b2b_protect_confirmed_quote` (BEFORE UPDATE OR DELETE em `quotes`) | Bloqueia alteração de `total`, `discount`, `installments`, `interval_days`, `expected_delivery`, `price_list_id`, `notes`, `customer_id`, `customer_name`, `customer_company`, `number`, `created_at`, `b2b_confirmed_at`, `commercial_terms` e `deleted_at`; bloqueia mudança de origem/empresa/lojista; bloqueia hard delete |
| `trg_b2b_guard_b2b_quote_insert` (BEFORE INSERT em `quotes`) | `origin = 'B2B'` só é aceito dentro da finalização (`b2b.finalizing = 'on'`) |
| `trg_b2b_protect_confirmed_quote_items` (BEFORE INSERT/UPDATE/DELETE em `quote_items`) | Bloqueia alteração de `quote_id`, `product_name`, `product_sku`, `quantity`, `price`, `base_price`, `discount` e `subtotal`; bloqueia exclusão e reassociação a outro produto |

Mensagens reais:

- `Pedido B2B confirmado e imutavel: valores e condicoes comerciais nao podem ser alterados.`
- `Itens de pedido B2B confirmado sao imutaveis.`
- `Pedido B2B confirmado nao pode ser excluido: o historico de compras e preservado. Use o cancelamento.`
- `Pedidos B2B so podem ser criados pela finalizacao do carrinho.`
- `Nao e possivel adicionar itens a um pedido B2B confirmado.`
- `Nao e possivel excluir itens de um pedido B2B confirmado.`

Única exceção: `product_id` pode ser **anulado** pelo `ON DELETE SET NULL` do cadastro de produtos — SKU, descrição e preço permanecem congelados, ou seja, o histórico não se perde.

### 7.2 Isolamento (RLS)

- `quote_status_history`: leitura pela distribuidora da própria empresa (`b2b_is_distributor_member`) e pelo lojista dono do pedido (`buyer_customer_profile_id = b2b_current_customer_profile()`); **sem** escrita para `authenticated`.
- `quotes` / `quote_items`: as políticas existentes do CRM (por `company_id` da distribuidora) continuam valendo; a camada B2B acrescenta o recorte por perfil do lojista nas funções de leitura do portal.
- Funções do portal (`b2b_my_orders`, `b2b_my_distributors`, `b2b_my_order_detail`) são `SECURITY DEFINER` e **recalculam o escopo do chamador** a partir de `auth.uid()` — não aceitam o lojista como parâmetro. `anon` não tem `EXECUTE`.
- `b2b_effective_price` só é executável por `service_role`.

### 7.3 Permissões administrativas

Nenhuma permissão é concedida automaticamente: `b2b_set_order_status` exige `member_can(company_id, 'create_orders')` — o mesmo padrão de permissão do CRM, sem concessões a partir da migration.

### 7.4 Sem mensagens automáticas

Nenhum envio por WhatsApp ou e-mail foi implementado. A confirmação do pedido é registrada no banco e exibida no portal.

---

## 8. Interface

### 8.1 Portal do lojista — `src/routes/meus-pedidos.tsx` (rota `/meus-pedidos`)

Consome `b2b_my_orders`, `b2b_my_distributors` e `b2b_my_order_detail`.

Exibido na listagem: **número do pedido**, **nome da distribuidora**, **data**, **quantidade de itens**, **valor total** e **status**.

- **Filtros**: por distribuidora (`b2b_my_distributors` devolve as distribuidoras *com pedidos* do lojista), por período (data inicial/final), por status e **pesquisa por número do pedido**.
- **Paginação e filtragem no banco**: `b2b_my_orders` aplica `LIMIT`/`OFFSET` (limite máximo 100) e todos os filtros na própria consulta — a interface não filtra em memória.
- **Detalhe**: itens com nome, SKU, quantidade, preço unitário, preço de tabela, desconto e subtotal; total; condições comerciais confirmadas; histórico de status com responsável e data.
- Os dados exibidos são os do **snapshot congelado**, não do cadastro atual de produtos.

### 8.2 CRM da distribuidora — `src/routes/app.$slug.orders.index.tsx`

- Lista os pedidos da **própria** empresa, com as ações de status do fluxo (Recebido → Em análise → Aprovado → Separação → Faturado → Enviado para entrega → Concluído / Cancelar) chamando `b2b_set_order_status`.
- A ação só aparece/é executada quando o membro tem a permissão `create_orders`; a validação definitiva é a do banco.
- Clientes, produtos e valores comerciais exibidos são os da empresa logada: nenhuma consulta a pedido de concorrente é possível.

### 8.3 Finalização no carrinho — `src/routes/store.$slug.carrinho.tsx` / `src/hooks/use-store-cart.ts`

A finalização chama `b2b_create_order` (modo servidor). O navegador exibe apenas a prévia; os valores, o desconto e o total definitivos são calculados e gravados no backend.

---

## 9. Ordem de execução

### 9.1 Pré-requisitos

Aplicar, **nesta ordem**, as migrations anteriores (dependências de `profiles`, `customer_profiles`, `companies`, `memberships`, `member_permissions`, `distributor_customers`, `customers`, `price_lists`, `products`, `quotes`, `quote_items`, `buyer_carts`, `buyer_cart_items`, `buyer_cart_orders`):

1. `supabase/migrations/20260613033129_*.sql` (base do CRM)
2. `supabase/migrations/20261207120100_b2b_distributor_customers.sql`
3. `supabase/migrations/20261207130400_b2b_security_hardening.sql`
4. `supabase/migrations/20261207150000_b2b_persistent_carts.sql`
5. `supabase/migrations/20261207160000_b2b_orders_history.sql` ← **Etapa 6**

### 9.2 Passo a passo no SQL Editor

1. Abra o **SQL Editor** do projeto Supabase.
2. Cole **o arquivo inteiro** `supabase/migrations/20261207160000_b2b_orders_history.sql` e execute.
3. Confirme que nenhum `ERROR` apareceu e que os `NOTICE` de diagnóstico foram emitidos:
   - `[b2b][E6] quote_status_history possui N politica(s) RLS.`
   - `[b2b][E6] dominio de status do pedido ampliado.`
4. Registre a migration em `supabase_migrations.schema_migrations` (tabela usada pelo projeto), seguindo o padrão das migrations anteriores:

```sql
INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES (
  '20261207160000',
  'b2b_orders_history',
  ARRAY[]::text[]
)
ON CONFLICT (version) DO NOTHING;
```

5. **Não** execute o script de testes dentro de uma transação externa: ele abre e fecha a própria transação por teste (`BEGIN;` … `ROLLBACK;`).

### 9.3 Arquivos de frontend

Os arquivos de frontend já estão versionados e não exigem passo de banco:

- `src/routes/meus-pedidos.tsx` (rota registrada em `src/routeTree.gen.ts`)
- `src/routes/app.$slug.orders.index.tsx`
- `src/routes/store.$slug.carrinho.tsx`
- `src/lib/b2b-orders.ts`, `src/lib/quotes-update.functions.ts`
- `src/integrations/supabase/types.ts` (tipos das novas RPCs)

---

## 10. Testes

Script: **`supabase/b2b_orders_tests.sql`** — 12 cenários, executados no SQL Editor, **arquivo inteiro**, sem `BEGIN`/`COMMIT` externo.

Cada teste é isolado: abre `BEGIN;`, prepara fixtures, executa as asserções em bloco `DO`, e fecha com `ROLLBACK;`. Nada é gravado no banco ao final.

### 10.1 Cenário do brief × verificação no script

| Cenário do brief | Verificação no script |
| --- | --- |
| Finalização: usuário autenticado, perfil global, vínculo aprovado, distribuidora, produtos/estoque, preços, cálculo no backend, criação do pedido e dos itens, número, data/hora e conversão do carrinho, tudo transacional | **T01** |
| Duplicidade de finalização | **T02** |
| Histórico imutável: valores confirmados, condições comerciais, número, lixeira e status fora do fluxo | **T03** (duas metades: negação por RLS e por trigger) e **T05** |
| Alterações posteriores no cadastro do produto não modificam pedidos anteriores | **T04** |
| Pedido B2B só nasce pela finalização; item não pode ser acrescentado depois | **T06** |
| Fluxo de status completo (7 transições + criação = 8 linhas de histórico) com responsável registrado | **T07** |
| Permissão `create_orders` para alterar status; transição inválida; cancelamento | **T08** |
| Lojista não consulta pedidos de outro lojista | **T09** |
| Distribuidora não consulta pedidos de concorrente | **T10** |
| Portal do lojista: filtros (distribuidora, período, status), pesquisa por número, paginação e detalhe | **T11** |
| Mesmo lojista em duas distribuidoras diferentes (pedido de cada uma, tela única, sem misturar dados) | **T12** |

### 10.2 Fixtures

O script **descobre** as fixtures no banco (empresas, membros, produtos, perfis) e grava em GUCs de sessão (`b2b.company_um`, `b2b.company_dois`, `b2b.membro_um`, `b2b.membro_sem_um`, `b2b.product_um`, `b2b.product_um2`, `b2b.product_dois`, `b2b.user_a`, `b2b.user_b`). O que não for encontrado gera `SKIP` com o motivo, sem reprovar o script.

Os ajudantes `pg_temp.b2b6_*` (todos `SECURITY DEFINER`, `SET search_path = public, pg_temp`) reconciliam, dentro da transação do teste: perfil global, cliente comercial, lista de preços com desconto, vínculo `distributor_customers` `pending` → `approved` (com `decided_by` válido via `request.jwt.claims`), estoque do produto, carrinho aberto e itens.

### 10.3 Saída e resumo

Cada teste emite `NOTICE` no formato:

```
NOTICE: [b2b][T01] PASS: ...
NOTICE: [b2b][T01] FAIL: ...
NOTICE: [b2b][T01] SKIP: ...
```

Ao final, o script imprime o resumo:

```sql
SELECT (SELECT last_value FROM pg_temp.b2b_passed)  - 1 AS testes_aprovados,
       (SELECT last_value FROM pg_temp.b2b_failed)  - 1 AS testes_reprovados,
       (SELECT last_value FROM pg_temp.b2b_skipped) - 1 AS testes_ignorados,
       12 AS testes_previstos;
```

(A subtração de 1 neutraliza o `nextval` de linha de base das sequências de contagem.)

### 10.4 Observações do harness

- **RLS filtra silenciosamente**: uma operação proibida pela política **não** lança exceção — ela afeta **0 linhas**. Por isso as mutações recusadas são avaliadas por `ROW_COUNT` (e não por "esperar erro"). Só as exceções vindas de trigger são determinísticas, e por isso os testes que dependem delas rodam com o papel do dono da tabela.
- Leituras diretas de `quotes` / `quote_items` sob RLS podem devolver `NULL` para o lojista: o script usa os ajudantes `SECURITY DEFINER` (`pg_temp.b2b6_quote`, `pg_temp.b2b6_quote_items`) para inspecionar o estado real.
- Os testes comparam **linha de base × linha de depois** (contadores, não IDs fixos), para não depender do histórico do banco.

---

## 11. Riscos residuais e pendências

| # | Item | Impacto / providência |
| --- | --- | --- |
| 1 | **Migration não aplicada** | As funções e triggers da Etapa 6 só existem depois de aplicar `20261207160000_b2b_orders_history.sql` no banco. O frontend da Etapa 6 depende disso. |
| 2 | **Script de testes não executado** | Os 12 cenários estão escritos e revisados contra o SQL real da migration, mas **não foram rodados**: não há backend Supabase disponível nesta tarefa. Execute `supabase/b2b_orders_tests.sql` no SQL Editor e confira o resumo final. |
| 3 | Colunas `price_lists.adjustment_type` / `adjustment_percent` | A resolução de preço depende delas; se não existirem no banco, o preço efetivo cai no preço de tabela (`b2b_effective_price` já trata `NULL` com `COALESCE`). |
| 4 | `quotes.customer_id` `NOT NULL` | Se a coluna for `NOT NULL` no banco existente, o pedido só é emitido quando existe cliente comercial vinculado na distribuidora (a função dá erro claro nesse caso). |
| 5 | Coexistência `next_quote_number` × `b2b_next_quote_number` | Ambas existem; a finalização B2B usa `b2b_next_quote_number`. Avaliar a convergência para uma única função numa manutenção futura. |
| 6 | `quote_items.subtotal` generated × comum | A migration monta os `INSERT` dinamicamente para os dois casos; a trigger de imutabilidade só congela `subtotal` quando a coluna **não** é generated. |
| 7 | Guardas de UI não substituem o banco | A interface esconde ações sem permissão, mas a validação real está no banco (RLS + triggers + `member_can`). Nunca tratar a UI como controle de segurança. |
| 8 | `b2b_effective_price` restrita a `service_role` | A função não pode ser chamada diretamente pelo cliente; o preço é obtido pelas funções de carrinho/finalização. Qualquer novo consumidor deve seguir o mesmo padrão. |
| 9 | Sem envio automático | WhatsApp/e-mail continuam fora do escopo, conforme a restrição do projeto: nenhuma mensagem é enviada automaticamente. |
| 10 | Concorrência de estoque | O `FOR UPDATE` do carrinho serializa finalizações do **mesmo** carrinho; dois carrinhos distintos do mesmo lojista ainda disputam estoque, e a revalidação ocorre na mesma transação da finalização. |

---

## 12. Glossário rápido

| Termo | Onde |
| --- | --- |
| Pedido B2B | `quotes` com `origin = 'B2B'` e `buyer_customer_profile_id` |
| Confirmação / finalização | `b2b_create_order` |
| Snapshot imutável | `quote_items.product_name/product_sku/quantity/price/base_price/discount/subtotal` + `quotes.commercial_terms` |
| Histórico de status | `quote_status_history` (escrita só por trigger) |
| Portal do lojista | `/meus-pedidos` (`b2b_my_orders`, `b2b_my_distributors`, `b2b_my_order_detail`) |
| Condução do status | `b2b_set_order_status` (exige `create_orders`) |
