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