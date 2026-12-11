# Portal B2B Multidistribuidora — Etapa 5 (carrinhos persistentes e independentes por distribuidora)

Carrinho do lojista que **sobrevive ao logout e à troca de dispositivo**,
permanece **persistente no Supabase** (o `localStorage` é apenas cache
auxiliar) e é **independente por distribuidora**: um lojista pode ter um
carrinho aberto na Distribuidora Um e outro na Dois, sem mistura de itens.

> **Estado atual:** a migration foi **escrita e versionada**, mas **NÃO foi
> aplicada no banco** e o script de testes **NÃO foi executado** (não há
> ferramenta de SQL disponível nesta etapa). Aplicar manualmente pelo SQL
> Editor do Supabase, na ordem indicada na seção 5, e rodar o script de testes
> da seção 6.

---

## 1. Identificação do carrinho

O carrinho é identificado pela **tríade**:

| Dimensão | Onde fica | Quem define |
|---|---|---|
| Perfil **global** do lojista | `buyer_carts.customer_profile_id` → `customer_profiles.id` | derivado de `auth.uid()` no servidor (`b2b_current_customer_profile()`) |
| **Distribuidora** acessada | `buyer_carts.company_id` | a distribuidora da loja visitada no momento |
| **Relacionamento comercial aprovado** | `distributor_customers.status = 'approved'` | decisão da distribuidora (nunca automática) |

Regras garantidas pelo banco:

1. **Um carrinho aberto por par (distribuidora, lojista)** — índice único
   parcial `uq_buyer_carts_open` em `buyer_carts (company_id,
   customer_profile_id) WHERE status = 'open'`.
2. **Toda operação exige vínculo `approved`** — `b2b_require_approved_relationship()`
   é chamada por todas as RPCs de carrinho e pela finalização; `pending`,
   `rejected` e `blocked` não operam nem leem o carrinho.
3. **O navegador nunca informa de quem é o carrinho** — não existe parâmetro
   de lojista em nenhuma RPC de carrinho.

---

## 2. Funcionalidades entregues

| # | Funcionalidade | Onde |
|---|---|---|
| 1 | Adicionar produto | `b2b_cart_add_item(company, product, qty)` |
| 2 | Alterar quantidade | `b2b_cart_set_item_qty(company, product, qty)` (qty `0` = remover) |
| 3 | Remover produto | `b2b_cart_remove_item(company, product)` |
| 4 | Visualizar itens (nome, SKU, imagem, estoque, preço, total da linha) | `b2b_cart_get(company)` |
| 5 | Visualizar subtotais e total estimado | colunas `unit_price` / `line_total` de `b2b_cart_get` (calculadas no servidor) |
| 6 | Consultar o contador de itens (badge do ícone) | `b2b_cart_count(company)` |
| 7 | Recuperar o carrinho após logout | tudo em `buyer_carts` / `buyer_cart_items` (o logout só invalida a sessão) |
| 8 | Recuperar o carrinho em outro dispositivo | o carrinho é lido pelo par (usuário autenticado × distribuidora), sem estado local |
| 9 | Persistir alterações automaticamente | cada ação do carrinho grava no Supabase na hora (sem botão de "salvar") |

---

## 3. Persistência

| Camada | Onde | Observação |
|---|---|---|
| **Principal (fonte da verdade)** | `public.buyer_carts`, `public.buyer_cart_items` (Supabase/Postgres) | RLS habilitada; escrita só por RPC `SECURITY DEFINER` |
| **Cache auxiliar** | `localStorage` (`uv:store-cart:{slug}:u{userId}`) | apenas para o **visitante sem perfil de lojista**; é reidratado do servidor e nunca usado como valor oficial |
| **Conversão em pedido** | `public.buyer_cart_orders` | uma linha por carrinho (trava de idempotência) |

O carrinho do **lojista autenticado** nunca é reconstruído a partir do
`localStorage`: o hook `src/hooks/use-store-cart.ts` lê `b2b_cart_get` e, em
cada ação, grava no servidor e re-lê o estado. O `localStorage` é apenas
fallback do visitante sem vínculo.

---

## 4. Independência entre distribuidoras

* Cada distribuidora tem **o seu próprio carrinho** (`id` e `status`
  próprios), com o índice único parcial `uq_buyer_carts_open` garantindo
  apenas um carrinho **aberto** por par.
* As RPCs recebem **sempre** a `company_id` da distribuidora acessada e
  filtram por ela: um item adicionado na Um **nunca** aparece no carrinho da
  Dois (e vice-versa).
* O estado de cada carrinho é independente: um carrinho pode estar
  `converted` na Um e `open` na Dois.

---

## 5. Preços, estoque e finalização

### Preço (informativo no carrinho, oficial só no servidor)

* Nenhuma RPC de carrinho aceita preço vindo do navegador —
  `b2b_cart_add_item`, `b2b_cart_set_item_qty`, `b2b_cart_remove_item`,
  `b2b_cart_get`, `b2b_cart_count` e `b2b_create_order` **não têm argumento
  de preço** (verificado pelo teste T09).
