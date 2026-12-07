import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { validatePayment } from "@/lib/payment-rules";
import { safeDatabaseMessage } from "@/lib/quote-security";


const itemSchema = z.object({
  product_id: z.string().uuid().nullable().optional(),
  product_name: z.string().min(1),
  product_sku: z.string().nullable().optional(),
  quantity: z.number().int().positive(),
  price: z.number().nonnegative(),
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
  items: z.array(itemSchema).min(1),
});

export const createQuote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => createSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    // Confirma membro ativo (RLS reforça, mas validamos cedo)
    const { data: mem } = await supabase
      .from("memberships")
      .select("id")
      .eq("user_id", userId)
      .eq("company_id", data.company_id)
      .eq("status", "ACTIVE")
      .maybeSingle();
    if (!mem) throw new Error("Sem acesso a esta empresa.");

    const { data: customer, error: customerError } = await supabase.from("customers")
      .select("id,name").eq("id", data.customer_id).eq("company_id", data.company_id).maybeSingle();
    if (customerError || !customer) throw new Error("Cliente não encontrado nesta empresa.");

    const { data: numRow, error: numErr } = await supabase.rpc("next_quote_number", {
      _company: data.company_id,
    });
    if (numErr) throw new Error("Não foi possível gerar o número do orçamento.");
    const number = Number(numRow);

    const subtotal = data.items.reduce((sum, item) => sum + item.quantity * item.price, 0);
    const total = Math.max(0, subtotal - data.discount);

    const { data: rules, error: rulesError } = await supabase
      .from("payment_rules")
      .select("min_installment_value, max_term_days, single_payment_max_days")
      .eq("company_id", data.company_id)
      .maybeSingle();
    if (rulesError) throw new Error("Não foi possível validar as condições de pagamento.");
    const payErr = validatePayment(rules, { total, installments: data.installments, interval_days: data.interval_days });
    if (payErr) throw new Error(payErr);


    const { data: quote, error: qErr } = await supabase
      .from("quotes")
      .insert({
        company_id: data.company_id,
        seller_id: userId,
        number,
        customer_id: data.customer_id,
        customer_name: customer.name,
        price_list_id: data.price_list_id ?? null,
        discount: data.discount,
        installments: data.installments,
        interval_days: data.interval_days,

        notes: data.notes ?? null,
        expected_delivery: data.expected_delivery ?? null,
        total,
        status: "DRAFT",
      })
      .select("id, number")
      .single();
    if (qErr) throw new Error(safeDatabaseMessage(qErr, "Não foi possível salvar o orçamento."));

    const requestedIds = Array.from(
      new Set(data.items.map((i) => i.product_id).filter((v): v is string => !!v))
    );
    let validIds = new Set<string>();
    if (requestedIds.length > 0) {
      const { data: existing } = await supabase
        .from("products")
        .select("id")
        .eq("company_id", data.company_id)
        .in("id", requestedIds);
      validIds = new Set(((existing as { id: string }[]) ?? []).map((p) => p.id));
    }

    const itemsPayload = data.items.map((i) => ({
      quote_id: quote.id,
      product_id: i.product_id && validIds.has(i.product_id) ? i.product_id : null,
      product_name: i.product_name,
      product_sku: i.product_sku ?? null,
      quantity: i.quantity,
      price: i.price,
    }));

    const { error: iErr } = await supabase.from("quote_items").insert(itemsPayload);
    if (iErr) {
      await supabase.from("quotes").delete().eq("id", quote.id).eq("company_id", data.company_id);
      throw new Error("Não foi possível salvar os itens do orçamento.");
    }

    return { id: quote.id, number: quote.number };
  });
