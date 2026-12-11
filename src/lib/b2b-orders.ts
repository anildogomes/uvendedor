/**
 * ETAPA 6 — PEDIDOS B2B E HISTÓRICO DE COMPRAS
 *
 * Regras de apresentação do pedido B2B compartilhadas entre:
 *   - o portal do lojista ("Meus Pedidos");
 *   - o CRM da distribuidora (hub de Vendas).
 *
 * O pedido B2B é um `quotes` com `origin = 'B2B'`. O histórico de status é
 * gravado pelo BANCO (trigger) e o snapshot dos itens é imutável: aqui só
 * exibimos, nunca recalculamos.
 */

export const B2B_STATUS_META: Record<string, { label: string; cls: string }> = {
  SENT: {
    label: "Enviado",
    cls: "bg-status-sent/10 text-status-sent border border-status-sent/25",
  },
  RECEIVED: {
    label: "Recebido",
    cls: "bg-status-sent/10 text-status-sent border border-status-sent/25",
  },
  IN_ANALYSIS: {
    label: "Em análise",
    cls: "bg-status-approved/10 text-status-approved border border-status-approved/25",
  },
  APPROVED: {
    label: "Aprovado",
    cls: "bg-status-approved/10 text-status-approved border border-status-approved/25",
  },
  SEPARATION: {
    label: "Separação",
    cls: "bg-status-converted/10 text-status-converted border border-status-converted/25",
  },
  INVOICED: {
    label: "Faturado",
    cls: "bg-status-converted/10 text-status-converted border border-status-converted/25",
  },
  OUT_FOR_DELIVERY: {
    label: "Enviado para entrega",
    cls: "bg-status-sent/10 text-status-sent border border-status-sent/25",
  },
  COMPLETED: {
    label: "Concluído",
    cls: "bg-status-converted/10 text-status-converted border border-status-converted/25",
  },
  CANCELED: {
    label: "Cancelado",
    cls: "bg-status-neutral/10 text-status-neutral border border-status-neutral/25",
  },
};

/** Estados do fluxo B2B (na ordem comercial). */
export const B2B_STATUS_FLOW = [
  "SENT",
  "RECEIVED",
  "IN_ANALYSIS",
  "APPROVED",
  "SEPARATION",
  "INVOICED",
  "OUT_FOR_DELIVERY",
  "COMPLETED",
] as const;

/** Próximo estado permitido a partir do estado atual (espelha o backend). */
export const B2B_NEXT_STATUS: Record<string, string | null> = {
  SENT: "RECEIVED",
  RECEIVED: "IN_ANALYSIS",
  IN_ANALYSIS: "APPROVED",
  APPROVED: "SEPARATION",
  SEPARATION: "INVOICED",
  INVOICED: "OUT_FOR_DELIVERY",
  OUT_FOR_DELIVERY: "COMPLETED",
  COMPLETED: null,
  CANCELED: null,
};

/** Pedido encerrado: não aceita mais avanço de fluxo. */
export const B2B_CLOSED_STATUSES = new Set(["COMPLETED", "CANCELED"]);

export function b2bStatusLabel(status: string | null | undefined): string {
  if (!status) return "—";
  return B2B_STATUS_META[status]?.label ?? status;
}

export function b2bStatusClass(status: string | null | undefined): string {
  if (!status) return "bg-muted text-muted-foreground";
  return B2B_STATUS_META[status]?.cls ?? "bg-muted text-muted-foreground";
}

/** Próxima ação de status disponível para a distribuidora. */
export function b2bNextStatus(status: string | null | undefined): string | null {
  if (!status) return null;
  if (B2B_CLOSED_STATUSES.has(status)) return null;
  return B2B_NEXT_STATUS[status] ?? null;
}

export function formatBRL(value: number | string | null | undefined): string {
  const n = typeof value === "string" ? Number(value) : (value ?? 0);
  return (Number.isFinite(n) ? n : 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

export function formatBRLNumber(value: number | string | null | undefined): string {
  const n = typeof value === "string" ? Number(value) : (value ?? 0);
  return (Number.isFinite(n) ? n : 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("pt-BR");
}

export interface B2bOrderItem {
  product_id: string | null;
  name: string;
  sku: string | null;
  quantity: number;
  price: number;
  base_price: number | null;
  discount: number | null;
  subtotal: number | null;
}

export interface B2bStatusHistoryEntry {
  from: string | null;
  to: string;
  by: string | null;
  by_id: string | null;
  note: string | null;
  at: string;
}

export interface B2bOrderDetail {
  id: string;
  number: number;
  company_id: string;
  distributor_name: string;
  distributor_slug: string;
  status: string;
  total: number;
  discount: number;
  created_at: string;
  confirmed_at: string | null;
  expected_delivery: string | null;
  installments: number;
  interval_days: number;
  notes: string | null;
  commercial_terms: Record<string, unknown> | null;
  items: B2bOrderItem[];
  history: B2bStatusHistoryEntry[];
}
