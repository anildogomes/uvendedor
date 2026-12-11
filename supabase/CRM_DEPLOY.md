# Instalação do CRM Comercial no Supabase

O módulo do CRM (ETAPAS 1–6) está dividido em **14 migrations** em `supabase/migrations/`.
Elas **precisam ser aplicadas em ordem** e **uma execução por arquivo**.

> **Estado atual (ETAPA 6):** as 14 migrations já estão aplicadas no projeto Supabase
> vinculado (`wioommkwagemepenepcl`) e registradas em
> `supabase_migrations.schema_migrations` (versões `20261206120000` … `20261206160000`,
> incluindo `20261206140001`). Um `supabase db push` futuro **não** tentará reaplicá-las.
> As cópias geradas pela ferramenta durante a aplicação foram arquivadas em
> `supabase/applied_sql/` (não são migrations — não as execute).

## Por que "uma execução por arquivo"

O Postgres não permite que um valor recém-adicionado a um `enum` seja usado na mesma
transação que o adicionou. As migrations `20261206120000` (enums base) e
`20261206127000` (enums pós-venda/retorno/reagendado) adicionam valores; as migrations
seguintes já os utilizam em `CHECK`, views e funções.

O SQL Editor do Supabase executa **todo o script colado em uma transação única**.
Por isso: **um "Run" por arquivo**, na ordem abaixo.

## Ordem de execução

| # | Arquivo | O que faz |
|---|---------|-----------|
| 1 | `20261206120000_crm_commercial_enums.sql` | Enums base (`cancelado`, `atendimento`, `presencial`, `redes_sociais`, 4 resultados) |
| 2 | `20261206121000_crm_commercial_module.sql` | Módulo: tabelas (`crm_prospects`, `crm_seller_profiles`, histórico), colunas novas em `service_interactions`, RLS e permissões |
| 3 | `20261206122000_crm_commercial_functions.sql` | Funções comerciais + `crm_notifications` + view `crm_appointments` |
| 4 | `20261206123000_crm_commercial_reads.sql` | Consultas/views de leitura do CRM |
| 5 | `20261206124000_crm_commercial_indexes_alerts.sql` | Índices + gatilhos de alerta |
| 6 | `20261206125000_crm_commercial_concepts.sql` | Conceitos (visão comercial, priorização, funil) |
| 7 | `20261206126000_crm_commercial_data_structure.sql` | Estrutura de dados (view de interações do cliente, `crm_enum_label`, funções tolerantes a enum) |
| 8 | `20261206127000_crm_commercial_classifications.sql` | Enums `pos_venda`, `retorno`, `reagendado` |
| 9 | `20261206128000_crm_commercial_rules_security_performance.sql` | Regras, view `crm_classifications`, segurança e performance |
| 10 | `20261206130000_crm_commercial_prospects_stage5.sql` | Prospects (ETAPA 5) |
| 11 | `20261206140000_crm_commercial_stage6_alerts_management.sql` | ETAPA 6: central de alertas, painel gerencial, auditoria |
| 12 | `20261206140001_crm_audit_permission_changes.sql` | Auditoria das alterações de permissões (`member_permissions` → `audit_log`) |
| 13 | `20261206150000_crm_enum_tolerance.sql` | **Correção final**: tolerância a rótulos de enum desatualizados. Aplicar **por último** |
| 14 | `20261206160000_crm_companies_select_grants.sql` | **Correção**: privilégios de leitura (`timezone`, `tax_id`, `legal_name`) em `public.companies` |

## Passo a passo (SQL Editor do Supabase)

### Opção A — 3 arquivos prontos (recomendado)

No terminal do projeto:

```bash
npm run crm:install
```

O script concatena as 14 migrations (fonte da verdade em `supabase/migrations/`)
em **3 arquivos** em `supabase/crm_install/`:

1. `01_enums.sql` — só enums (precisa ser a primeira execução);
2. `02_modulo.sql` — tabelas, RLS, funções e views do CRM;
3. `03_prospeccao_alertas.sql` — prospects, alertas/painel gerencial e a
   correção final (aplicar por último).

Cole cada arquivo inteiro no SQL Editor e clique em **Run** — uma execução por
arquivo, na ordem 01 → 02 → 03. Se uma parte falhar, **pare** e envie a
mensagem de erro completa.

### Opção B — uma migration por vez

1. Abra o projeto `wioommkwagemepenepcl` → **SQL Editor** → **New query**.
2. Abra, no editor de código, o arquivo da etapa 1 em `supabase/migrations/`, **copie o
   conteúdo inteiro** (não reescreva) e cole na query do Supabase.
