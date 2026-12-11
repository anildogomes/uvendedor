/**
 * Commit e push automáticos.
 *
 * Reúne as alterações do projeto, cria um commit (mensagem no padrão
 * Conventional Commits) e envia para o remoto, tudo em uma execução.
 *
 * Uso:
 *   npm run commit:auto                      # mensagem automática + push
 *   npm run commit:auto -- "msg"             # mensagem explícita
 *   npm run commit:auto -- --no-push         # só commit
 *   npm run commit:auto -- --dry-run         # mostra o que faria, não executa
 *   npm run commit:auto -- --amend           # corrige o último commit
 *   npm run commit:auto -- --allow-empty     # commita mesmo sem alterações
 *   npm run commit:auto -- --all             # inclui arquivos ignorados
 *
 * Opções extras (todas opcionais):
 *   --remote <nome>   remoto usado no push (padrão: "origin")
 *   --branch <nome>   branch usada no push (padrão: a branch atual)
 *
 * Regras:
 *   - Nada é enviado sem que exista um commit novo; sem alterações o script
 *     apenas informa e sai com código 0.
 *   - Se o git falhar (por exemplo, sem remoto configurado), a mensagem de
 *     erro original do git é repassada, sem mascaramento.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Executa um comando do git e devolve a saída (trimmed). */
function git(args, { allowFailure = false } = {}) {
  try {
    return execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    })
      .replace(/\r/g, "")
      .replace(/\s+$/, "");
  } catch (error) {
    if (allowFailure) return "";
    const stderr = error?.stderr ? String(error.stderr).trim() : "";
    const stdout = error?.stdout ? String(error.stdout).trim() : "";
    const detail = stderr || stdout || error?.message || "falha desconhecida";
    console.error(`\n✖ git ${args.join(" ")} falhou:\n${detail}`);
    process.exit(error?.status || 1);
  }
}

/** Lê os argumentos vindos do npm (após o "--"). */
const argv = process.argv.slice(2);
const flags = new Set();
const options = { message: "", remote: "origin", branch: "" };

for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  if (arg === "--message") options.message = argv[++i] ?? "";
  else if (arg === "--remote") options.remote = argv[++i] ?? "origin";
  else if (arg === "--branch") options.branch = argv[++i] ?? "";
  else if (arg.startsWith("--")) flags.add(arg.slice(2));
  else if (!options.message) options.message = arg;
}

const dryRun = flags.has("dry-run");
const noPush = flags.has("no-push");
const amend = flags.has("amend");
const allowEmpty = flags.has("allow-empty");
const includeAll = flags.has("all");

// 1) O projeto precisa ser um repositório git.
const insideRepo = git(["rev-parse", "--is-inside-work-tree"], { allowFailure: true });
if (insideRepo !== "true") {
  console.error("✖ este projeto não está dentro de um repositório git.");
  process.exit(1);
}

// 2) Identidade: sem user.name/user.email o commit é recusado pelo git.
const name = git(["config", "user.name"], { allowFailure: true });
const email = git(["config", "user.email"], { allowFailure: true });
if (!name || !email) {
  console.error(
    "✖ git sem identidade configurada. Defina antes:\n" +
      "  git config user.name \"Seu Nome\"\n" +
      "  git config user.email \"seu@email.com\"",
  );
  process.exit(1);
}

// 3) Situação atual.
const branch = options.branch || git(["rev-parse", "--abbrev-ref", "HEAD"], { allowFailure: true });
const status = git(["status", "--porcelain"], { allowFailure: true });
const changedFiles = status ? status.split("\n").filter(Boolean) : [];

if (!changedFiles.length && !amend && !allowEmpty) {
  console.log("✔ nada a commitar: a árvore de trabalho já está limpa.");
  process.exit(0);
}

// 4) Mensagem: a informada ou uma gerada a partir do diff.
function buildMessage() {
  if (options.message) return options.message;

  const diffStat = git(["diff", "--stat", "HEAD"], { allowFailure: true });

  const scope = guessScope();
  const touched = [...new Set(changedFiles.map(fileOf))].filter(Boolean);

  const kind = guessKind(touched);
  const summary = guessSummary(touched, changedFiles);

  const body = [];
  if (touched.length) {
    body.push(touched.slice(0, 20).join("\n"));
    if (touched.length > 20) body.push(`... e mais ${touched.length - 20} arquivo(s)`);
  }
  if (diffStat) body.push(diffStat);

  return `${kind}${scope ? `(${scope})` : ""}: ${summary}` + (body.length ? `\n\n${body.join("\n")}` : "");
}

