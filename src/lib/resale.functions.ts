import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Revenda de produtos entre empresas — exclusivo do administrador do SaaS
 * (profiles.role = 'admin'). Lê produtos de outras empresas com o cliente
 * privilegiado APÓS validar o papel do chamador.
 */

type AuthCtx = {
  supabase: { rpc: (fn: "has_role", args: { _user_id: string; _role: "admin" }) => PromiseLike<{ data: unknown }> };
  userId: string;
};

async function assertAdmin(context: unknown): Promise<string> {
  const ctx = context as AuthCtx;
  const { data } = await ctx.supabase.rpc("has_role", { _user_id: ctx.userId, _role: "admin" });
  if (!data) throw new Error("Apenas o administrador do sistema pode revender produtos.");
  return ctx.userId;
}

export const listResaleCompanies = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ excludeCompanyId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await supabaseAdmin
      .from("companies")
      .select("id, name, slug")
      .neq("id", data.excludeCompanyId)
      .order("name");
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

export const listResaleBrands = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ sourceCompanyId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { fetchAllRows } = await import("./fetch-all-rows");
    const rows = await fetchAllRows<{ brand: string | null }>(() =>
      supabaseAdmin
        .from("visible_products")
        .select("id, brand")
        .eq("company_id", data.sourceCompanyId)
        .eq("hidden", false)
        .not("brand", "is", null)
        .not("brand", "eq", ""),
    );
    return Array.from(
      new Set((rows ?? []).map((r: { brand: string | null }) => r.brand).filter((b): b is string => !!b && b.trim() !== "")),
    ).sort((a, b) => a.localeCompare(b));
  });

export const searchResaleProducts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        sourceCompanyId: z.string().uuid(),
        targetCompanyId: z.string().uuid(),
        query: z.string().max(200),
        onlyAvailable: z.boolean().default(false),
        brandFilter: z.string().max(200).nullish().default(null),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Mesma busca do dashboard: AND entre palavras, OR entre campos.
    let req = supabaseAdmin
      .from("visible_products")
      .select("id, name, sku, brand, category, price, stock, image_url")
      .eq("company_id", data.sourceCompanyId)
      .eq("hidden", false);
    if (data.onlyAvailable) req = req.gt("stock", 0);
    // Filtro por marca (mesmo padrão da loja virtual e do dashboard).
    if (data.brandFilter && data.brandFilter !== "__all") req = req.eq("brand", data.brandFilter);
    for (const tok of data.query.trim().split(/\s+/).filter(Boolean)) {
      const safe = tok.replace(/[,()%]/g, " ");
      req = req.or(
        `name.ilike.%${safe}%,sku.ilike.%${safe}%,brand.ilike.%${safe}%,category.ilike.%${safe}%,description.ilike.%${safe}%`,
      );
    }
    const { data: rows, error } = await req.order("name").limit(500);
    if (error) throw new Error(error.message);

    // Marca os que já estão na empresa de destino (ligados a este original).
    const validRows = (rows ?? []).filter((r): r is typeof r & { id: string; name: string; sku: string; price: number } =>
      r.id !== null && r.name !== null && r.sku !== null && r.price !== null);
    const ids = validRows.map((r) => r.id);
    let linked = new Set<string>();
    if (ids.length) {
      const { data: mine } = await supabaseAdmin
        .from("products")
        .select("source_product_id")
        .eq("company_id", data.targetCompanyId)
        .in("source_product_id", ids);
      linked = new Set((mine ?? []).map((m) => m.source_product_id as string));
    }
    return validRows.map((r) => ({ ...r, already: linked.has(r.id) }));
  });

export const importResaleProducts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        sourceCompanyId: z.string().uuid(),
        targetCompanyId: z.string().uuid(),
        productIds: z.array(z.string().uuid()).min(1).max(1000),
        marginPercent: z.number().min(0).max(95),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    if (data.sourceCompanyId === data.targetCompanyId) throw new Error("Escolha outra empresa de origem.");
    const ctx = context as { supabase: any; userId: string };

    // O admin precisa ser membro ativo da empresa de destino.
    const { data: isMember } = await ctx.supabase.rpc("is_member_of", { _company: data.targetCompanyId });
    if (!isMember) throw new Error("Você não faz parte da empresa de destino.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: src, error } = await supabaseAdmin
      .from("visible_products")
      .select("id, name, sku, brand, category, description, price, stock, image_url, internal_code")
      .eq("company_id", data.sourceCompanyId)
      .in("id", data.productIds);
    if (error) throw new Error(error.message);

    const factor = 1 - data.marginPercent / 100;
    const payload = (src ?? []).flatMap((p) => {
      if (!p.id || p.name === null || p.sku === null || p.price === null) return [];
      return [{
      company_id: data.targetCompanyId,
      source_product_id: p.id,
      resale_margin: data.marginPercent,
      name: p.name,
      sku: p.sku,
      brand: p.brand,
      internal_code: p.internal_code ?? "",
      category: p.category,
      description: p.description,
      stock: p.stock,
      image_url: p.image_url,
      cost_price: p.price,
      price: Math.round((Number(p.price) / factor) * 100) / 100,
      }];
    });

    let done = 0;
    for (let i = 0; i < payload.length; i += 200) {
      const chunk = payload.slice(i, i + 200);
      const { error: upErr } = await supabaseAdmin
        .from("products")
        .upsert(chunk, { onConflict: "company_id,sku,brand,internal_code" });
      if (upErr) throw new Error(upErr.message);
      done += chunk.length;
    }
    return { imported: done };
  });
