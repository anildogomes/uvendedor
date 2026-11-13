import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export type StoreOrderInput = {
  slug: string;
  customer: { name: string; phone?: string | null; company?: string | null; notes?: string | null };
  items: { product_id: string; name: string; sku?: string | null; price: number; qty: number }[];
};

const orderSchema = z.object({
  slug: z.string().trim().min(1).max(120),
  customer: z.object({
    name: z.string().trim().min(1, "Nome obrigatório").max(150),
    phone: z.string().trim().max(40).nullish(),
    company: z.string().trim().max(150).nullish(),
    notes: z.string().trim().max(2000).nullish(),
  }),
  items: z
    .array(
      z.object({
        product_id: z.string().uuid(),
        name: z.string().max(500),
        sku: z.string().max(200).nullish(),
        price: z.number().optional(),
        qty: z.number().int().min(1).max(100000),
      }),
    )
    .min(1, "Carrinho vazio")
    .max(500),
});

export const submitStoreOrder = createServerFn({ method: "POST" })
  .inputValidator((data: StoreOrderInput) => orderSchema.parse(data))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: company, error: cErr } = await supabaseAdmin
      .from("companies")
      .select("id, name, store_enabled, access_blocked")
      .eq("slug", data.slug)
      .maybeSingle();
    if (cErr) throw new Error("Não foi possível enviar o pedido.");
    if (!company || !company.store_enabled || company.access_blocked) throw new Error("Loja não encontrada");

    // Preços, nomes e SKUs vêm do catálogo da própria loja, nunca do navegador.
    const ids = [...new Set(data.items.map((i) => i.product_id))];
    const { data: products, error: pErr } = await supabaseAdmin
      .from("visible_products")
      .select("id, name, sku, price")
      .eq("company_id", company.id)
      .in("id", ids);
    if (pErr) throw new Error("Não foi possível enviar o pedido.");
    const byId = new Map((products ?? []).map((p) => [p.id as string, p]));
    if (byId.size !== ids.length) throw new Error("Alguns produtos não estão mais disponíveis.");
    const lines = data.items.map((l) => {
      const p = byId.get(l.product_id)!;
      return { product_id: l.product_id, name: p.name as string, sku: (p.sku as string | null) ?? null, price: Number(p.price), qty: l.qty };
    });

    const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
    const notesParts = [
      "Pedido da loja virtual",
      `Cliente: ${data.customer.name}`,
      data.customer.phone ? `Telefone: ${data.customer.phone}` : null,
      data.customer.company ? `Empresa: ${data.customer.company}` : null,
      data.customer.notes ? `Observações: ${data.customer.notes}` : null,
    ].filter(Boolean);

    const { data: numRow } = await supabaseAdmin.rpc("next_quote_number", { _company: company.id });
    const number = (numRow as number) ?? null;

    const { data: quote, error: qErr } = await supabaseAdmin
      .from("quotes")
      .insert({
        company_id: company.id,
        customer_name: data.customer.name,
        customer_company: data.customer.company ?? null,
        total,
        status: "SENT",
        number,
        notes: notesParts.join("\n"),
        origin: "STORE",
      } as any)
      .select("id, number")
      .single();
    if (qErr) throw new Error(qErr.message);

    const itemsPayload = lines.map((l) => ({
      quote_id: quote.id,
      product_id: l.product_id,
      product_name: l.name,
      product_sku: l.sku ?? null,
      quantity: l.qty,
      price: l.price,
      
    }));
    const { error: iErr } = await supabaseAdmin.from("quote_items").insert(itemsPayload);
    if (iErr) throw new Error(iErr.message);

    // Audit log - registro de pedido da loja virtual
    try {
      await supabaseAdmin.from("audit_log").insert({
        company_id: company.id,
        user_id: null,
        user_name: `Loja Virtual – ${data.customer.name}`,
        action: "order.submit",
        entity_type: "quote",
        entity_id: quote.id,
        entity_name: `Pedido #${quote.number ?? quote.id}`,
        metadata: {
          customer: data.customer.name,
          total,
          item_count: lines.length,
        },
      });
    } catch (auditErr) {
      console.error("[submitStoreOrder] Falha ao registrar audit_log:", auditErr);
    }

    return { ok: true, quote_id: quote.id, number: quote.number };
  });
