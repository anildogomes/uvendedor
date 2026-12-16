import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { adjustedQuoteUnitPrice, existingDiscountPercent, resolveQuotePriceList, roundMoney } from "@/lib/quote-security";

export const getCompanyLegalDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({ companyId: z.string().uuid() }).parse(value))
  .handler(async ({ data, context }) => {
    const { requireCompanyOwner } = await import("@/lib/commercial-access.server");
    await requireCompanyOwner(context.supabase, context.userId, data.companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: details, error } = await supabaseAdmin.from("companies")
      .select("tax_id,legal_name").eq("id", data.companyId).maybeSingle();
    if (error || !details) throw new Error("Não foi possível carregar os dados fiscais.");
    return details;
  });

export const getQuotePricing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({
    companyId: z.string().uuid(),
    customerId: z.string().uuid().nullable().optional(),
  }).parse(value))
  .handler(async ({ data, context }) => {
    const { requireCompanyAccess } = await import("@/lib/commercial-access.server");
    const { membership } = await requireCompanyAccess(context.supabase, context.userId, data.companyId);
    const isOwner = membership.role === "OWNER";
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: customer }, { data: lists, error: listsError }] = await Promise.all([
      data.customerId
        ? supabaseAdmin.from("customers").select("id,price_list_id").eq("id", data.customerId).eq("company_id", data.companyId).maybeSingle()
        : Promise.resolve({ data: null }),
      supabaseAdmin.from("price_lists").select("id,name,is_default,adjustment_type,adjustment_percent").eq("company_id", data.companyId).order("is_default", { ascending: false }).order("name"),
    ]);
    if (listsError) throw new Error("Não foi possível carregar os preços do orçamento.");
    if (data.customerId && !customer) throw new Error("Cliente não encontrado nesta empresa.");
    const selectedPriceList = resolveQuotePriceList(lists ?? [], {
      customerPriceListId: customer?.price_list_id,
      canChoose: isOwner,
    });

    let paymentRules = null;
    if (isOwner) {
      const { data: rules, error } = await supabaseAdmin.from("payment_rules")
        .select("min_installment_value,max_term_days,single_payment_max_days").eq("company_id", data.companyId).maybeSingle();
      if (error) throw new Error("Não foi possível carregar as condições de pagamento.");
      paymentRules = rules;
    }

    const isReduction = selectedPriceList?.adjustment_type === "DECREASE" && Number(selectedPriceList.adjustment_percent) > 0;
    const isDefault = !selectedPriceList || selectedPriceList.is_default;
    return {
      canChoosePriceList: isOwner,
      canApplyDiscounts: isOwner || membership.is_manager,
      priceLists: isOwner ? lists ?? [] : [],
      selectedPriceList: isOwner ? selectedPriceList : null,
      selectedPriceListId: selectedPriceList?.id ?? null,
      allowItemDiscount: isDefault && !isReduction,
      allowOrderDiscount: !isReduction,
      paymentRules,
    };
  });

