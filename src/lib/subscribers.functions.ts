import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Gestão de assinantes — exclusivo do administrador do SaaS (profiles.role = 'admin'). */

export const PLANS = ["free", "premium", "special", "vip", "supreme", "vitalicio"] as const;

type AuthCtx = {
  supabase: { rpc: (fn: "has_role", args: { _user_id: string; _role: "admin" }) => PromiseLike<{ data: unknown }> };
  userId: string;
};

async function assertAdmin(context: unknown) {
  const ctx = context as AuthCtx;
  const { data } = await ctx.supabase.rpc("has_role", { _user_id: ctx.userId, _role: "admin" });
  if (!data) throw new Error("Apenas o administrador do sistema pode gerenciar assinantes.");
}

export const listSubscribers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [c, m] = await Promise.all([
      supabaseAdmin.from("companies").select("id, name, slug, whatsapp_number, created_at, plan, access_blocked").order("created_at", { ascending: false }),
      supabaseAdmin.from("memberships").select("id, company_id, role, status").eq("status", "ACTIVE"),
    ]);
    if (c.error) throw new Error(c.error.message);
    return { companies: c.data ?? [], memberships: m.data ?? [] };
  });

export const updateSubscriber = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({
      companyId: z.string().uuid(),
      plan: z.enum(PLANS).optional(),
      accessBlocked: z.boolean().optional(),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const patch: { plan?: string; access_blocked?: boolean } = {};
    if (data.plan) patch.plan = data.plan;
    if (data.accessBlocked !== undefined) patch.access_blocked = data.accessBlocked;
    const { error } = await supabaseAdmin.from("companies").update(patch).eq("id", data.companyId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Exclui a empresa e todos os dados vinculados. Usuários continuam existindo (podem ter outras empresas). */
export const deleteSubscriber = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ companyId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const id = data.companyId;

    // Itens filhos primeiro
    const { data: quotes } = await supabaseAdmin.from("quotes").select("id").eq("company_id", id);
    const qIds = (quotes ?? []).map((q) => q.id);
    for (let i = 0; i < qIds.length; i += 500) {
      await supabaseAdmin.from("quote_items").delete().in("quote_id", qIds.slice(i, i + 500));
    }
    const { data: orders } = await supabaseAdmin.from("orders").select("id").eq("company_id", id);
    const oIds = (orders ?? []).map((o) => o.id);
    for (let i = 0; i < oIds.length; i += 500) {
      await supabaseAdmin.from("order_items").delete().in("order_id", oIds.slice(i, i + 500));
    }
    const { data: mems } = await supabaseAdmin.from("memberships").select("id").eq("company_id", id);
    const mIds = (mems ?? []).map((m) => m.id);
    if (mIds.length) await supabaseAdmin.from("member_permissions").delete().in("membership_id", mIds);

    // Desvincula produtos revendidos por outras empresas
    const { data: prods } = await supabaseAdmin.from("products").select("id").eq("company_id", id);
    const pIds = (prods ?? []).map((p) => p.id);
    for (let i = 0; i < pIds.length; i += 500) {
      await supabaseAdmin.from("products").update({ source_product_id: null }).in("source_product_id", pIds.slice(i, i + 500));
    }

    const tables = [
      "catalog_restore_log", "catalog_snapshots", "service_interactions", "customer_contacts",
      "orders", "quotes", "product_demands", "product_conversions", "product_audit_log",
      "storefront_sections", "brand_logos", "product_categories", "products", "customers",
      "price_lists", "payment_rules", "goals", "sales_metrics", "suppliers", "invites",
      "memberships", "audit_log",
    ] as const;
    for (const t of tables) {
      const { error } = await supabaseAdmin.from(t).delete().eq("company_id", id);
      if (error) console.error(`[deleteSubscriber] ${t}:`, error.message);
    }
    await supabaseAdmin.from("profiles").update({ company_id: null }).eq("company_id", id);

    const { error } = await supabaseAdmin.from("companies").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
