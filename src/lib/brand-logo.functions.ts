import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { safeDatabaseMessage } from "@/lib/quote-security";

const BUCKET = "brand-logos";

function extractStoragePath(url: string | null | undefined): string | null {
  if (!url) return null;

  const markers = [
    `/storage/v2/object/public/${BUCKET}/`,
    `/storage/v1/object/public/${BUCKET}/`,
    `/storage/object/public/${BUCKET}/`,
  ];

  for (const marker of markers) {
    const index = url.indexOf(marker);
    if (index !== -1) return url.substring(index + marker.length).split("?")[0];
  }

  return null;
}


/** Só donos ativos da empresa podem gerenciar logos de marcas. */
async function requireOwner(ctx: { supabase: import("@supabase/supabase-js").SupabaseClient; userId: string }, companyId: string) {
  const { data, error } = await ctx.supabase
    .from("memberships")
    .select("id")
    .eq("user_id", ctx.userId)
    .eq("company_id", companyId)
    .eq("status", "ACTIVE")
    .eq("role", "OWNER")
    .maybeSingle();
  if (error) throw new Error("Não foi possível verificar seu acesso.");
  if (!data) throw new Error("Acesso negado.");
}

const saveLogoSchema = z.object({
  companyId: z.string().uuid(),
  brandName: z.string().trim().min(1).max(200),
  existingLogoId: z.string().uuid().optional(),
  logoPath: z.string().min(1).max(500),
  previousLogoUrl: z.string().max(2000).optional(),
  hiddenFromStore: z.boolean().optional(),
});

export const saveBrandLogo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => saveLogoSchema.parse(data))
  .handler(async ({ data, context }) => {
    const input = data;
    const supabaseAdmin = context.supabase;
    if (!input.logoPath.startsWith(`${input.companyId}/`) || input.logoPath.includes("..")) {
      throw new Error("O caminho da logo é inválido.");
    }
    await requireOwner(context as never, input.companyId);

    const userId = (context as { userId?: string } | undefined)?.userId ?? null;

    let existingId: string | null = input.existingLogoId ?? null;
    let existingUrl: string | null = input.previousLogoUrl ?? null;

    if (existingId) {
      const { data: existing, error: lookupError } = await supabaseAdmin
        .from("brand_logos")
        .select("id, company_id, logo_url")
        .eq("id", existingId)
        .eq("company_id", input.companyId)
        .maybeSingle();

      if (lookupError) throw new Error("Não foi possível verificar a logo.");
      if (!existing) throw new Error("A logo que está sendo atualizada não foi encontrada.");
      existingUrl = existing.logo_url;
    } else {
      const { data: existing, error: lookupError } = await supabaseAdmin
        .from("brand_logos")
        .select("id, logo_url")
        .eq("company_id", input.companyId)
        .eq("brand_name", input.brandName)
        .maybeSingle();

      if (lookupError) throw new Error("Não foi possível verificar a logo.");
      existingId = existing?.id ?? null;
      existingUrl = existing?.logo_url ?? null;
    }

    const { data: publicFile } = supabaseAdmin.storage
      .from(BUCKET)
      .getPublicUrl(input.logoPath);
    const publicUrl = publicFile?.publicUrl;
    if (!publicUrl) throw new Error("Não foi possível montar a URL pública da logo.");

    const upsertData: import("@/integrations/supabase/types").Database["public"]["Tables"]["brand_logos"]["Insert"] = {
      company_id: input.companyId,
      brand_name: input.brandName,
      logo_url: publicUrl,
      updated_at: new Date().toISOString(),
      hidden_from_store: input.hiddenFromStore ?? false,
    };

    if (existingId) {
      upsertData.id = existingId;
    } else {
      upsertData.created_at = new Date().toISOString();
      if (userId) upsertData.created_by = userId;
    }

    const { error: upsertError } = await supabaseAdmin
      .from("brand_logos")
      .upsert(upsertData, { onConflict: "id" });

    if (upsertError) throw new Error(safeDatabaseMessage(upsertError, "Não foi possível salvar a logo."));

    if (existingUrl && existingUrl !== publicUrl) {
      const oldPath = extractStoragePath(existingUrl);
      if (oldPath && oldPath !== input.logoPath) {
        await supabaseAdmin.storage.from(BUCKET).remove([oldPath]);
      }
    }

    return { publicUrl, path: input.logoPath };
  });

const deleteLogoSchema = z.object({
  logoId: z.string().uuid(),
  logoUrl: z.string().optional(),
});

export const deleteBrandLogo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => deleteLogoSchema.parse(data))
  .handler(async ({ data, context }) => {
    const supabaseAdmin = context.supabase;
    const { data: logo, error: lookupError } = await supabaseAdmin
      .from("brand_logos")
      .select("id, company_id, logo_url")
      .eq("id", data.logoId)
      .maybeSingle();

    if (lookupError) throw new Error(lookupError.message);
    if (!logo) throw new Error("Logo não encontrada.");
    await requireOwner(context as never, logo.company_id);

    const { error: deleteError } = await supabaseAdmin
      .from("brand_logos")
      .delete()
      .eq("id", data.logoId)
      .eq("company_id", logo.company_id);
    if (deleteError) throw new Error(deleteError.message);

    // Remove apenas o arquivo da própria logo, nunca um caminho enviado pelo navegador.
    const path = extractStoragePath(logo.logo_url);
    if (path) await supabaseAdmin.storage.from(BUCKET).remove([path]);

    return { ok: true, companyId: logo?.company_id };
  });
