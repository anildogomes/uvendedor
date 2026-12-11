# Portal B2B Multidistribuidora — Etapa 4 (cadastro global e solicitação manual de acesso)

Fluxo de entrada do **lojista na loja virtual** e de **aprovação comercial pela
distribuidora**. Uma única migration versionada
(`supabase/migrations/20261207140000_b2b_access_requests_workflow.sql`) é
aplicada **depois** das migrations da Etapa 2 (4 arquivos) e da Etapa 3 (5
arquivos).

> **Estado atual:** migration e testes foram **escritos e versionados**, mas
> **NÃO foram aplicados no banco** — não há backend Supabase disponível para
> as ferramentas desta tarefa. O script de testes **também não foi executado**.
> A validação precisa ser feita no projeto Supabase (SQL Editor) antes de
> considerar a Etapa 4 validada.

---

## 1. O que a etapa entrega

| # | Item do brief | Onde está implementado |
|---|---|---|
| 1 | **Cadastro global único** — o lojista usa o Supabase Auth existente; o perfil global (`customer_profiles`) é criado **uma única vez** e reutilizado em todas as distribuidoras | `b2b_ensure_customer_profile()` (Etapa 2) + `src/routes/auth.tsx` (`mode=signup`) + `src/components/store-access-panel.tsx` |
| 2 | **Preservar a URL da loja** que originou o acesso e voltar automaticamente para ela após o cadastro/login | `src/routes/store.$slug.tsx` (painel) + `src/routes/auth.tsx` (`redirect`/`next`) |
| 3 | **Solicitação de acesso** quando não há relacionamento com a distribuidora | `b2b_request_distributor_access(company)` |
| 4 | **Estados vistos pelo lojista**: `none` / `pending` / `approved` / `rejected` / `blocked` com mensagem clara e sem solicitação duplicada | `b2b_customer_access_state(company)` + `src/components/store-access-panel.tsx` |
| 5 | **Aprovação no CRM da distribuidora**: fila, dados cadastrais, data, histórico, Aprovar / Rejeitar / Bloquear / Reativar com justificativa | `b2b_list_access_requests`, `b2b_update_distributor_access`, `b2b_access_request_history` + `src/routes/app.$slug.solicitacoes.tsx` |
| 6 | **Somente OWNER ou permissão explícita** (`manage_access_requests`) da **própria** distribuidora | `b2b_can_decide_customer_access(company)` + `src/hooks/use-permission.tsx` |
| 7 | **Independência entre distribuidoras** (aprovar na Um não altera a Dois) | vínculo por par `(company_id, customer_id)` com `UNIQUE` + trigger de guarda por vínculo |
| 8 | **Sem duplicar usuários** e **sem memberships para clientes externos** | `customer_profiles.user_id` único; nenhuma linha em `memberships` é criada pelo fluxo do lojista |

**Fora do escopo (restrições respeitadas):** não há sistema de convite; não há
aprovação automática; o login administrativo atual não foi alterado; nenhuma
notificação automática por WhatsApp/e-mail.

---

## 2. Regras garantidas pelo banco (fonte da verdade)

Toda a regra abaixo está imposta por **RPC/RLS/trigger** — nunca apenas pela
tela. Se a UI for contornada, o banco nega.

### 2.1 Cadastro global

- `b2b_ensure_customer_profile()` é **idempotente**: `INSERT ... ON CONFLICT
  (user_id) DO UPDATE SET updated_at = now()`. Chamar duas vezes devolve **o
  mesmo `id`** e mantém **uma única linha** em `customer_profiles`.
- O perfil é global: **não tem `company_id`**. O mesmo perfil atende a todas
  as distribuidoras.
- O vínculo entre `auth.users` e `customer_profiles` é 1:1
  (`customer_profiles.user_id` é `UNIQUE`).
- Lojista **nunca** recebe `memberships`: `memberships` representa equipe da
  distribuidora, não cliente externo.

### 2.2 Solicitação (`b2b_request_distributor_access`)

