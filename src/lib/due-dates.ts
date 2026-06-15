// Vencimentos de parcelas: calcula a partir da data de emissão + intervalo×n.
// Usado pela UI (expandido desktop e sheet mobile) e pela geração de PDFs,
// garantindo que todas as superfícies mostrem exatamente as mesmas datas.

export interface DueDateInput {
  created_at: string;
  installments: number | null;
  interval_days: number | null;
}

export function computeDueDates(r: DueDateInput): Date[] {
  const n = Math.max(1, Number(r.installments ?? 1));
  const interval = Math.max(0, Number(r.interval_days ?? 0));
  const base = new Date(r.created_at);
  if (Number.isNaN(base.getTime())) return [];
  const out: Date[] = [];
  for (let i = 1; i <= n; i++) {
    const d = new Date(base);
    d.setDate(d.getDate() + interval * i);
    out.push(d);
  }
  return out;
}

export function formatDueDate(d: Date): string {
  return d.toLocaleDateString("pt-BR");
}
