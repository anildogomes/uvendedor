/**
 * Gera os scripts de instalação do CRM Comercial para o SQL Editor do
 * Supabase (onde cada "Run" é uma transação única).
 *
 * As 14 migrations de `supabase/migrations/` são a fonte da verdade; este
 * script apenas as concatena em 3 partes executáveis, na ordem correta.
 *
 *   1. 01_enums.sql           — só `ALTER TYPE … ADD VALUE` (precisa ser a
 *                                primeira execução: os valores novos só podem
 *                                ser usados nas transações seguintes).
 *   2. 02_modulo.sql          — tabelas, RLS, funções e views do CRM.
 *   3. 03_prospeccao_alertas.sql — prospects (ETAPA 5), alertas/painel
 *                                gerencial (ETAPA 6) e a correção de
 *                                tolerância a enum (aplicar por último).
 *
 * Uso: npm run crm:install
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = join(root, "supabase", "migrations");
const outDir = join(root, "supabase", "crm_install");

const parts = [
  {
    file: "01_enums.sql",
    title: "Parte 1 — enums (executar primeiro)",
    migrations: [
      "20261206120000_crm_commercial_enums.sql",
      "20261206127000_crm_commercial_classifications.sql",
    ],
  },
  {
    file: "02_modulo.sql",
    title: "Parte 2 — módulo do CRM (tabelas, RLS, funções e views)",
    migrations: [
      "20261206121000_crm_commercial_module.sql",
      "20261206122000_crm_commercial_functions.sql",
      "20261206123000_crm_commercial_reads.sql",
      "20261206124000_crm_commercial_indexes_alerts.sql",
      "20261206125000_crm_commercial_concepts.sql",
      "20261206126000_crm_commercial_data_structure.sql",
    ],
  },
  {
    file: "03_prospeccao_alertas.sql",
    title: "Parte 3 — prospecção, alertas, painel gerencial e correção final",
    migrations: [
      "20261206128000_crm_commercial_rules_security_performance.sql",
      "20261206130000_crm_commercial_prospects_stage5.sql",
      "20261206140000_crm_commercial_stage6_alerts_management.sql",
      "20261206140001_crm_audit_permission_changes.sql",
      "20261206150000_crm_enum_tolerance.sql",
      "20261206160000_crm_companies_select_grants.sql",
    ],
  },
];

mkdirSync(outDir, { recursive: true });

for (const part of parts) {
  const header = [
    `-- =========================================================`,
    `-- ${part.title}`,
    `-- Gerado por scripts/build-crm-install.mjs — não edite à mão.`,
    `-- Fonte: supabase/migrations/`,
    `--`,
    `-- Cole este arquivo inteiro no SQL Editor do Supabase e clique em "Run"`,
    `-- (uma execução por parte, na ordem 01 → 02 → 03).`,
    `-- =========================================================`,
    "",
  ].join("\n");

  const body = part.migrations
    .map((name) => {
      const sql = readFileSync(join(migrationsDir, name), "utf8");
      return `-- ---------- ${name} ----------\n${sql.trim()}\n`;
    })
    .join("\n");

  writeFileSync(join(outDir, part.file), `${header}${body}`, "utf8");
  console.log(`gerado: supabase/crm_install/${part.file}`);
}

console.log("\nExecute no Supabase: 01_enums.sql → 02_modulo.sql → 03_prospeccao_alertas.sql");
console.log("Ao final, rode supabase/crm_check_state.sql (somente leitura) para conferir.");
