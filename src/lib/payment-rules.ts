// Validação compartilhada das regras de pagamento (usada em criar e editar).
export interface PaymentRulesRow {
  min_installment_value: number | string | null;
  max_term_days: number | string | null;
  single_payment_max_days: number | string | null;
  max_interval_days?: number | string | null;
}

export interface PaymentInput {
  total: number;
  installments: number;
  interval_days: number;
}

export function validatePayment(rules: PaymentRulesRow | null, input: PaymentInput): string | null {
  if (!rules) return null;
  const minInst = Number(rules.min_installment_value) || 0;
  const maxTerm = Number(rules.max_term_days) || 0;
  const singleMax = Number(rules.single_payment_max_days) || 0;
  const maxIntervalDays = Number(rules.max_interval_days) || 0;

  if (input.installments > 1 && minInst > 0 && input.total > 0) {
    const maxInst = Math.max(1, Math.floor(input.total / minInst));
    if (input.installments > maxInst) {
      return `Máximo de ${maxInst}x permitido (valor mínimo por parcela: R$ ${minInst.toFixed(2)}).`;
    }
  }

  if (input.installments === 1) {
    if (singleMax > 0 && input.interval_days > singleMax) {
      return `Para pagamento à vista (1x), o prazo máximo é de ${singleMax} dias.`;
    }
  } else {
    if (maxIntervalDays > 0 && input.interval_days > maxIntervalDays) {
      return `Intervalo máximo de ${maxIntervalDays} dias entre parcelas para pagamentos acima de 1x.`;
    }
    if (maxTerm > 0) {
      const maxInterval = Math.max(1, Math.floor(maxTerm / input.installments));
      if (input.interval_days > maxInterval) {
        return `Intervalo máximo de ${maxInterval} dias para ${input.installments}x (prazo total: ${maxTerm} dias).`;
      }
    }
  }

  return null;
}

export interface PaymentScheduleEntry {
  /** Número da parcela (1 = primeira). */
  index: number;
  /** Data de vencimento (somente dia, no fuso local de quem visualiza). */
  dueDate: Date;
  /** Valor da parcela em reais. */
  value: number;
}

/**
 * Monta o quadro de vencimentos previstos para o pedido: a 1ª parcela vence
 * depois de `intervalDays` dias e as demais a cada `intervalDays` dias
 * (para 1x, `intervalDays` é o prazo de vencimento). O arredondamento de
 * centavos fica na última parcela, para a soma fechar exatamente no total.
 */
export function buildPaymentSchedule(
  total: number,
  installments: number,
  intervalDays: number,
  base: Date = new Date(),
): PaymentScheduleEntry[] {
  const count = Math.max(1, Math.floor(Number(installments) || 1));
  const interval = Math.max(0, Math.floor(Number(intervalDays) || 0));
  const totalCents = Math.round((Number(total) || 0) * 100);
  if (totalCents <= 0) return [];

  const baseCents = Math.floor(totalCents / count);
  const start = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const entries: PaymentScheduleEntry[] = [];
  let accumulated = 0;
  for (let i = 1; i <= count; i++) {
    const dueDate = new Date(start);
    dueDate.setDate(dueDate.getDate() + interval * i);
    const cents = i === count ? totalCents - accumulated : baseCents;
    accumulated += cents;
    entries.push({ index: i, dueDate, value: cents / 100 });
  }
  return entries;
}

/** Data de vencimento no formato dd/mm/aaaa. */
export function formatDueDate(date: Date): string {
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(
    date,
  );
}

/**
 * Texto legível das condições de pagamento pretendidas pelo lojista,
 * anexado às observações do pedido para a distribuidora conferir.
 */
export function describePaymentRequest(input: PaymentInput, total: number | null): string {
  const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  const installments = Math.max(1, Math.floor(Number(input.installments) || 1));
  const interval = Math.max(0, Math.floor(Number(input.interval_days) || 0));
  const terms =
    installments > 1
      ? `${installments}x a cada ${interval} dias`
      : `1x com vencimento em ${interval} dias`;
  const valuePart =
    total != null && total > 0 ? ` (parcela de ${brl.format(total / installments)})` : "";
  return `Condições de pagamento solicitadas: ${terms}${valuePart}`;
}
