import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { validatePayment } from "@/lib/payment-rules";

const itemSchema = z.object({
  product_id: z.string().uuid().nullable().optional(),
  product_name: z.string().min(1),
  product_sku: z.string().nullable().optional(),
  quantity: z.number().int().positive(),
  price: z.number().nonnegative(),
});

const updateSchema = z.object({
  id: z.string().uuid(),
  discount: z.number().nonnegative().default(0),
  installments: z.number().int().min(1).default(1),
  interval_days: z.number().int().min(0).default(30),

  notes: z.string().max(2000).nullable().optional(),
  expected_delivery: z.string().nullable().optional(),
  items: z.array(itemSchema).min(1),
});

export const updateQuote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => updateSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context;

    const { data: q, error: qe } = await supabase
      .from("quotes")
      .select("id, company_id, status, origin, buyer_customer_profile_id")
      .eq("id", data.id)
      .maybeSingle();
    if (qe) throw new Error(qe.message);
    if (!q) throw new Error("Orçamento não encontrado.");
    if (q.status === "CONVERTED") throw new Error("Orçamento já aprovado não pode ser editado.");
    // ETAPA 6: pedido B2B confirmado e imutavel (snapshot de compra preservado).
    if ((q.origin ?? "CRM") === "B2B" && q.buyer_customer_profile_id) {
      throw new Error(
        "Pedido B2B confirmado não pode ser editado: os valores e as condições comerciais foram congelados no momento da compra.",
      );
    }

    const subtotal = data.items.reduce((s, i) => s + i.quantity * i.price, 0);
    const total = Math.max(0, subtotal - data.discount);

    const { data: rules } = await supabase
      .from("payment_rules")
      .select("min_installment_value, max_term_days, single_payment_max_days")
      .eq("company_id", q.company_id)
      .maybeSingle();
    const payErr = validatePayment(rules, {
      total,
      installments: data.installments,
      interval_days: data.interval_days,
    });
    if (payErr) throw new Error(payErr);

    const { error: uErr } = await supabase
      .from("quotes")
      .update({
        discount: data.discount,
        installments: data.installments,
        interval_days: data.interval_days,

        notes: data.notes ?? null,
        expected_delivery: data.expected_delivery ?? null,
        total,
      })
      .eq("id", data.id);
    if (uErr) throw new Error(uErr.message);

    const { error: dErr } = await supabase.from("quote_items").delete().eq("quote_id", data.id);
    if (dErr) throw new Error(dErr.message);

    const requestedIds = Array.from(
      new Set(data.items.map((i) => i.product_id).filter((v): v is string => !!v)),
    );
    let validIds = new Set<string>();
    if (requestedIds.length > 0) {
      const { data: existing } = await supabase
        .from("products")
        .select("id")
        .eq("company_id", q.company_id)
        .in("id", requestedIds);
      validIds = new Set(((existing as { id: string }[]) ?? []).map((p) => p.id));
    }

    const payload = data.items.map((i) => ({
      quote_id: data.id,
      product_id: i.product_id && validIds.has(i.product_id) ? i.product_id : null,
      product_name: i.product_name,
      product_sku: i.product_sku ?? null,
      quantity: i.quantity,
      price: i.price,
    }));
    const { error: iErr } = await supabase.from("quote_items").insert(payload);
    if (iErr) throw new Error(iErr.message);

    return { id: data.id, total };
  });