/** Extrai o caminho do arquivo de uma linha do `git status --porcelain`. */
function fileOf(line) {
  const raw = line.replace(/\r/g, "").replace(/\s+$/, "");
  // Formato porcelain: XY<espaço>arquivo (XY ocupa exatamente 2 posições).
  const match = raw.match(/^.{2}\s(.*)$/);
  const path = (match ? match[1] : raw).trim();
  // renomeações vêm como "orig -> novo"
  return path.includes(" -> ") ? path.split(" -> ").pop().trim() : path;
}

function guessScope() {
  const all = changedFiles.map(fileOf).join(" ");
  if (/src\/routes\//.test(all)) return "rotas";
  if (/src\/components\//.test(all)) return "componentes";
  if (/src\/lib\//.test(all)) return "lib";
  if (/supabase\/migrations\//.test(all)) return "supabase";
  if (/scripts\//.test(all)) return "scripts";
  if (/package\.json|package-lock\.json|bun\.lock/.test(all)) return "deps";
  return "";
}

function guessKind(touched) {
  const all = touched.join(" ");
  if (/\.test\.[tj]sx?$|\/__tests__\//.test(all)) return "test";
  if (/^docs?\//i.test(all)) return "docs";
  if (/\.(css|scss|less)$/.test(all) || /styles\.css$/.test(all)) return "style";
  if (/^(feat|fix|chore|refactor|perf|test|docs|style|build|ci)(\(.*\))?:/.test(options.message)) return "";
  return "chore";
}

function guessSummary(touched, statusLines) {
  if (!touched.length) return "atualizacoes";
  const codes = statusLines.map((l) => l.replace(/\r/g, "").slice(0, 2));
  const added = codes.filter((c) => /A|\?\?/.test(c)).length;
  const removed = codes.filter((c) => /D/.test(c)).length;
  const modified = codes.filter((c) => /M|R|C/.test(c)).length;

  const kinds = [];
  if (added) kinds.push(`${added} novo(s)`);
  if (removed) kinds.push(`${removed} removido(s)`);
  if (modified) kinds.push(`${modified} alterado(s)`);
  if (!kinds.length) kinds.push(`${touched.length} arquivo(s)`);

  return `atualiza ${kinds.join(", ")}`;
}

const message = buildMessage();

console.log("→ branch:", branch || "(detached HEAD)");
console.log("→ arquivos alterados:", changedFiles.length);
console.log("→ mensagem:\n" + message.split("\n").map((l) => "   " + l).join("\n"));

if (dryRun) {
  console.log("\n(dry-run: nada foi commitado nem enviado)");
  process.exit(0);
}

// 5) Stage.
const addArgs = includeAll ? ["add", "-A", "-f"] : ["add", "-A"];
git(addArgs);

// 6) Commit.
const commitArgs = amend
  ? ["commit", "--amend", "--no-edit"]
  : ["commit", "-m", message, ...(allowEmpty ? ["--allow-empty"] : [])];
git(commitArgs);

// 7) Push.
if (noPush) {
  console.log("\n✔ commit criado (push ignorado por --no-push).");
  process.exit(0);
}

const hasRemote = git(["remote"], { allowFailure: true })
  .split("\n")
  .filter(Boolean)
  .includes(options.remote);
if (!hasRemote) {
  console.log(
    `\n✔ commit criado, mas o push foi ignorado: não existe o remoto "${options.remote}".\n` +
      `  Configure com: git remote add ${options.remote} <url>`,
  );
  process.exit(0);
}

const upstream = git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], { allowFailure: true });
const pushArgs = upstream
  ? ["push", options.remote, branch || "HEAD"]
  : ["push", "--set-upstream", options.remote, branch || "HEAD"];

const result = spawnSync("git", pushArgs, { cwd: root, stdio: "inherit" });
if (result.status !== 0) {
  // O remoto pode ter commits novos: tenta integrating via rebase e reenvia.
  if (flags.has("no-rebase")) {
    console.error("\n✖ push falhou (o commit local foi mantido).");
    process.exit(result.status || 1);
  }

  console.log("\n→ push recusado: integrando as alterações do remoto (rebase)…");
  const pull = spawnSync("git", ["pull", "--rebase", options.remote, branch || "HEAD"], {
    cwd: root,
    stdio: "inherit",
  });

  if (pull.status !== 0) {
    console.error(
      "\n✖ o rebase falhou. Resolva o conflito manualmente (git status) ou use --no-rebase.",
    );
    process.exit(pull.status || 1);
  }

  const retry = spawnSync("git", pushArgs, { cwd: root, stdio: "inherit" });
  if (retry.status !== 0) {
    console.error("\n✖ push falhou novamente (o commit local foi mantido).");
    process.exit(retry.status || 1);
  }
}

console.log(`\n✔ commit e push concluídos (${options.remote}/${branch}).`);
