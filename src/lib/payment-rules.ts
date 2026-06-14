// Validação compartilhada das regras de pagamento (usada em criar e editar).
export interface PaymentRulesRow {
  min_installment_value: number | string | null;
  max_term_days: number | string | null;
  single_payment_max_days: number | string | null;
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
  } else if (maxTerm > 0) {
    const maxInterval = Math.max(1, Math.floor(maxTerm / input.installments));
    if (input.interval_days > maxInterval) {
      return `Intervalo máximo de ${maxInterval} dias para ${input.installments}x (prazo total: ${maxTerm} dias).`;
    }
  }

  return null;
}