| Situação do vínculo | Resultado |
|---|---|
| não existe | cria o vínculo **nascendo `pending`** (aprovação é sempre manual) |
| `pending` | devolve **o mesmo vínculo** (não duplica) |
| `approved` | devolve **o mesmo vínculo** (já tem acesso; não duplica) |
| `rejected` | **UPDATE do mesmo vínculo** para `pending` — preserva `rejected_at` e o histórico anterior |
| `blocked` | **EXCEPTION 42501** — a reativação é decisão da **distribuidora** |

Pré-condições: `b2b_company_accepts_access_requests(company)` deve ser `true`
e o perfil do lojista não pode estar bloqueado.

### 2.3 Guarda de transição (`b2b_distributor_customers_guard`)

`BEFORE INSERT OR UPDATE` em `distributor_customers`:

- **INSERT** força `status='pending'`, `requested_at = now()` e zera
  `approved_at` / `rejected_at` / `blocked_at` / `decided_by` /
  `decision_reason` — ninguém cria vínculo já aprovado.
- **UPDATE** só avança o relógio (`*_at`, `decided_by`) quando o `status`
  realmente muda.
- Transições permitidas:

| De → Para | Permitido |
|---|---|
| `pending` → `approved` / `rejected` / `blocked` | sim |
| `approved` → `blocked` / `rejected` / `pending` | sim |
| `rejected` → `pending` / `approved` / `blocked` | sim |
| `blocked` → `pending` / `approved` / `rejected` | sim |

- Ao entrar em `pending` (nova solicitação) o `decision_reason` é zerado e
  `decided_by` fica `NULL` — **exceto** quando o vínculo estava `blocked`
  (reativação), caso em que o **motivo do bloqueio é preservado** para a
  distribuidora.
- O histórico (`distributor_customer_status_history`) é **append-only**, escrito
  apenas pela trigger `trg_b2b_log_distributor_customer_status` — a
  re-solicitação **não apaga** o histórico anterior.

### 2.4 Decisão da distribuidora (`b2b_update_distributor_access`)

| Ação | Transição | Justificativa |
|---|---|---|
| `approve` | `pending`/`rejected` → `approved` | obrigatória |
| `reject` | `pending`/`rejected` → `rejected` | **obrigatória** |
| `block` | qualquer situação (exceto já `blocked`) → `blocked` | **obrigatória** |
| `reactivate` | `blocked` → **`pending`** (nunca `approved`) | **obrigatória** |

- Ação inválida → **EXCEPTION 22023**.
- `b2b_update_distributor_access` exige `b2b_can_decide_customer_access(company)`.
- `reactivate` **devolve para `pending`**: a aprovação continua sendo humana.

### 2.5 Quem pode decidir (`b2b_can_decide_customer_access`)

`true` somente se o `auth.uid()`:

1. é membro **ACTIVE** da **própria** distribuidora com `role = 'OWNER'`; **ou**
2. é membro **ACTIVE** da **própria** distribuidora com linha explícita em
   `member_permissions` (`permission_key = 'manage_access_requests'`,
   `allowed = true`).

Vendedores (`role = 'SELLER'`) **não** recebem a permissão automaticamente — só
passam a decidir se um administrador cadastrar explicitamente a chave de
permissão. O frontend (`src/hooks/use-permission.tsx`) usa a **mesma chave**,
então a UI e o banco coincidem.

### 2.6 Fila da distribuidora (`b2b_list_access_requests`)

- Escopo: **somente** os vínculos da empresa informada (`company_id = p_company_id`).
- Exige `b2b_is_distributor_member(company)` **E** `b2b_can_decide_customer_access(company)`.
- Filtro por situação (`p_status`), busca textual (`p_search` — nome, e-mail,
  empresa, documento, telefone) e paginação (`p_limit`, `p_offset`) são
  **executados no banco**; `total_count` vem de `count(*) OVER ()`.
- `p_limit` é limitado a `LEAST(GREATEST(COALESCE(p_limit,25),1),200)`.

### 2.7 Preço protegido

Nada mudou na Etapa 3: apenas `status = 'approved'` libera preço
(`b2b_can_view_protected_price`, `b2b_store_prices`,
`b2b_store_catalog_priced`) e compra (`b2b_create_order`). `pending`,
`rejected` e `blocked` **não** acessam preço protegido.

---

## 3. Dependências (ordem de execução)

