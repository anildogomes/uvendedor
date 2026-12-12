// Testes das regras de pagamento.
import { describe, expect, it } from "vitest";
import { validatePayment } from "../payment-rules";

const rules = { min_installment_value: 100, max_term_days: 90, single_payment_max_days: 30 };

describe("regras de pagamento", () => {
  it("aceita o pedido quando não há regras configuradas", () => {
    expect(validatePayment(null, { total: 1000, installments: 12, interval_days: 365 })).toBeNull();
  });

  it("aceita 5x de 100 com intervalo de 18 dias", () => {
    expect(validatePayment(rules, { total: 500, installments: 5, interval_days: 18 })).toBeNull();
  });

  it("recusa 6x acima do mínimo por parcela", () => {
    const result = validatePayment(rules, { total: 500, installments: 6, interval_days: 30 });
    expect(result).toBeTruthy();
    expect(result).toMatch(/Máximo de 5x/);
  });

  it("aceita 1x dentro do prazo", () => {
    expect(validatePayment(rules, { total: 500, installments: 1, interval_days: 30 })).toBeNull();
  });

  it("recusa 1x acima do prazo à vista", () => {
    const result = validatePayment(rules, { total: 500, installments: 1, interval_days: 45 });
    expect(result).toBeTruthy();
    expect(result).toMatch(/à vista/);
  });

  it("aceita 3x com intervalo de 30 dias (total 90)", () => {
    expect(validatePayment(rules, { total: 600, installments: 3, interval_days: 30 })).toBeNull();
  });

  it("recusa 3x com intervalo de 45 dias (total acima de 90)", () => {
    const result = validatePayment(rules, { total: 600, installments: 3, interval_days: 45 });
    expect(result).toBeTruthy();
    expect(result).toMatch(/Intervalo máximo de 30/);
  });

  it("recusa 20x quando o total só permite 5x", () => {
    const result = validatePayment(rules, { total: 500, installments: 20, interval_days: 15 });
    expect(result).toBeTruthy();
    expect(result).toMatch(/Máximo de 5x/);
  });
});
