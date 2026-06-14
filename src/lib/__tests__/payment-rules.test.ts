// Testes das regras de pagamento (rodar com: bun test src/lib/payment-rules.test.ts)
import { expect, test } from "bun:test";
import { validatePayment } from "./payment-rules";

const rules = { min_installment_value: 100, max_term_days: 90, single_payment_max_days: 30 };

test("sem regras → sempre válido", () => {
  expect(validatePayment(null, { total: 1000, installments: 12, interval_days: 365 })).toBeNull();
});

test("respeita valor mínimo por parcela", () => {
  expect(validatePayment(rules, { total: 500, installments: 5, interval_days: 30 })).toBeNull();
  expect(validatePayment(rules, { total: 500, installments: 6, interval_days: 30 })).toMatch(/Máximo de 5x/);
});

test("à vista respeita single_payment_max_days", () => {
  expect(validatePayment(rules, { total: 500, installments: 1, interval_days: 30 })).toBeNull();
  expect(validatePayment(rules, { total: 500, installments: 1, interval_days: 45 })).toMatch(/à vista/);
});

test("parcelado respeita max_term_days dividido pelas parcelas", () => {
  // 3x com prazo total 90 → intervalo máx 30
  expect(validatePayment(rules, { total: 600, installments: 3, interval_days: 30 })).toBeNull();
  expect(validatePayment(rules, { total: 600, installments: 3, interval_days: 45 })).toMatch(/Intervalo máximo de 30/);
});

test("edição: alterar parcelas para valor inválido é bloqueado", () => {
  // cenário: pedido existente sendo editado para 20x num total que só permite 5x
  expect(validatePayment(rules, { total: 500, installments: 20, interval_days: 15 })).toMatch(/Máximo de 5x/);
});