3. Clique em **Run**. Aguarde a confirmação de sucesso.
4. Repita do passo 2 para a etapa 2, e assim por diante, até a etapa 14.
   - Se alguma etapa falhar, **pare** e envie a mensagem de erro completa — não siga para
     a etapa seguinte.
   - Nada é apagado: todas as migrations usam `IF NOT EXISTS` / `CREATE OR REPLACE` /
     `DROP ... IF EXISTS` e podem ser reexecutadas com segurança.

## Diagnóstico

Execute `supabase/crm_check_state.sql` (somente leitura) antes e depois:

- **Bloco 1** — lista os 29 objetos esperados; `FALTA` indica o que ainda não existe.
- **Bloco 2** — valores atuais dos 5 enums do CRM.
- **Bloco 3** — colunas novas já criadas.
- **Bloco 4** — últimas migrations registradas em `supabase_migrations.schema_migrations`.

## Alternativa: Supabase CLI

`supabase/config.toml` já contém `project_id = "wioommkwagemepenepcl"`.
**Só use a CLI se o bloco 4 do diagnóstico mostrar que TODAS as migrations anteriores
(fora do CRM) já estão registradas** em `schema_migrations` — caso contrário o `db push`
tentará reaplicar o histórico inteiro do projeto.

```bash
npx supabase@latest login
npx supabase@latest link --project-ref wioommkwagemepenepcl
npx supabase@latest db push
```

A CLI executa cada arquivo em sua própria transação, respeitando a ordem.

## Após a instalação

1. Rode `supabase/crm_check_state.sql` — todos os objetos devem aparecer como `OK`.
2. Teste o agendamento no app: **Atendimento → Programar próximo contato → Salvar**.
3. Confirme a correção de enum: a verificação do `20261206150000` deve retornar
   `status_desconhecido = aberto`.

## Correção: quadro "Quem está inserindo imagens" (produtos)

**Arquivo:** `supabase/migrations/20261208120000_image_uploaders_first_image_only.sql`
(uma execução, depois das migrations acima).

O quadro do CRM-Dashboard passou a contar **apenas a primeira imagem de cada
produto**: trocar/reenviar a imagem de um produto que já tinha imagem não é
inserção e não entra na contagem (a atribuição continua sendo de quem inseriu
a primeira imagem). A migração cria um índice parcial em `audit_log` e
reescreve a RPC `public.company_image_uploads` — **nenhuma tabela é criada,
alterada ou removida e nenhum registro é apagado**; a auditoria continua
completa, pois a troca de imagem segue registrada em `audit_log`.

**Testes:** `supabase/image_uploaders_tests.sql` (5 testes, T01–T05) — SQL
Editor → **New query** → cole o arquivo **inteiro** → **Run**. Cada teste roda
em `BEGIN/ROLLBACK` (nada é gravado no banco) e os contadores usam GUCs da
sessão (`imgu.passed` / `imgu.failed` / `imgu.skipped`), com resumo final
(`testes_aprovados`, `testes_reprovados`, `testes_ignorados`,
`testes_previstos = 5`).

**Estado desta etapa:** a migração foi **escrita, mas não aplicada** e o
script de testes **não foi executado** — não há backend Supabase disponível
para esta etapa. Aplicar a migração antes de considerar a correção ativa no
painel.

## Correção: modo de acesso da loja virtual (livre x apenas com autorização)

**Arquivo:** `supabase/migrations/20261208130000_store_access_mode.sql`
(uma execução, depois das migrations acima).

Em **CRM → Personalizar loja**, o dono da distribuidora (ou um usuário
explicitamente autorizado dela) passa a escolher entre duas situações:

- **Acesso livre** (`store_access_mode = 'public'`): qualquer visitante navega
  no catálogo — é o comportamento atual e o padrão da coluna;
- **Acesso apenas com autorização** (`store_access_mode = 'approval'`): o
  catálogo, as marcas, as categorias e as seções só aparecem para a equipe da
  distribuidora, o administrador da plataforma e os lojistas com vínculo
  **aprovado**; os demais precisam solicitar o acesso e aguardar a aprovação
  manual (o fluxo `b2b_request_distributor_access` → pending →
  approve/reject/block/reactivate continua o mesmo).