* O preço exibido vem de `public.b2b_effective_price(company, profile, product)`
  (lista de preços do lojista / condição comercial), calculado no backend.
* Na finalização o preço é **revalidado**: o valor gravado no pedido é o
  preço vigente no servidor naquele momento.

### Validações do backend (`b2b_cart_assert_available`)

| Verificação | Regra |
|---|---|
| Produto pertence à distribuidora | `products.company_id = company_id` |
| Produto ativo (publicado) | `products.hidden = false` |
| Disponibilidade | produto visível no catálogo |
| Estoque | `stock IS NULL` (saldo desconhecido) libera; caso contrário, `stock >= quantidade` |
| Condições comerciais | preço efetivo resolvido (`b2b_effective_price`); preço inexistente bloqueia |

### Finalização (`b2b_create_order`)

1. Exige lojista autenticado **com vínculo aprovado**.
2. Trava o carrinho (`FOR UPDATE`) → duas finalizações simultâneas não criam
   dois pedidos.
3. Trava a distribuidora (`b2b_next_quote_number`) → numeração de pedido
   serializada por empresa (evita números duplicados).
4. Revalida **preço, estoque e produto ativo** item a item; qualquer
   divergência aborta a operação **sem pedido gravado** (transacional).
5. Grava o pedido (`quotes` com `origin = 'B2B'`, `status = 'SENT'`) e os
   itens com os valores **confirmados pelo servidor**.
6. Registra a conversão em `buyer_cart_orders` (`ON CONFLICT (cart_id) DO
   NOTHING`) — trava de **idempotência**.
7. Marca o carrinho como `converted` e **cria um novo carrinho vazio** para a
   próxima compra.
8. **Repetir a finalização devolve o mesmo pedido** (sem duplicar), inclusive
   quando o carrinho já está vazio.

---

## 6. Segurança

| Cenário | Garantia (no banco) |
|---|---|
| Lojista acessa o carrinho de outro lojista | RLS `b2b_lojista_le_o_proprio_carrinho` (dono = perfil derivado de `auth.uid()`) |
| Distribuidora acessa o carrinho de outra empresa | RLS `b2b_distribuidora_le_carrinhos_da_propria_empresa` (`b2b_is_distributor_member(company_id)`) |
| Operação sem vínculo aprovado | `b2b_require_approved_relationship()` nega **toda** operação (ler e escrever) |
| Preço/estoque/status alterados pelo navegador | não existem argumentos para isso; valores são recalculados no servidor |
| Cliente trocando `company_id` | a RPC valida vínculo aprovado na empresa informada e filtra o carrinho por ela |

---

## 7. Interface

| Elemento | Arquivo |
|---|---|
| Ícone do carrinho + contador de itens | `src/components/store-cart-button.tsx` (badge com `b2b_cart_count`) |
| Painel / página do carrinho (itens, quantidades, remoção, resumo financeiro, finalizar pedido) | `src/components/store-cart-panel.tsx`, `src/routes/store.$slug.carrinho.tsx` |
| Estado do carrinho (leitura + ações, com reidratação do servidor) | `src/hooks/use-store-cart.ts` |
| Cache auxiliar do visitante | `src/lib/cart-storage.ts` |
| Tipagem das RPCs e da tabela `buyer_cart_orders` | `src/integrations/supabase/types.ts` |

Mobile e performance: o carrinho é lido por RPC (uma chamada por ação),
sem refetch em loop; o badge só depende do contador devolvido pelo backend; o
`localStorage` não é lido no caminho do lojista autenticado.

---

## 8. Ordem de execução

Esta etapa tem **uma única migration nova**, que **substitui** as funções
criadas na Etapa 3 (mesmos nomes, corpo novo) e acrescenta a tabela de
conversão. Aplicar **depois** da Etapa 4.

| # | Arquivo | O que faz |
|---|---------|-----------|
| 10 | `20261207150000_b2b_persistent_carts.sql` | Etapa 5 — carrinho persistente, contador, validações e finalização transacional/idempotente |

### Passo a passo (SQL Editor do Supabase)

1. SQL Editor → **New query** → cole o conteúdo **inteiro** de
   `supabase/migrations/20261207150000_b2b_persistent_carts.sql` → **Run**.
2. Se falhar, **pare** e envie a mensagem de erro completa.
3. Nada é apagado: a migration usa `IF NOT EXISTS` / `CREATE OR REPLACE` /
   `DROP POLICY IF EXISTS` e pode ser reexecutada com segurança.

### Registro em `supabase_migrations.schema_migrations`

```sql
INSERT INTO supabase_migrations.schema_migrations (version, statements, name)
VALUES
  ('20261207150000', ARRAY['b2b_persistent_carts'], 'b2b_persistent_carts')
ON CONFLICT (version) DO NOTHING;
```

---

## 9. Testes

