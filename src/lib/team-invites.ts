export type RoleChoice = "SELLER" | "MANAGER" | "OWNER";

export interface TeamRole {
  role: "OWNER" | "SELLER";
  is_manager: boolean;
  job_title: string | null;
}

export interface InviteRow extends TeamRole {
  id: string;
  email: string;
  token: string;
  status: string;
  created_at: string;
  expires_at: string;
}

export function roleLabel(member: TeamRole): string {
  if (member.job_title?.trim()) return member.job_title.trim();
  if (member.role === "OWNER") return member.is_manager ? "Gerente" : "Proprietário";
  return "Vendedor";
}

export function choiceToDb(choice: RoleChoice): Pick<TeamRole, "role" | "is_manager"> {
  return choice === "SELLER"
    ? { role: "SELLER", is_manager: false }
    : { role: "OWNER", is_manager: choice === "MANAGER" };
}
/** Atividades da Lista de Permissão (CRM). Usadas no convite e na edição do membro. */
export const TEAM_PERMISSIONS: ReadonlyArray<{ key: string; label: string }> = [
  { key: "create_orders", label: "Criar pedidos" },
  { key: "create_quotes", label: "Criar orçamentos" },
  { key: "manage_products", label: "Gerenciar produtos" },
  { key: "manage_customers", label: "Gerenciar clientes" },
  { key: "view_financial", label: "Ver financeiro" },
  { key: "manage_team", label: "Gerenciar equipe" },
  { key: "view_reports", label: "Ver relatórios" },
  { key: "manage_settings", label: "Gerenciar configurações" },
  { key: "manage_demands", label: "Gerenciar demandas" },
  { key: "manage_prices", label: "Gerenciar preços" },
  { key: "create_products", label: "Novo produto (cadastro manual e importar XLSX)" },
];

/** Função escolhida no convite: uma das fixas ou uma personalizada (atua como vendedor com nome próprio). */
export type FunctionChoice = { kind: "base"; choice: RoleChoice } | { kind: "custom"; name: string };

export function functionToDb(fn: FunctionChoice): Pick<TeamRole, "role" | "is_manager" | "job_title"> {
  if (fn.kind === "base") return { ...choiceToDb(fn.choice), job_title: null };
  return { role: "SELLER", is_manager: false, job_title: fn.name.trim().slice(0, 60) };
}

/** Só funções de vendedor usam a lista; gerente e proprietário já têm acesso total. */
export function functionUsesPermissions(fn: FunctionChoice): boolean {
  return fn.kind === "custom" || fn.choice === "SELLER";
}
