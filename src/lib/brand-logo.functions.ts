import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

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

const saveLogoSchema = z.object({
  companyId: z.string().uuid(),
  brandName: z.string().trim().min(1).max(200),
  existingLogoId: z.string().uuid().optional(),
  logoPath: z.string().min(1).max(500),
  previousLogoUrl: z.string().max(2000).optional(),
});

export const saveBrandLogo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, middlewares }) => {
    const parsed = saveLogoSchema.safeParse(data);
    if (!parsed.success) {
      console.error("[saveBrandLogo] Entrada inválida:", parsed.error.flatten());
      throw new Error("Os dados da marca estão incompletos ou inválidos.");
    }

    const input = parsed.data;
    if (!input.logoPath.startsWith(`${input.companyId}/`) || input.logoPath.includes("..")) {
      throw new Error("O caminho da logo é inválido.");
    }

    const auth = middlewares?.get("requireSupabaseAuth") as { user?: { id?: string } } | undefined;
    const userId = auth?.user?.id ?? null;

    let existingId: string | null = input.existingLogoId ?? null;
    let existingUrl: string | null = input.previousLogoUrl ?? null;

    if (existingId) {
      const { data: existing, error: lookupError } = await supabaseAdmin
        .from("brand_logos")
        .select("id, company_id, logo_url")
        .eq("id", existingId)
        .eq("company_id", input.companyId)
        .maybeSingle();

      if (lookupError) throw new Error(lookupError.message);
      if (!existing) throw new Error("A logo que está sendo atualizada não foi encontrada.");
      existingUrl = existing.logo_url;
    } else {
      const { data: existing, error: lookupError } = await supabaseAdmin
        .from("brand_logos")
        .select("id, logo_url")
        .eq("company_id", input.companyId)
        .eq("brand_name", input.brandName)
        .maybeSingle();

      if (lookupError) throw new Error(lookupError.message);
      existingId = existing?.id ?? null;
      existingUrl = existing?.logo_url ?? null;
    }

    const { data: publicFile, error: urlError } = supabaseAdmin.storage
      .from(BUCKET)
      .getPublicUrl(input.logoPath);

    if (urlError) throw new Error(urlError.message);
    const publicUrl = publicFile?.publicUrl;
    if (!publicUrl) throw new Error("Não foi possível montar a URL pública da logo.");

    const upsertData: Record<string, unknown> = {
      company_id: input.companyId,
      brand_name: input.brandName,
      logo_url: publicUrl,
      updated_at: new Date().toISOString(),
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

    if (upsertError) throw new Error(upsertError.message);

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
  .handler(async ({ data }) => {
    const { data: logo, error: lookupError } = await supabaseAdmin
      .from("brand_logos")
      .select("id, company_id, logo_url")
      .eq("id", data.logoId)
      .maybeSingle();

    if (lookupError) throw new Error(lookupError.message);

    const { error: deleteError } = await supabaseAdmin
      .from("brand_logos")
      .delete()
      .eq("id", data.logoId);
    if (deleteError) throw new Error(deleteError.message);

    const path = data.logoUrl ? extractStoragePath(data.logoUrl) : null;
    if (path) await supabaseAdmin.storage.from(BUCKET).remove([path]);

    return { ok: true, companyId: logo?.company_id };
  });
