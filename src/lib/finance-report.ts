import { computeDueDates } from "@/lib/due-dates";

export interface FinanceLine {
  product_id: string | null;
  product_name: string | null;
  quantity: number;
  price: number;
}

export interface FinanceOrder {
  id: string;
  number: number | null;
  customer_name: string | null;
  origin: string;
  created_at: string;
  updated_at: string;
  total: number | null;
  discount: number;
  installments: number;
  interval_days: number;
  quote_items: FinanceLine[];
}

export interface FinanceDetail {
  order: FinanceOrder;
  revenue: number;
  cost: number;
  profit: number;
  missingCostLines: number;
}

export interface FinanceSummary {
  details: FinanceDetail[];
  revenue: number;
  knownCost: number;
  estimatedProfit: number;
  missingCostLines: number;
  averageTicket: number;
  projectedReceivables: number;
}

/** Cost is today's catalog cost, not the cost at the date of sale. Unknown cost is never treated as zero profit. */
export function summarizeFinance(orders: FinanceOrder[], costs: Map<string, number | null>): FinanceSummary {
  const details = orders.map((order) => {
    let cost = 0;
    let missingCostLines = 0;
    for (const line of order.quote_items) {
      const unitCost = line.product_id ? costs.get(line.product_id) : undefined;
      if (unitCost == null || !Number.isFinite(unitCost)) {
        missingCostLines++;
      } else {
        cost += Math.max(0, Number(line.quantity) || 0) * unitCost;
      }
    }
    const revenue = Number(order.total) || 0;
    return { order, revenue, cost, profit: revenue - cost, missingCostLines };
  });
  const revenue = details.reduce((sum, row) => sum + row.revenue, 0);
  const knownCost = details.reduce((sum, row) => sum + row.cost, 0);
  const missingCostLines = details.reduce((sum, row) => sum + row.missingCostLines, 0);
  return {
    details, revenue, knownCost,
    estimatedProfit: revenue - knownCost,
    missingCostLines,
    averageTicket: orders.length ? revenue / orders.length : 0,
    projectedReceivables: orders.reduce((sum, order) => sum + (Number(order.total) || 0), 0),
  };
}

export function receivablesByMonth(orders: FinanceOrder[]): { month: string; amount: number; count: number }[] {
  const grouped = new Map<string, { month: string; amount: number; count: number }>();
  for (const order of orders) {
    const dates = computeDueDates(order);
    for (const due of dates) {
      const key = `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, "0")}`;
      const entry = grouped.get(key) ?? { month: key, amount: 0, count: 0 };
      entry.amount += (Number(order.total) || 0) / dates.length;
      entry.count++;
      grouped.set(key, entry);
    }
  }
  return [...grouped.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export function salesByMonth(details: FinanceDetail[]): { month: string; revenue: number; profit: number; count: number }[] {
  const grouped = new Map<string, { month: string; revenue: number; profit: number; count: number }>();
  for (const detail of details) {
    const date = new Date(detail.order.created_at);
    if (Number.isNaN(date.getTime())) continue;
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const entry = grouped.get(key) ?? { month: key, revenue: 0, profit: 0, count: 0 };
    entry.revenue += detail.revenue;
    entry.profit += detail.profit;
    entry.count++;
    grouped.set(key, entry);
  }
  return [...grouped.values()].sort((a, b) => a.month.localeCompare(b.month));
}
