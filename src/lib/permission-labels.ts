/**
 * Rótulos e chaves das permissões por membro (`member_permissions`).
 *
 * Fonte única de verdade compartilhada entre a tela de Usuários
 * (`app.$slug.team.tsx`) e a auditoria de alterações de permissões
 * (`app.$slug.auditoria.tsx`).
 */

export const PERMISSION_LABEL: Record<string, string> = {
  create_orders: "Criar pedidos",
  create_quotes: "Criar orçamentos",
  manage_products: "Gerenciar produtos",
  manage_customers: "Gerenciar clientes",
  view_financial: "Ver financeiro",
  manage_team: "Gerenciar equipe",
  view_reports: "Ver relatórios",
  manage_settings: "Gerenciar configurações",
  manage_demands: "Gerenciar demandas",
  manage_prices: "Gerenciar preços",
  create_products: "Novo produto (cadastro manual e importar XLSX)",
  manage_crm: "Gerenciar o CRM comercial (agenda de atendimentos)",
  manage_access_requests: "Gerenciar solicitações de acesso de lojistas",
};

export const PERMISSION_KEYS: string[] = [
  "create_orders",
  "create_quotes",
  "manage_products",
  "manage_customers",
  "view_financial",
  "manage_team",
  "view_reports",
  "manage_settings",
  "manage_demands",
  "manage_prices",
  "create_products",
  "manage_crm",
  "manage_access_requests",
];

export function permissionLabel(key: string | null | undefined): string {
  if (!key) return "—";
  return PERMISSION_LABEL[key] ?? key;
}