| # | Arquivo | Etapa |
|---|---------|-------|
| 1 | `20261207120000_b2b_customer_profiles.sql` | 2 |
| 2 | `20261207120100_b2b_distributor_customers.sql` | 2 |
| 3 | `20261207120200_b2b_distributor_customer_status_history.sql` | 2 |
| 4 | `20261207120300_b2b_customers_association.sql` | 2 |
| 5 | `20261207130000_b2b_public_catalog_and_price_mask.sql` | 3 |
| 6 | `20261207130100_b2b_protected_price_access.sql` | 3 |
| 7 | `20261207130200_b2b_carts.sql` | 3 |
| 8 | `20261207130300_b2b_orders_and_quotes_rls.sql` | 3 |
| 9 | `20261207130400_b2b_security_hardening.sql` | 3 |
| **10** | **`20261207140000_b2b_access_requests_workflow.sql`** | **4** |

A migration da Etapa 4 **cria ou substitui** apenas objetos próprios
(`b2b_can_decide_customer_access`, trigger de guarda, `b2b_request_distributor_access`,
`b2b_update_distributor_access`, `b2b_decide_distributor_access`,
`b2b_customer_access_state`, `b2b_list_access_requests`,
`b2b_access_request_history`) e o índice
`idx_distributor_customers_company_requested`. Ela **não recria** tabelas da
Etapa 2 nem duplica mecanismos de alerta — reaproveita o histórico append-only
existente.

### Registro em `supabase_migrations.schema_migrations`

```sql
INSERT INTO supabase_migrations.schema_migrations (version, statements, name)
VALUES ('20261207140000', ARRAY['b2b_access_requests_workflow'], 'b2b_access_requests_workflow')
ON CONFLICT (version) DO NOTHING;
```

---

## 4. Testes

Script: **`supabase/b2b_access_requests_tests.sql`** (12 testes, T01–T12).

**Como rodar:** SQL Editor → **New query** → cole o arquivo **inteiro** →
**Run**. Não envolver o arquivo em `BEGIN/COMMIT` externo (cada bloco já tem
seu `BEGIN/ROLLBACK`). Antes, aplique as migrations 1–10 da tabela acima.

**Saída esperada:** um `NOTICE` por teste no formato `[b2b][Txx] PASS | FAIL |
SKIP` e, na última query, o resumo (`testes_aprovados`, `testes_reprovados`,
`testes_ignorados`, `testes_previstos = 12`).

**Fixtures:** descobertos automaticamente — duas distribuidoras com loja
habilitada e membro `ACTIVE`, dois `OWNER`, um `SELLER` sem permissão, dois
lojistas (`customer_profiles.status = 'active'`, sem vínculo nas duas
distribuidoras) e um usuário do Auth sem `customer_profiles`. Fixture ausente
⇒ **SKIP** com a orientação do que criar. Para fixar manualmente:

```sql
SELECT set_config('b2b.company_um',   '<uuid Distribuidora Um>', false);
SELECT set_config('b2b.company_dois', '<uuid Distribuidora Dois>', false);
```

Todas as escritas dos testes rodam em `BEGIN; ... ROLLBACK;` — **nada é
gravado** e nenhum registro existente é removido de forma permanente.

### Cobertura (2 lojistas × 2 distribuidoras, combinações de aprovação)

