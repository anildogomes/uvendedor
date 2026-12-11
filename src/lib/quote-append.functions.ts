import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { priceQuoteItems, resolveQuotePriceList, roundMoney } from "@/lib/quote-security";

export const appendQuoteProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({
    quoteId: z.string().uuid(),
    productId: z.string().uuid(),
    quantity: z.number().int().positive().max(100000),
  }).parse(data))
  .handler(async ({ data, context }) => {
    const { data: quote, error: quoteError } = await context.supabase.from("quotes")
      .select("id,company_id,customer_id,price_list_id,discount,status").eq("id", data.quoteId).maybeSingle();
    if (quoteError || !quote) throw new Error("Orçamento não encontrado.");
    if (quote.status !== "DRAFT") throw new Error("Somente orçamentos em rascunho podem receber novos itens.");

    const { requireCompanyAccess } = await import("@/lib/commercial-access.server");
    const { membership } = await requireCompanyAccess(context.supabase, context.userId, quote.company_id);
    const canChoosePriceList = membership.role === "OWNER";
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: customer }, { data: lists }, { data: product, error: productError }] = await Promise.all([
      quote.customer_id
        ? supabaseAdmin.from("customers").select("id,price_list_id").eq("id", quote.customer_id).eq("company_id", quote.company_id).maybeSingle()
        : Promise.resolve({ data: null }),
      supabaseAdmin.from("price_lists").select("id,name,is_default,adjustment_type,adjustment_percent").eq("company_id", quote.company_id).order("is_default", { ascending: false }),
      supabaseAdmin.from("products").select("id,name,sku,price").eq("id", data.productId).eq("company_id", quote.company_id).maybeSingle(),
    ]);
    if (productError || !product) throw new Error("Produto não encontrado nesta empresa.");
    const priceList = resolveQuotePriceList(lists ?? [], {
      requestedId: quote.price_list_id,
      customerPriceListId: customer?.price_list_id,
      canChoose: canChoosePriceList,
    });
    if (!canChoosePriceList && quote.price_list_id && priceList?.id !== quote.price_list_id) {
      throw new Error("Somente o proprietário pode alterar este orçamento com lista de preços especial.");
    }
    const priced = priceQuoteItems([{ product_id: data.productId, quantity: data.quantity, discount_pct: 0 }], [product], priceList, {
      canApplyDiscounts: false,
      existingLines: [],
    });
    const item = priced.items[0];
    if (!item) throw new Error("Não foi possível calcular o item.");
    const { data: inserted, error: insertError } = await supabaseAdmin.from("quote_items").insert({
      quote_id: quote.id,
      product_id: item.product_id,
      product_name: item.product_name,
      product_sku: item.product_sku,
      quantity: item.quantity,
      price: item.price,
    }).select("id").single();
    if (insertError) throw new Error("Não foi possível adicionar o produto ao orçamento.");

    const { data: allLines, error: allLinesError } = await supabaseAdmin.from("quote_items").select("quantity,price").eq("quote_id", quote.id);
    if (allLinesError) throw new Error("O item foi adicionado, mas o total precisa ser revisado.");
    const subtotal = roundMoney((allLines ?? []).reduce((sum, line) => sum + Number(line.quantity) * Number(line.price), 0));
    const total = roundMoney(Math.max(0, subtotal - Number(quote.discount)));
    const { error: totalError } = await supabaseAdmin.from("quotes").update({ total }).eq("id", quote.id);
    if (totalError) {
      await supabaseAdmin.from("quote_items").delete().eq("id", inserted.id);
      throw new Error("Não foi possível atualizar o total do orçamento.");
    }
    return { ok: true, total };
  });
