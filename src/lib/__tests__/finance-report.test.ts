import { describe, expect, it } from "vitest";
import { receivablesByMonth, salesByMonth, summarizeFinance, type FinanceOrder } from "../finance-report";

const order: FinanceOrder = {
  id: "one", number: 1, customer_name: "Cliente", origin: "CRM", created_at: "2026-10-04T12:00:00Z", updated_at: "2026-10-04T12:00:00Z",
  total: 180, discount: 20, installments: 2, interval_days: 30,
  quote_items: [{ product_id: "part", product_name: "Peça", quantity: 2, price: 100 }],
};

describe("relatórios financeiros", () => {
  it("deduz custo atual da venda líquida após desconto", () => {
    const result = summarizeFinance([order], new Map([["part", 60]]));
    expect(result.revenue).toBe(180);
    expect(result.knownCost).toBe(120);
    expect(result.estimatedProfit).toBe(60);
    expect(result.missingCostLines).toBe(0);
    expect(salesByMonth(result.details)[0]).toMatchObject({ month: "2026-10", revenue: 180, profit: 60 });
  });
  it("marca como incompleto quando falta custo, inclusive produtos excluídos", () => {
    expect(summarizeFinance([order], new Map()).missingCostLines).toBe(1);
    expect(summarizeFinance([{ ...order, quote_items: [{ ...order.quote_items[0], product_id: null }] }], new Map()).missingCostLines).toBe(1);
  });
  it("divide parcelas por vencimento futuro sem chamá-las de recebimento confirmado", () => {
    const schedule = receivablesByMonth([order]);
    expect(schedule.map((row) => [row.month, row.amount])).toEqual([["2026-11", 90], ["2026-12", 90]]);
  });
});
