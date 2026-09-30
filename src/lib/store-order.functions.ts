import { createServerFn } from "@tanstack/react-start";

export type StoreOrderInput = {
  slug: string;
  customer: { name: string; phone?: string | null; company?: string | null; notes?: string | null };
  items: { product_id: string; name: string; sku?: string | null; price: number; qty: number }[];
};

export const submitStoreOrder = createServerFn({ method: "POST" })
  .inputValidator((data: StoreOrderInput) => {
    if (!data?.slug) throw new Error("slug obrigatório");
    if (!data?.customer?.name?.trim()) throw new Error("Nome obrigatório");
    if (!Array.isArray(data.items) || data.items.length === 0) throw new Error("Carrinho vazio");
    return data;
  })
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: company, error: cErr } = await supabaseAdmin
      .from("companies")
      .select("id, name")
      .eq("slug", data.slug)
      .maybeSingle();
    if (cErr) throw new Error(cErr.message);
    if (!company) throw new Error("Loja não encontrada");

    const total = data.items.reduce((s, l) => s + Number(l.price) * Number(l.qty), 0);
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

    const itemsPayload = data.items.map((l) => ({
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
          item_count: data.items.length,
        },
      });
    } catch (auditErr) {
      console.error("[submitStoreOrder] Falha ao registrar audit_log:", auditErr);
    }

    return { ok: true, quote_id: quote.id, number: quote.number };
  });
