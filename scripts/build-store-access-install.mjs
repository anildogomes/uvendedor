/**
 * Gera o script de instalação do CONTROLE DE ACESSO DA LOJA VIRTUAL
 * (livre x apenas com autorização) para o SQL Editor do Supabase.
 *
 * A fonte da verdade é a migration `supabase/migrations/20261208130000_store_access_mode.sql`;
 * este script apenas a copia (sem alterar) para um arquivo pronto para colar,
 * no mesmo padrão de `npm run crm:install`.
 *
 * Saídas (pasta `supabase/store_access_install/`):
 *   1. 01_store_access_mode.sql — a migration completa (cole e clique em "Run")
 *   2. 02_verificar.sql       — conferência SOMENTE LEITURA do estado do banco
 *   3. 03_testes.sql          — cópia da suíte de testes SQL (opcional)
 *
 * Além disso, gera `src/lib/generated/store-access-mode-migration.ts` com o
 * mesmo SQL embutido, para que o botão "Copiar SQL da migration" do CRM
 * funcione mesmo em deploys sem a pasta `supabase/` no bundle.
 *
 * Uso: npm run store:install
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = join(root, "supabase", "migrations");
const outDir = join(root, "supabase", "store_access_install");

const MIGRATION = "20261208130000_store_access_mode.sql";

const verificacao = `-- =========================================================
-- Verificação do controle de acesso da loja virtual
-- Gerado por scripts/build-store-access-install.mjs — não edite à mão.
-- SOMENTE LEITURA: não altera nada. Pode rodar quantas vezes for.
-- =========================================================

-- 1. As colunas do recurso (modo de acesso e tipo da loja) existem?
SELECT
  EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'companies'
       AND column_name = 'store_access_mode'
  ) AS coluna_store_access_mode_existe,
  EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'companies'
       AND column_name = 'store_type'
  ) AS coluna_store_type_existe;

-- 2. As funções do recurso existem?
SELECT p.proname AS funcao, p.prosecdef AS security_definer
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public'
   AND p.proname IN (
     'b2b_store_access_mode',
     'b2b_store_access_granted',
     'b2b_store_catalog_visible',
     'b2b_can_manage_store_access',
     'b2b_set_store_access_mode',
     'b2b_store_type',
     'b2b_store_private_access_granted',
     'b2b_set_store_type'
   )
 ORDER BY p.proname;

-- 3. As policies do catálogo restrito existem?
SELECT tablename, policyname
  FROM pg_policies
 WHERE schemaname = 'public'
   AND policyname IN (
     'b2b_visitantes_leem_catalogo_publico',
     'b2b_usuarios_leem_catalogo_publico_com_preco_publicado',
     'b2b_membros_leem_produtos_da_propria_empresa',
     'Read storefront sections of enabled stores',
     'Read brand logos of active companies',
     'Store visitors read active categories',
     'Store visitors read category assignments',
     'b2b_visitantes_registram_demanda_publica',
     'Store visitors register demands'
   )
 ORDER BY tablename, policyname;

-- 4. A view do catálogo público e o trigger de guarda existem?
SELECT to_regclass('public.store_catalog_public') AS view_store_catalog_public;

SELECT tgname AS trigger, tgrelid::regclass AS tabela
  FROM pg_trigger
 WHERE NOT tgisinternal
   AND tgname IN ('protect_company_store_access_mode', 'protect_company_store_type');

-- 5. Modo de acesso e tipo atuais de cada distribuidora
SELECT id, name, store_access_mode, store_type
  FROM public.companies
 ORDER BY name;

-- 6. Todas as empresas devem estar em 'public' ou 'approval' (modo) e
--    'public' ou 'private' (tipo)
SELECT store_access_mode, store_type, count(*) AS empresas
  FROM public.companies
 GROUP BY store_access_mode, store_type
 ORDER BY store_access_mode, store_type;
`;

mkdirSync(outDir, { recursive: true });

const migrationSql = readFileSync(join(migrationsDir, MIGRATION), "utf8");

const header = [
  `-- =========================================================`,
  `-- Controle de acesso da loja virtual (livre x apenas com autorização)`,
  `-- Gerado por scripts/build-store-access-install.mjs — não edite à mão.`,
  `-- Fonte: supabase/migrations/${MIGRATION}`,
  `--`,
  `-- COMO APLICAR (uma única execução):`,
  `--   1. Abra o Supabase → SQL Editor → New query`,
  `--   2. Cole este arquivo INTEIRO`,
  `--   3. Clique em "Run"`,
  `--   4. Rode 02_verificar.sql para conferir (somente leitura)`,
  `--   5. Recarregue o CRM → Personalizar loja: o aviso some e a escolha`,
  `--      entre "acesso livre" e "acesso apenas com autorização" (e o tipo`,
  `--      da loja: "Pública" ou "Privada") é liberada.`,
  `--`,
  `-- Observação: o default da coluna é 'public', então nenhuma loja`,
  `-- existente muda de comportamento ao aplicar este script.`,
  `-- =========================================================`,
  "",
].join("\n");

writeFileSync(join(outDir, "01_store_access_mode.sql"), `${header}${migrationSql.trim()}\n`, "utf8");
console.log(`gerado: supabase/store_access_install/01_store_access_mode.sql`);

writeFileSync(join(outDir, "02_verificar.sql"), verificacao, "utf8");
console.log(`gerado: supabase/store_access_install/02_verificar.sql`);

// Módulo TypeScript com o SQL embutido: permite ao servidor do app entregar o
// script pronto para copiar (botão "Copiar SQL da migration" no CRM) mesmo
// em deploys onde a pasta supabase/ não acompanha o bundle.
const generatedDir = join(root, "src", "lib", "generated");
mkdirSync(generatedDir, { recursive: true });
const generatedModule = `// Gerado por scripts/build-store-access-install.mjs — NÃO EDITE À MÃO.
// Fonte da verdade: supabase/migrations/${MIGRATION}
// Regerar com: npm run store:install

/**
 * SQL completo da migration do modo de acesso da loja virtual, pronto para
 * colar no SQL Editor do Supabase. É o MESMO conteúdo do arquivo de
 * migration — nenhuma lógica é duplicada aqui.
 */
export const STORE_ACCESS_MODE_MIGRATION_SQL = ${JSON.stringify(migrationSql.trim())};
`;
writeFileSync(join(generatedDir, "store-access-mode-migration.ts"), generatedModule, "utf8");
console.log(`gerado: src/lib/generated/store-access-mode-migration.ts`);

// Copia a suíte de testes (somente leitura do app, aplica e desfaz em transação)
try {
  copyFileSync(
    join(root, "supabase", "store_access_mode_tests.sql"),
    join(outDir, "03_testes.sql"),
  );
  console.log(`gerado: supabase/store_access_install/03_testes.sql`);
} catch {
  console.log("aviso: supabase/store_access_mode_tests.sql não encontrado (etapa opcional)");
}

console.log(
  "\nExecute no Supabase: 01_store_access_mode.sql → 02_verificar.sql (→ 03_testes.sql, opcional).",
);