| # | Cenário | Verificação no script |
|---|---|---|
| T01 | Cadastro global criado **uma única vez** | `b2b_ensure_customer_profile()` 2× → mesmo `id`; 1 linha em `customer_profiles`; e-mail/nome preenchidos |
| T02 | Solicitação cria `pending` e **não duplica** | 2× `b2b_request_distributor_access` → mesmo vínculo; 1 vínculo no par; `can_request = false` |
| T03 | **Independência entre distribuidoras** | Lojista A `pending` nas duas; Um aprova (Um=`approved`, Dois=`pending`); Dois rejeita (Dois=`rejected`, Um=`approved`) |
| T04 | Rejeição + nova solicitação **sem apagar o histórico** | Novo pedido → **mesmo `link_id`**, `pending`, `rejected_at` preservado, histórico append-only com o motivo anterior |
| T05 | Bloqueio impede nova solicitação | Pedido bloqueado → exceção; estado `blocked`, `can_request = false`, motivo informado |
| T06 | Reativação volta para `pending` (**nunca** `approved`) | `reactivate` → `pending`, motivo preservado, `b2b_can_view_protected_price = false` |
| T07 | Só o OWNER da **própria** distribuidora decide | Admin da Dois aprovando vínculo da Um → negado; lojista auto-aprovando → negado; admin da Um aprova |
| T08 | Vendedor não decide e não vê a fila | `b2b_update_distributor_access` → negado; `b2b_list_access_requests` → negado |
| T09 | Fila escopada, filtro e paginação **no banco** | contagem da fila = vínculos da Um (via `total_count`); nenhum vínculo da Dois; filtro `approved` = 0; busca por e-mail = 1; `p_limit=1` ≤ 1 linha; lojista lendo a fila → negado |
| T10 | Estados/mensagens vistos pelo lojista | `none` (pode solicitar) → `pending` (não) → `rejected` (pode, com motivo) → `approved` (não) |
| T11 | Só `approved` libera preço protegido | `b2b_can_view_protected_price` falso em `pending`/`rejected`/`blocked`, verdadeiro em `approved` |
| T12 | **Não duplica usuários** | 1 usuário em `auth.users` com o mesmo e-mail; 1 `customer_profiles`; 0 `memberships`; login administrativo intacto |

---

## 5. Arquivos do frontend envolvidos

| Arquivo | Papel |
|---|---|
| `src/components/store-access-panel.tsx` | Painel da loja: estado do acesso, botão de solicitação, mensagens por situação |
| `src/routes/store.$slug.tsx` | Integra o painel e recarrega os **preços protegidos do backend** após a aprovação (`priceRefreshKey`) |
| `src/routes/auth.tsx` | Entrar / **criar conta** (`mode=signup`), preservando o retorno à loja de origem |
| `src/routes/app.$slug.solicitacoes.tsx` | Fila de solicitações da distribuidora: Aprovar / Rejeitar / Bloquear / Reativar + justificativa, com filtro e paginação no banco |
| `src/routes/app.$slug.contacts.tsx` | Link **"Solicitações de acesso"** no hub Cadastros (condicional a `PERMISSIONS.MANAGE_ACCESS_REQUESTS`) — **não** é entrada na sidebar (regra do `AGENTS.md`) |
| `src/hooks/use-permission.tsx` | Chave `manage_access_requests` (mesma do banco) |
| `src/integrations/supabase/types.ts` | Tipagem das RPCs novas |

A rota `/app/$slug/solicitacoes` já estava registrada no `routeTree.gen.ts`
(versionado) — nenhuma edição manual do roteador foi necessária.

---

## 6. Riscos residuais e pendências

1. **Migration não aplicada e testes não executados** — não há backend Supabase
   disponível para as ferramentas desta tarefa. A Etapa 4 **não pode ser
   declarada validada** até que as migrations 1–10 sejam aplicadas e
   `supabase/b2b_access_requests_tests.sql` rode com 12/12 PASS.
2. **Sem harness de teste autenticado executável no repositório** — a validação
   de sessão real (login, claims, RLS via PostgREST) fica no script SQL; não
   há suíte automatizada (Vitest/Playwright) no projeto.
3. **Fixtures dependem de dados reais** — se o banco não tiver duas
   distribuidoras com loja habilitada e dois lojistas, os testes saem **SKIP**;
   a criação dos fixtures é manual e está documentada acima.
4. **Erro de typecheck pré-existente** em `src/components/app-topbar.tsx(63,46)`
   (tipagem de `subscribeCustomerFormState`) — **fora do escopo** desta etapa,
   pertencente ao módulo do CRM de Atendimento; mantido intacto de propósito.
5. **Sem notificação automática** (WhatsApp/e-mail) — restrição permanente do
   projeto; o lojista precisa acessar a loja para ver o estado.
6. **Reativação é sempre um passo intermediário** (`blocked` → `pending`): a
   aprovação final continua sendo humana, por decisão do negócio.
7. **RLS é a fonte da verdade** — regras aplicadas só no frontend são
   insuficientes; por isso todos os cenários acima rodam no banco.