A decisão é gravada pela RPC `public.b2b_set_store_access_mode` (SECURITY
DEFINER) e **validada no banco**: trigger de guarda no `UPDATE` da coluna,
políticas de leitura de `products`, `storefront_sections`, `brand_logos`,
`product_categories`, `product_category_assignments` e `product_demands`, view
`store_catalog_public` e as funções de categoria da loja
(`store_category_facets`, `store_product_ids_by_category`, nova
`store_catalog_facets`). **Nenhuma permissão é concedida automaticamente**:
quem decide é o OWNER, o administrador da plataforma ou um membro ATIVO com a
chave explícita `customize_storefront` / `manage_access_requests` — **nenhuma
tabela ou função foi duplicada e nenhum registro foi removido**.

**Testes:** `supabase/store_access_mode_tests.sql` (13 testes, T01–T13) — SQL
Editor → **New query** → cole o arquivo **inteiro** → **Run**. Cada teste roda
em `BEGIN/ROLLBACK` (nada é gravado no banco), os papéis são simulados com
`SET ROLE` + `request.jwt.claims` e os contadores usam GUCs da sessão
(`sam.passed` / `sam.failed` / `sam.skipped`), com resumo final
(`testes_aprovados`, `testes_reprovados`, `testes_ignorados`,
`testes_previstos = 13`).

**Estado desta etapa:** a migração foi **escrita, mas não aplicada** e o
script de testes **não foi executado** — não há backend Supabase disponível
para esta etapa. Aplicar a migração antes de considerar o modo de acesso
ativo na loja virtual.

## Correção: tipo da loja virtual (pública x privada)

**Arquivo:** a mesma migration `supabase/migrations/20261208130000_store_access_mode.sql`
(é a segunda seção do script, `companies.store_type`).

Em **CRM → Personalizar loja**, a seção **"Tipo da loja virtual"** permitia ao
dono (ou usuário autorizado) escolher — **esse card foi retirado da tela**;
o tipo passa a ser definido pela RPC `b2b_set_store_type` (ou por SQL):

- **Pública** (`store_type = 'public'`): qualquer visitante navega no
  catálogo sem cadastro — é o padrão da coluna, então nenhuma loja existente
  muda de comportamento;
- **Privada** (`store_type = 'private'`): o **catálogo continua visível**
  (cards, marcas e categorias) para qualquer visitante, mas o **preço é
  mascarado** — no lugar do preço o card mostra o botão **"Ver preço"**; ao
  clicar, o visitante é convidado a **entrar ou criar conta** (dialog de
  login/registro) e, **depois de logado** (lojista cadastrado em
  `customer_profiles`, status diferente de `blocked`), os preços aparecem
  normalmente.

A gravação é feita pela RPC `public.b2b_set_store_type` (SECURITY DEFINER,
mesma regra de autorização do modo de acesso) e é **validada no banco**:
trigger `protect_company_store_type`, helper `b2b_store_type`, helper
`b2b_store_private_access_granted` (libera o **preço** de loja privada),
a view `store_catalog_public` (o preço vem **NULL** para quem ainda não
entrou na conta — é o ponto exato de exposição do catálogo) e a RPC
`b2b_store_prices` (libera o preço do lojista autenticado chamando
`b2b_effective_price` diretamente, **sem** exigir vínculo aprovado). Em
loja privada o preço protegido (negociado) é liberado para qualquer lojista
cadastrado — sem exigir vínculo aprovado; se a loja também estiver em
`store_access_mode = 'approval'`, a exigência de aprovação continua valendo
(é a regra mais restritiva).

**O que a loja virtual mostra:** o tipo da loja **nunca** esconde produtos.
A vitrine (`/store/$slug`) lista o **catálogo geral** com TODOS os produtos
publicados (`store_catalog_public`, `products.hidden = false`), lido com
paginação (`CATALOG_PAGE_SIZE = 1000`, teto de `CATALOG_MAX_PRODUCTS = 5000`
em `src/lib/store-catalog.ts` — o antigo limite de 60 produtos foi removido);
as seções curadas são trilhos **acima** da listagem, nunca a substituem. Em
loja **pública** o card mostra o preço normalmente; em loja **privada** só o
preço é mascarado e o card mostra o botão **"Ver preço"** — ao clicar, o
visitante é convidado a **entrar ou criar conta** e, se já tem sessão mas o
preço não foi liberado, o app abre o diálogo **"Pedir permissão ao dono da
loja"**, que registra o pedido no banco pela RPC `b2b_request_distributor_access`
(pendente → aprovação manual do dono).

**Testes:** T10–T13 da mesma suíte (`supabase/store_access_mode_tests.sql`).

**Estado desta etapa:** a migração foi **escrita, mas não aplicada** e o
script de testes **não foi executado** — não há backend Supabase disponível
para esta etapa.

### Comportamento enquanto a migration não está aplicada

