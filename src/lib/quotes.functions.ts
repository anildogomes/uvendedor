import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { validatePayment } from "@/lib/payment-rules";
import { priceQuoteItems, resolveQuoteDiscount, resolveQuotePriceList, roundMoney, safeDatabaseMessage } from "@/lib/quote-security";

const itemSchema = z.object({
  product_id: z.string().uuid().nullable().optional(),
  product_name: z.string().min(1),
  product_sku: z.string().nullable().optional(),
  quantity: z.number().int().positive(),
  price: z.number().nonnegative(),
  discount_pct: z.number().min(0).max(100).default(0),
});

const createSchema = z.object({
  company_id: z.string().uuid(),
  customer_id: z.string().uuid(),
  customer_name: z.string().min(1),
  price_list_id: z.string().uuid().nullable().optional(),
  discount: z.number().nonnegative().default(0),
  installments: z.number().int().min(1).default(1),
  interval_days: z.number().int().min(0).default(30),
  notes: z.string().max(2000).nullable().optional(),
  expected_delivery: z.string().nullable().optional(),
  items: z.array(itemSchema).min(1).max(500),
});

export const createQuote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => createSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { requireCompanyAccess } = await import("@/lib/commercial-access.server");
    const { membership } = await requireCompanyAccess(context.supabase, context.userId, data.company_id);
    const canApplyDiscounts = membership.role === "OWNER" || membership.is_manager;
    const canChoosePriceList = membership.role === "OWNER";
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [{ data: customer, error: customerError }, { data: lists, error: listsError }] = await Promise.all([
      supabaseAdmin.from("customers").select("id,name,price_list_id").eq("id", data.customer_id).eq("company_id", data.company_id).maybeSingle(),
      supabaseAdmin.from("price_lists").select("id,name,is_default,adjustment_type,adjustment_percent").eq("company_id", data.company_id).order("is_default", { ascending: false }),
    ]);
    if (customerError || !customer) throw new Error("Cliente não encontrado nesta empresa.");
    if (listsError) throw new Error("Não foi possível validar a lista de preços.");
    const priceList = resolveQuotePriceList(lists ?? [], {
      requestedId: data.price_list_id,
      customerPriceListId: customer.price_list_id,
      canChoose: canChoosePriceList,
    });

    const productIds = data.items.map((item) => item.product_id);
    if (productIds.some((id) => !id)) throw new Error("Todos os itens precisam estar vinculados a um produto do catálogo.");
    const { data: products, error: productsError } = await supabaseAdmin.from("products")
      .select("id,name,sku,price").eq("company_id", data.company_id).in("id", productIds as string[]);
    if (productsError) throw new Error("Não foi possível validar os produtos.");
    const priced = priceQuoteItems(data.items, products ?? [], priceList, {
      canApplyDiscounts,
      existingLines: [],
    });
    const discount = resolveQuoteDiscount({ requested: data.discount, subtotal: priced.subtotal, canApply: canApplyDiscounts });
    const isReduction = priceList?.adjustment_type === "DECREASE" && Number(priceList.adjustment_percent) > 0;
    if (isReduction && discount > 0) throw new Error("Lista com redução não permite descontos adicionais.");
    if ((!priceList || !priceList.is_default || isReduction) && priced.items.some((item) => item.discount_pct > 0)) {
      throw new Error("Desconto por item está disponível apenas na lista padrão sem redução.");
    }
    const total = roundMoney(Math.max(0, priced.subtotal - discount));

    const { data: rules, error: rulesError } = await supabaseAdmin.from("payment_rules")
      .select("min_installment_value,max_term_days,single_payment_max_days,max_interval_days").eq("company_id", data.company_id).maybeSingle();
    if (rulesError) throw new Error("Não foi possível validar as condições de pagamento.");
    const paymentError = validatePayment(rules, { total, installments: data.installments, interval_days: data.interval_days });
    if (paymentError) {
      throw new Error(membership.role === "OWNER" ? paymentError : "As condições de pagamento não atendem às regras definidas pelo proprietário.");
    }

    const { data: numberRow, error: numberError } = await context.supabase.rpc("next_quote_number", { _company: data.company_id });
    if (numberError) throw new Error("Não foi possível gerar o número do orçamento.");
    const { data: quote, error: quoteError } = await supabaseAdmin.from("quotes").insert({
      company_id: data.company_id,
      seller_id: context.userId,
      number: Number(numberRow),
      customer_id: customer.id,
      customer_name: customer.name,
      price_list_id: priceList?.id ?? null,
      discount,
      installments: data.installments,
      interval_days: data.interval_days,
      notes: data.notes ?? null,
      expected_delivery: data.expected_delivery ?? null,
      total,
      status: "DRAFT",
    }).select("id,number").single();
    if (quoteError) throw new Error(safeDatabaseMessage(quoteError, "Não foi possível salvar o orçamento."));

    const { error: itemsError } = await supabaseAdmin.from("quote_items").insert(priced.items.map((item) => ({
      quote_id: quote.id,
      product_id: item.product_id,
      product_name: item.product_name,
      product_sku: item.product_sku,
      quantity: item.quantity,
      price: item.price,
    })));
    if (itemsError) {
      await supabaseAdmin.from("quotes").delete().eq("id", quote.id);
      throw new Error("Não foi possível salvar os itens do orçamento.");
    }
    return { id: quote.id, number: quote.number, total };
  });
