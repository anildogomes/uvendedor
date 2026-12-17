import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export type StorePaymentRules = {
  min_installment_value: number;
  max_term_days: number;
  single_payment_max_days: number;
  max_interval_days: number;
};

/**
 * Condições de pagamento padrão cadastradas pela distribuidora no CRM
 * (Financeiro → Regras de Pagamento), expostas à loja virtual pelo slug.
 * Retorna apenas os três limites públicos — nunca dados internos da empresa.
 */
export const getStorePaymentRules = createServerFn({ method: "POST" })
  .inputValidator((value: unknown) => z.object({ slug: z.string().trim().min(1).max(120) }).parse(value))
  .handler(async ({ data }): Promise<StorePaymentRules | null> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: company, error: cErr } = await supabaseAdmin
      .from("companies")
      .select("id, store_enabled, access_blocked")
      .eq("slug", data.slug)
      .maybeSingle();
    if (cErr || !company || !company.store_enabled || company.access_blocked) return null;

    const { data: rules, error } = await supabaseAdmin
      .from("payment_rules")
      .select("min_installment_value, max_term_days, single_payment_max_days, max_interval_days")
      .eq("company_id", company.id)
      .maybeSingle();
    if (error || !rules) return null;

    return {
      min_installment_value: Number(rules.min_installment_value) || 0,
      max_term_days: Number(rules.max_term_days) || 0,
      single_payment_max_days: Number(rules.single_payment_max_days) || 0,
      max_interval_days: Number(rules.max_interval_days) || 0,
    };
  });