Como a coluna `companies.store_access_mode` **não existe** no banco antes da
migração, o app **não pode** selecioná-la em queries comuns: o PostgREST
recusa a query inteira com `column companies.store_access_mode does not exist`
e a página quebrava.

Por isso o front-end foi tornado tolerante (`readStoreAccessMode` em
`src/lib/store-access-mode.ts`):

- a coluna foi **removida** dos `select` de `companies` em
  `src/components/storefront-customize-page.tsx` e `src/routes/store.$slug.tsx`;
- o modo é lido pela RPC `b2b_store_access_mode` (SECURITY DEFINER) e, se ela
  também não existir, pela coluna; quando nenhum dos dois existe, o app assume
  o modo efetivo **`public`** (acesso livre, o comportamento anterior);
- em **CRM → Personalizar loja**, o card "Acesso da loja virtual" foi
  **retirado** (o modo de acesso livre x apenas com autorização deixa de ter
  botão na tela e passa a ser definido pela RPC `b2b_set_store_access_mode`);
  o card "Tipo da loja virtual" (pública x privada) também foi retirado da tela;
  o aviso de migration (com **Copiar SQL da migration** e **Verificar
  novamente**) também foi retirado — a tela ficou sem qualquer UI de acesso ou
  tipo; a migration é aplicada pelo SQL Editor usando os arquivos gerados por
  `npm run store:install`;
- a loja virtual (`/store/<slug>`) continua abrindo normalmente em acesso
  livre.

Ou seja: **aplicar a migration é o que ativa o controle de acesso**; antes
disso, o app simplesmente funciona em modo livre.

### Como aplicar em um passo (script pronto para o SQL Editor)

O comando `npm run store:install` gera a pasta `supabase/store_access_install/`
com os arquivos já prontos para execução manual:

| Arquivo | Para quê |
| --- | --- |
| `01_store_access_mode.sql` | a migration completa (copia idêntica de `supabase/migrations/20261208130000_store_access_mode.sql`) |
| `02_verificar.sql` | conferência **somente leitura** (coluna, funções, policies e modo atual de cada empresa) |
| `03_testes.sql` | cópia da suíte `supabase/store_access_mode_tests.sql` (T01–T13, cada teste em `BEGIN/ROLLBACK`) |

Passo a passo:

1. `npm run store:install`;
2. Supabase → **SQL Editor** → **New query** → cole **inteiro** o conteúdo de
   `supabase/store_access_install/01_store_access_mode.sql` → **Run**;
3. rode `02_verificar.sql` (leitura) para conferir que a coluna, as funções e
   as policies existem;
4. recarregue a página; a migration já vale para todas as telas — o modo de
   acesso (`b2b_set_store_access_mode`) e o tipo de loja
   (`b2b_set_store_type`) passam a valer sem qualquer botão na tela;
5. opcionalmente rode `03_testes.sql` para validar as regras de acesso no
   banco.

### Alternativa: copiar o SQL de dentro do CRM

A server function `getStoreAccessModeSetupSql`
(`src/lib/store-access-mode.functions.ts`) devolve o **texto** da
migration (`src/lib/generated/store-access-mode-migration.ts`, gerado por
`npm run store:install` a partir do arquivo de migration) para a área de
transferência. O botão que usava essa function ("Copiar SQL da migration")
foi retirado do CRM → Personalizar loja junto com o aviso de migration; o
passo a passo manual continua: **Supabase → SQL Editor → New query** →
colar o SQL de `01_store_access_mode.sql` → **Run**.

A server function exige sessão autenticada e **apenas** para quem pode decidir
o modo (dono/gerente da distribuidora ou membro ATIVO com
`customize_storefront` / `manage_access_requests`) — nenhuma permissão é
concedida automaticamente. Ela **não executa DDL**: o app não tem (e não deve
ter) poder de criar coluna, função ou policy; a execução continua sendo
manual no SQL Editor do Supabase.

Observações:

- o `default` da coluna é `'public'`, então **nenhuma loja existente muda de
  comportamento** ao aplicar o script;
- o passo 4 também funciona quando a migration já estava aplicada — basta
  recarregar a página (com o cache do PostgREST, recarregar resolve);
- o botão de alternância grava sempre pela RPC `b2b_set_store_access_mode`
  (SECURITY DEFINER): **a decisão é validada no banco**, nunca só no front-end.
- o erro exato devolvido pelo banco (RPC ausente, coluna ausente,
  permissão negada) pode ser conferido rodando `02_verificar.sql`, para
  distinguir "migration não aplicada" de "migration aplicada, mas o cache do
  PostgREST ainda não atualizou".