export const getQuoteEditDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({ quoteId: z.string().uuid() }).parse(value))
  .handler(async ({ data, context }) => {
    const { data: visibleQuote, error: visibleError } = await context.supabase.from("quotes")
      .select("id,company_id").eq("id", data.quoteId).maybeSingle();
    if (visibleError || !visibleQuote) throw new Error("Orçamento não encontrado.");
    const { requireCompanyAccess } = await import("@/lib/commercial-access.server");
    const { membership } = await requireCompanyAccess(context.supabase, context.userId, visibleQuote.company_id);
    const isOwner = membership.role === "OWNER";
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: quote, error: quoteError } = await supabaseAdmin.from("quotes")
      .select("id,company_id,number,customer_id,customer_name,price_list_id,discount,installments,interval_days,notes,expected_delivery,status")
      .eq("id", data.quoteId).maybeSingle();
    if (quoteError || !quote) throw new Error("Orçamento não encontrado.");
    if (quote.status === "CONVERTED") throw new Error("Pedido aprovado não pode ser editado.");

    const [{ data: customer }, { data: lists, error: listsError }, { data: lines, error: linesError }] = await Promise.all([
      quote.customer_id
        ? supabaseAdmin.from("customers").select("id,price_list_id").eq("id", quote.customer_id).eq("company_id", quote.company_id).maybeSingle()
        : Promise.resolve({ data: null }),
      supabaseAdmin.from("price_lists").select("id,name,is_default,adjustment_type,adjustment_percent").eq("company_id", quote.company_id).order("is_default", { ascending: false }),
      supabaseAdmin.from("quote_items").select("product_id,product_name,product_sku,quantity,price").eq("quote_id", quote.id).order("created_at", { ascending: true }),
    ]);
    if (listsError || linesError) throw new Error("Não foi possível carregar os itens do orçamento.");
    const selectedPriceList = resolveQuotePriceList(lists ?? [], {
      requestedId: quote.price_list_id,
      customerPriceListId: customer?.price_list_id,
      canChoose: isOwner,
    });
    if (!isOwner && quote.price_list_id && selectedPriceList?.id !== quote.price_list_id) {
      throw new Error("Somente o proprietário pode editar este orçamento com lista de preços especial.");
    }

    const productIds = (lines ?? []).map((line) => line.product_id);
    const { data: products, error: productsError } = await supabaseAdmin.from("products")
      .select("id,name,sku,price").eq("company_id", quote.company_id).in("id", productIds.filter((id): id is string => !!id));
    if (productsError) throw new Error("Não foi possível validar os produtos do orçamento.");
    const catalog = new Map((products ?? []).map((product) => [product.id, product]));
    const items = (lines ?? [])
      .map((line) => {
        const product = line.product_id ? catalog.get(line.product_id) : null;
        if (!product) return null;
        const basePrice = adjustedQuoteUnitPrice(product.price, selectedPriceList);
        const discountPct = existingDiscountPercent(basePrice, line.price);
        return {
          product_id: product.id,
          product_name: product.name,
          product_sku: product.sku,
          quantity: Number(line.quantity),
          base_price: basePrice,
          discount_pct: discountPct,
          price: roundMoney(basePrice * (1 - discountPct / 100)),
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
    if (items.length === 0 && (lines ?? []).length > 0) {
      throw new Error("Nenhum item do orçamento está disponível no catálogo atual. Remova os itens indisponíveis ou restaure os produtos.");
    }

    let paymentRules = null;
    if (isOwner) {
      const { data: rules, error } = await supabaseAdmin.from("payment_rules")
        .select("min_installment_value,max_term_days,single_payment_max_days").eq("company_id", quote.company_id).maybeSingle();
      if (error) throw new Error("Não foi possível carregar as condições de pagamento.");
      paymentRules = rules;
    }
    const isReduction = selectedPriceList?.adjustment_type === "DECREASE" && Number(selectedPriceList.adjustment_percent) > 0;
    const isDefault = !selectedPriceList || selectedPriceList.is_default;
    return {
      quote: {
        id: quote.id,
        number: quote.number,
        customer_name: quote.customer_name,
        discount: Number(quote.discount),
        installments: quote.installments,
        interval_days: quote.interval_days,
        notes: quote.notes,
        expected_delivery: quote.expected_delivery,
      },
      items,
      selectedPriceList: isOwner ? selectedPriceList : null,
      selectedPriceListId: selectedPriceList?.id ?? null,
      allowItemDiscount: isDefault && !isReduction,
      allowOrderDiscount: !isReduction,
      paymentRules,
      canApplyDiscounts: isOwner || membership.is_manager,
    };
  });

export const getQuoteProductPrices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({
    companyId: z.string().uuid(),
    customerId: z.string().uuid().nullable().optional(),
    priceListId: z.string().uuid().nullable().optional(),
    quoteId: z.string().uuid().nullable().optional(),
    productIds: z.array(z.string().uuid()).min(1).max(200),
  }).parse(value))
  .handler(async ({ data, context }) => {
    const { requireCompanyAccess } = await import("@/lib/commercial-access.server");
    const { membership } = await requireCompanyAccess(context.supabase, context.userId, data.companyId);
    const isOwner = membership.role === "OWNER";
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: quote } = data.quoteId
      ? await supabaseAdmin.from("quotes").select("id,customer_id,price_list_id").eq("id", data.quoteId).eq("company_id", data.companyId).maybeSingle()
      : { data: null };
    if (data.quoteId && !quote) throw new Error("Orçamento não encontrado nesta empresa.");
    const customerId = quote?.customer_id ?? data.customerId ?? null;
    const [{ data: customer }, { data: lists, error: listsError }, { data: products, error: productsError }] = await Promise.all([
      customerId
        ? supabaseAdmin.from("customers").select("id,price_list_id").eq("id", customerId).eq("company_id", data.companyId).maybeSingle()
        : Promise.resolve({ data: null }),
      supabaseAdmin.from("price_lists").select("id,name,is_default,adjustment_type,adjustment_percent").eq("company_id", data.companyId),
      supabaseAdmin.from("products").select("id,name,sku,price").eq("company_id", data.companyId).in("id", data.productIds),
    ]);
    if (listsError || productsError) throw new Error("Não foi possível calcular os preços autorizados.");
    if (customerId && !customer) throw new Error("Cliente não encontrado nesta empresa.");
    const selectedPriceList = resolveQuotePriceList(lists ?? [], {
      requestedId: quote?.price_list_id ?? data.priceListId,
      customerPriceListId: customer?.price_list_id,
      canChoose: isOwner,
    });
    if (!isOwner && quote?.price_list_id && selectedPriceList?.id !== quote.price_list_id) {
      throw new Error("Somente o proprietário pode usar a lista especial deste orçamento.");
    }
    const prices: Record<string, number> = {};
    for (const product of products ?? []) prices[product.id] = adjustedQuoteUnitPrice(product.price, selectedPriceList);
    if (Object.keys(prices).length !== new Set(data.productIds).size) throw new Error("Um dos produtos não foi encontrado nesta empresa.");
    return { prices, priceListId: selectedPriceList?.id ?? null };
  });
