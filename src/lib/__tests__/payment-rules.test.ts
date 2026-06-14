// Testes das regras de pagamento.
// Rodar: bun src/lib/__tests__/payment-rules.test.ts
import { validatePayment } from "../payment-rules";

const rules = { min_installment_value: 100, max_term_days: 90, single_payment_max_days: 30 };

function assert(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ok  ${name}`);
  else { console.error(`  FAIL ${name}${detail ? " — " + detail : ""}`); process.exit(1); }
}

const r1 = validatePayment(null, { total: 1000, installments: 12, interval_days: 365 });
assert("sem regras → válido", r1 === null, String(r1));

const r2 = validatePayment(rules, { total: 500, installments: 5, interval_days: 18 });
assert("5x de 100 com intervalo 18 → válido", r2 === null, String(r2));


const r3 = validatePayment(rules, { total: 500, installments: 6, interval_days: 30 });
assert("6x acima do mín por parcela → erro", !!r3 && /Máximo de 5x/.test(r3), String(r3));

const r4 = validatePayment(rules, { total: 500, installments: 1, interval_days: 30 });
assert("1x dentro do prazo → válido", r4 === null, String(r4));

const r5 = validatePayment(rules, { total: 500, installments: 1, interval_days: 45 });
assert("1x acima do prazo à vista → erro", !!r5 && /à vista/.test(r5), String(r5));

const r6 = validatePayment(rules, { total: 600, installments: 3, interval_days: 30 });
assert("3x intervalo 30 (total 90) → válido", r6 === null, String(r6));

const r7 = validatePayment(rules, { total: 600, installments: 3, interval_days: 45 });
assert("3x intervalo 45 (>90 total) → erro", !!r7 && /Intervalo máximo de 30/.test(r7), String(r7));

const r8 = validatePayment(rules, { total: 500, installments: 20, interval_days: 15 });
assert("edição: 20x num total que só permite 5x → erro", !!r8 && /Máximo de 5x/.test(r8), String(r8));

console.log("\n✓ Todos os testes de regras de pagamento passaram.");
