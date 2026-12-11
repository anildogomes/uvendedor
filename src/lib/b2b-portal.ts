/**
 * ETAPA 7 — PORTAL DO LOJISTA
 *
 * Tipos, rótulos e formatação compartilhados pelas telas do portal
 * (home, minhas distribuidoras, meus carrinhos, meus pedidos e meu cadastro).
 *
 * Todos os dados vêm do BACKEND (`b2b_my_relationships`, `b2b_my_carts`,
 * `b2b_my_summary`, `b2b_my_profile`), sempre filtrados pelo perfil global
 * do lojista autenticado. O preço protegido nunca vem do navegador: os
 * totais são calculados no servidor.
 */

import { formatBRL } from "@/lib/b2b-orders";

/** Situação do relacionamento comercial do lojista com a distribuidora. */
export type B2bRelationshipStatus = "approved" | "pending" | "rejected" | "blocked";

export interface B2bRelationship {
  company_id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  primary_color: string | null;
  store_enabled: boolean;
  status: B2bRelationshipStatus;
  requested_at: string | null;
  decided_at: string | null;
  decision_reason: string | null;
  can_request: boolean;
  order_count: number;
  cart_item_count: number;
  cart_total: number;
}

export interface B2bCartSummary {
  company_id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  primary_color: string | null;
  cart_id: string;
  item_count: number;
  quantity_total: number;
  total: number;
  updated_at: string | null;
}

export interface B2bPortalSummary {
  distributors: {
    approved: number;
    pending: number;
    rejected: number;
    blocked: number;
    total: number;
  };
  carts: {
    count: number;
    items: number;
    total: number;
  };
  orders: {
    total: number;
    in_progress: number;
    completed: number;
    canceled: number;
    total_value: number;
    completed_value: number;
    last_order_at: string | null;
  };
}

export interface B2bPortalProfile {
  id: string;
  email: string;
  name: string;
  company_name: string | null;
  phone: string | null;
  document: string | null;
  customer_type: string | null;
  status: string;
  created_at: string | null;
  updated_at: string | null;
}

/** Rótulos e cores do status de relacionamento (verde = aprovado). */
export const RELATIONSHIP_STATUS_META: Record<
  B2bRelationshipStatus,
  { label: string; cls: string; hint: string }
> = {
  approved: {
    label: "Aprovada",
    cls: "bg-primary/10 text-primary border-primary/25",
    hint: "Preços liberados para compra.",
  },
  pending: {
    label: "Pendente",
    cls: "bg-amber-500/10 text-amber-700 border-amber-500/25",
    hint: "Aguardando a aprovação da distribuidora.",
  },
  rejected: {
    label: "Rejeitada",
    cls: "bg-destructive/10 text-destructive border-destructive/25",
    hint: "A solicitação foi recusada.",
  },
  blocked: {
    label: "Bloqueada",
    cls: "bg-muted text-muted-foreground border-border",
    hint: "O acesso a esta distribuidora está bloqueado.",
  },
};

export function relationshipStatusLabel(status: string | null | undefined): string {
  if (!status) return "—";
  return RELATIONSHIP_STATUS_META[status as B2bRelationshipStatus]?.label ?? status;
}

export function relationshipStatusClass(status: string | null | undefined): string {
  if (!status) return "bg-muted text-muted-foreground border-border";
  return (
    RELATIONSHIP_STATUS_META[status as B2bRelationshipStatus]?.cls ??
    "bg-muted text-muted-foreground border-border"
  );
}

/** Agrupa as distribuidoras por situação (ordem de exibição do portal). */
export function groupByStatus(
  relationships: B2bRelationship[],
): Record<B2bRelationshipStatus, B2bRelationship[]> {
  const groups: Record<B2bRelationshipStatus, B2bRelationship[]> = {
    approved: [],
    pending: [],
    rejected: [],
    blocked: [],
  };
  for (const item of relationships) {
    const key = (item.status in groups ? item.status : "pending") as B2bRelationshipStatus;
    groups[key].push(item);
  }
  return groups;
}

/** Saudação conforme o horário (usada na home do lojista). */
export function greetingForHour(hour: number): string {
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

/** Formata quantidade de itens ("1 item", "3 itens"). */
export function formatItemsLabel(quantity: number): string {
  return `${quantity} ${quantity === 1 ? "item" : "itens"}`;
}

/** Atalho para o valor monetário do portal (moeda brasileira). */
export { formatBRL };