Script: **`supabase/b2b_carts_tests.sql`** — 12 testes (T01–T12). Todas as
escritas rodam em `BEGIN/ROLLBACK`; os contadores usam sequências temporárias
(`nextval` não é desfeito pelo rollback).

**Como rodar:** SQL Editor → **New query** → cole o arquivo **inteiro** →
**Run** (não envolver o arquivo inteiro em `BEGIN/COMMIT`).

**Saída esperada:** um `NOTICE` por teste no formato `[b2b][Txx] PASS | FAIL |
SKIP` e, na última query, o resumo (`testes_aprovados`, `testes_reprovados`,
`testes_ignorados`).

| # | Cenário do brief | Verificação no script |
|---|---|---|
| T01 | Persistência no Supabase | `buyer_carts`/`buyer_cart_items` gravados; `b2b_cart_get` traz preço e total calculados no servidor |
| T02 | Alterar quantidade, remover, contador | quantidade persistida, `b2b_cart_count` confere, remoção apaga só o item |
| T03 | Recuperação após logout | sem `sub` o servidor nega; ao autenticar de novo, os itens voltam |
| T04 | Recuperação em outro dispositivo | nova sessão do mesmo usuário devolve **o mesmo** carrinho (id e itens) e existe **um** carrinho aberto |
| T05 | **Isolamento entre duas distribuidoras** | carrinhos e contadores distintos; item da Um não aparece na Dois e vice-versa |
| T06 | Lojista não acessa carrinho alheio | RLS de `buyer_carts`/`buyer_cart_items` por dono do perfil |
| T07 | Distribuidora não acessa carrinho de outra empresa | RLS por `company_id` (a equipe da Um não enxerga a Dois) |
| T08 | Finalização transacional e idempotente | 1 pedido para 2 finalizações, carrinho `converted`, novo carrinho aberto e vazio, conversão registrada uma vez |
| T09 | Preço validado no backend | nenhuma RPC de carrinho aceita preço do navegador; carrinho e pedido usam o preço vigente do servidor |
| T10 | Estoque validado no backend | adição acima do estoque negada; estoque que cai antes da finalizar nega a finalização **sem** pedido gravado |
| T11 | Produto despublicado | finalização negada; o carrinho **sinaliza** o item indisponível (não o some da tela) |
| T12 | Vínculo não aprovado | leitura e escrita do carrinho negadas; nada é gravado |

**Fixtures:** descobertos automaticamente (duas distribuidoras com loja ativa e
membro `ACTIVE`, dois lojistas com perfil global ativo, produtos visíveis).
Fixture ausente ⇒ **SKIP** com a orientação do que criar. Para fixar
manualmente:

```sql
SELECT set_config('b2b.company_um',   '<uuid Distribuidora Um>', false);
SELECT set_config('b2b.company_dois', '<uuid Distribuidora Dois>', false);
```

Observações do harness:

* os ajustes de **estoque** e **publicação** de produto são feitos por
  ajudantes `pg_temp.b2b5_*` (`SECURITY DEFINER`), porque o lojista **não**
  tem permissão de `UPDATE` em `products` (a RLS exige `OWNER` da empresa);
* os carrinhos anteriores do lojista são limpos **dentro da transação do
  teste** (revertidos pelo `ROLLBACK`), para que as contagens não dependam de
  histórico;
* as contagens de pedidos/conversões usam **linha de base** (antes × depois).

---

## 10. Riscos residuais e pendências

1. **Migration não aplicada e testes não executados** — não há ferramenta de
   SQL disponível nesta etapa. Antes de considerar a Etapa 5 validada, aplicar
   a migration e rodar `supabase/b2b_carts_tests.sql` no projeto Supabase.
2. **Sem harness de teste autenticado no repositório** — não há suíte
   automatizada (Vitest/Playwright); a validação é feita pelo script SQL.
3. **`quotes.customer_id`** — o DDL original da tabela `quotes` não está
   versionado no repositório. A finalização resolve o cadastro comercial do
   lojista (vínculo aprovado → `customers.customer_profile_id`) e, se a coluna
   for `NOT NULL` e não houver cadastro vinculado, **falha com mensagem
   clara** em vez de violação genérica. Convém confirmar o DDL no banco.
4. **`quote_items.subtotal`** — pode ser coluna `GENERATED ALWAYS` (o insert é
   montado dinamicamente para os dois casos) ou coluna comum.
5. **Erro de typecheck pré-existente** em `src/components/app-topbar.tsx(63,46)`
   — **fora do escopo** desta etapa (módulo do CRM de Atendimento); mantido
   intacto.
6. **`npm run lint` do repositório já falha** com milhares de ocorrências de
   `prettier/prettier` — dívida de formatação pré-existente, não introduzida
   nesta etapa e não corrigida aqui.
7. **Sem envio automático por WhatsApp/e-mail** — não implementado (restrição
   permanente do projeto).
8. **RLS é a fonte da verdade** — todas as regras acima são exercidas no
   banco; validação apenas no frontend é insuficiente.
