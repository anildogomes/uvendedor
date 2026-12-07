# Instalação do CRM Comercial no Supabase

O módulo do CRM (ETAPAS 1–6) está dividido em **12 migrations** em `supabase/migrations/`.
Elas **precisam ser aplicadas em ordem** e **uma execução por arquivo**.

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
| 12 | `20261206150000_crm_enum_tolerance.sql` | **Correção final**: tolerância a rótulos de enum desatualizados. Aplicar **por último** |

## Passo a passo (SQL Editor do Supabase)

### Opção A — 3 arquivos prontos (recomendado)

No terminal do projeto:

```bash
npm run crm:install
```

O script concatena as 12 migrations (fonte da verdade em `supabase/migrations/`)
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
4. Repita do passo 2 para a etapa 2, e assim por diante, até a etapa 12.
   - Se alguma etapa falhar, **pare** e envie a mensagem de erro completa — não siga para
     a etapa seguinte.
   - Nada é apagado: todas as migrations usam `IF NOT EXISTS` / `CREATE OR REPLACE` /
     `DROP ... IF EXISTS` e podem ser reexecutadas com segurança.

## Diagnóstico

Execute `supabase/crm_check_state.sql` (somente leitura) antes e depois:

- **Bloco 1** — lista os 23 objetos esperados; `FALTA` indica o que ainda não existe.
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
