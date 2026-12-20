import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type Row = Record<string, unknown>;

const PAGE = 1000;

async function fetchAll(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  table: string,
  select: string,
  companyId: string,
): Promise<Row[]> {

  const rows: Row[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await supabase
      .from(table)
      .select(select)
      .eq("company_id", companyId)
      .order("created_at", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) {
      console.error(`[backup-export] Falha na consulta de ${table}:`, error.message);
      throw new Error("Não foi possível exportar os dados agora. Tente novamente.");
    }
    const chunk = (data ?? []) as Row[];
    rows.push(...chunk);
    if (chunk.length < PAGE) break;
    from += PAGE;
  }
  return rows;
}

function toCsv(rows: Row[]): string {
  if (rows.length === 0) return "";
  const cols = Array.from(
    rows.reduce<Set<string>>((s, r) => {
      Object.keys(r).forEach((k) => s.add(k));
      return s;
    }, new Set()),
  );
  const esc = (v: unknown): string => {
    if (v === null || v === undefined) return "";
    if (typeof v === "object") return esc(JSON.stringify(v));
    let s = String(v);
    // Neutraliza fórmulas de planilha (=, +, -, @, tab, CR) em textos digitados.
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    if (/[",\n;']/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const header = cols.join(",");
  const body = rows.map((r) => cols.map((c) => esc(r[c])).join(",")).join("\n");
  // BOM for Excel pt-BR
  return `\ufeff${header}\n${body}`;
}

const inputSchema = z.object({
  company_id: z.string().uuid(),
  entity: z.enum(["products", "customers", "orders", "quotes"]),
});

export const exportEntityCsv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => inputSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    // Autorização: apenas OWNER da empresa pode exportar tudo.
    const { data: mem, error: mErr } = await supabase
      .from("memberships")
      .select("role, status")
      .eq("company_id", data.company_id)
      .eq("user_id", userId)
      .eq("status", "ACTIVE")
      .maybeSingle();
    if (mErr) throw new Error(mErr.message);
    if (!mem || mem.role !== "OWNER") {
      throw new Error("Apenas o proprietário pode exportar dados.");
    }

    let rows: Row[] = [];
    let filename = "";

    if (data.entity === "products") {
      // O valor de compra só é legível no servidor; a checagem de proprietário acima já ocorreu.
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      rows = await fetchAll(supabaseAdmin, "products", "*", data.company_id);
      filename = "produtos";
    } else if (data.entity === "customers") {
      rows = await fetchAll(supabase, "customers", "*", data.company_id);
      filename = "clientes";
    } else if (data.entity === "orders") {
      const orders = await fetchAll(
        supabase,
        "orders",
        "*, order_items(product_name, product_sku, quantity, price)",
        data.company_id,
      );
      // Flatten: 1 linha por item, com dados do pedido repetidos.
      rows = orders.flatMap((o) => {
        const items = (o.order_items as Row[] | null) ?? [];
        const base: Row = { ...o };
        delete base.order_items;
        if (items.length === 0) return [base];
        return items.map((it) => ({
          ...base,
          item_product_name: it.product_name,
          item_product_sku: it.product_sku,
          item_quantity: it.quantity,
          item_price: it.price,
          item_subtotal:
            (Number(it.quantity) || 0) * (Number(it.price) || 0),
        }));
      });
      filename = "pedidos";
    } else {
      const quotes = await fetchAll(
        supabase,
        "quotes",
        "*, quote_items(product_name, product_sku, quantity, price)",
        data.company_id,
      );
      rows = quotes.flatMap((q) => {
        const items = (q.quote_items as Row[] | null) ?? [];
        const base: Row = { ...q };
        delete base.quote_items;
        if (items.length === 0) return [base];
        return items.map((it) => ({
          ...base,
          item_product_name: it.product_name,
          item_product_sku: it.product_sku,
          item_quantity: it.quantity,
          item_price: it.price,
          item_subtotal:
            (Number(it.quantity) || 0) * (Number(it.price) || 0),
        }));
      });
      filename = "orcamentos";
    }

    const csv = toCsv(rows);
    const stamp = new Date().toISOString().slice(0, 10);
    return {
      csv,
      filename: `uvendedor-${filename}-${stamp}.csv`,
      count: rows.length,
    };
  });
