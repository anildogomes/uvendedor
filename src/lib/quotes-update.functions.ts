import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { validatePayment } from "@/lib/payment-rules";
import { priceQuoteItems, resolveQuoteDiscount, resolveQuotePriceList, roundMoney } from "@/lib/quote-security";

const itemSchema = z.object({
  product_id: z.string().uuid().nullable().optional(),
  product_name: z.string().min(1),
  product_sku: z.string().nullable().optional(),
  quantity: z.number().int().positive(),
  price: z.number().nonnegative(),
  discount_pct: z.number().min(0).max(100).default(0),
});

const updateSchema = z.object({
  id: z.string().uuid(),
  discount: z.number().nonnegative().default(0),
  installments: z.number().int().min(1).default(1),
  interval_days: z.number().int().min(0).default(30),
  notes: z.string().max(2000).nullable().optional(),
  expected_delivery: z.string().nullable().optional(),
  items: z.array(itemSchema).min(1).max(500),
});

export const updateQuote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => updateSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { data: existingQuote, error: quoteReadError } = await context.supabase.from("quotes")
      .select("id,company_id,customer_id,price_list_id,discount,status,origin").eq("id", data.id).maybeSingle();
    if (quoteReadError || !existingQuote) throw new Error("Orçamento não encontrado.");
    if (existingQuote.status === "CONVERTED") throw new Error("Orçamento já aprovado não pode ser editado.");
    // Pedido B2B confirmado e imutável (snapshot de compra preservado).
    if ((existingQuote.origin ?? "CRM") === "B2B") {
      throw new Error(
        "Pedido B2B confirmado não pode ser editado: os valores e as condições comerciais foram congelados no momento da compra.",
      );
    }

    const { requireCompanyAccess } = await import("@/lib/commercial-access.server");
    const { membership } = await requireCompanyAccess(context.supabase, context.userId, existingQuote.company_id);
    const canApplyDiscounts = membership.role === "OWNER" || membership.is_manager;
    const canChoosePriceList = membership.role === "OWNER";
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [{ data: customer }, { data: lists, error: listsError }, { data: existingLines, error: linesError }] = await Promise.all([
      existingQuote.customer_id
        ? supabaseAdmin.from("customers").select("id,price_list_id").eq("id", existingQuote.customer_id).eq("company_id", existingQuote.company_id).maybeSingle()
        : Promise.resolve({ data: null }),
      supabaseAdmin.from("price_lists").select("id,name,is_default,adjustment_type,adjustment_percent").eq("company_id", existingQuote.company_id).order("is_default", { ascending: false }),
      supabaseAdmin.from("quote_items").select("product_id,product_name,product_sku,quantity,price").eq("quote_id", data.id),
    ]);
    if (listsError || linesError) throw new Error("Não foi possível validar os dados comerciais.");
    const priceList = resolveQuotePriceList(lists ?? [], {
      requestedId: existingQuote.price_list_id,
      customerPriceListId: customer?.price_list_id,
      canChoose: canChoosePriceList,
    });
    if (!canChoosePriceList && existingQuote.price_list_id && priceList?.id !== existingQuote.price_list_id) {
      throw new Error("Somente o proprietário pode editar este orçamento com lista de preços especial.");
    }

    const productIds = data.items.map((item) => item.product_id);
    if (productIds.some((id) => !id)) throw new Error("Todos os itens precisam estar vinculados a um produto do catálogo.");
    const { data: products, error: productsError } = await supabaseAdmin.from("products")
      .select("id,name,sku,price").eq("company_id", existingQuote.company_id).in("id", productIds as string[]);
    if (productsError) throw new Error("Não foi possível validar os produtos.");
    const missing = productIds.filter((id) => !(products ?? []).some((p) => p.id === id));
    if (missing.length > 0) throw new Error("Um ou mais itens selecionados não estão mais disponíveis no catálogo.");
    const priced = priceQuoteItems(data.items, products ?? [], priceList, {
      canApplyDiscounts,
      existingLines: existingLines ?? [],
    });
    const discount = resolveQuoteDiscount({
      requested: data.discount,
      subtotal: priced.subtotal,
      canApply: canApplyDiscounts,
      previous: existingQuote.discount,
    });
    const isReduction = priceList?.adjustment_type === "DECREASE" && Number(priceList.adjustment_percent) > 0;
    if (isReduction && discount > 0) throw new Error("Lista com redução não permite descontos adicionais.");
    if ((!priceList || !priceList.is_default || isReduction) && priced.items.some((item) => item.discount_pct > 0)) {
      throw new Error("Desconto por item está disponível apenas na lista padrão sem redução.");
    }
    const total = roundMoney(Math.max(0, priced.subtotal - discount));

    const { data: rules, error: rulesError } = await supabaseAdmin.from("payment_rules")
      .select("min_installment_value,max_term_days,single_payment_max_days,max_interval_days").eq("company_id", existingQuote.company_id).maybeSingle();
    if (rulesError) throw new Error("Não foi possível validar as condições de pagamento.");
    const paymentError = validatePayment(rules, { total, installments: data.installments, interval_days: data.interval_days });
    if (paymentError) {
      throw new Error(membership.role === "OWNER" ? paymentError : "As condições de pagamento não atendem às regras definidas pelo proprietário.");
    }

    const { error: deleteError } = await supabaseAdmin.from("quote_items").delete().eq("quote_id", data.id);
    if (deleteError) throw new Error("Não foi possível atualizar os itens do orçamento.");
    const { error: insertError } = await supabaseAdmin.from("quote_items").insert(priced.items.map((item) => ({
      quote_id: data.id,
      product_id: item.product_id,
      product_name: item.product_name,
      product_sku: item.product_sku,
      quantity: item.quantity,
      price: item.price,
    })));
    if (insertError) {
      await supabaseAdmin.from("quote_items").insert((existingLines ?? []).map((line) => ({ ...line, quote_id: data.id })));
      throw new Error("Não foi possível atualizar os itens do orçamento.");
    }

    const { error: updateError } = await supabaseAdmin.from("quotes").update({
      discount,
      installments: data.installments,
      interval_days: data.interval_days,
      notes: data.notes ?? null,
      expected_delivery: data.expected_delivery ?? null,
      price_list_id: priceList?.id ?? null,
      total,
    }).eq("id", data.id);
    if (updateError) throw new Error("Não foi possível atualizar o orçamento.");
    return { id: data.id, total };
  });
