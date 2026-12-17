// Testes das regras de pagamento.
import { describe, expect, it } from "vitest";
import { validatePayment, buildPaymentSchedule } from "../payment-rules";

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

describe("quadro de vencimentos", () => {
  const base = new Date(2026, 0, 10); // 10/01/2026

  it("gera as parcelas com vencimentos a cada intervalo de dias", () => {
    const schedule = buildPaymentSchedule(600, 3, 30, base);
    expect(schedule).toHaveLength(3);
    expect(schedule.map((e) => e.value)).toEqual([200, 200, 200]);
    expect(schedule[0].dueDate.getDate()).toBe(9); // 10/01 + 30 dias = 09/02
    expect(schedule[0].dueDate.getMonth()).toBe(1);
    expect(schedule[2].dueDate.getDate()).toBe(10); // 10/04
    expect(schedule[2].dueDate.getMonth()).toBe(3);
  });

  it("coloca a sobra de centavos na última parcela", () => {
    const schedule = buildPaymentSchedule(100, 3, 30, base);
    expect(schedule.map((e) => e.value)).toEqual([33.33, 33.33, 33.34]);
    const sum = schedule.reduce((acc, e) => acc + e.value, 0);
    expect(Number(sum.toFixed(2))).toBe(100);
  });

  it("para 1x usa o intervalo como prazo de vencimento", () => {
    const schedule = buildPaymentSchedule(250, 1, 15, base);
    expect(schedule).toHaveLength(1);
    expect(schedule[0].value).toBe(250);
    expect(schedule[0].dueDate.getDate()).toBe(25);
    expect(schedule[0].dueDate.getMonth()).toBe(0);
  });

  it("não gera quadro sem total", () => {
    expect(buildPaymentSchedule(0, 3, 30, base)).toEqual([]);
  });
});
