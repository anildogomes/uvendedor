import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const BUCKET = "brand-logos";
const PUBLIC_MARK = `/storage/v2/object/public/${BUCKET}/`;

function extractStoragePath(url: string | null | undefined): string | null {
  if (!url) return null;
  const i = url.indexOf(PUBLIC_MARK);
  if (i === -1) return null;
  return url.substring(i + PUBLIC_MARK.length);
}

const saveLogoSchema = z.object({
  companyId: z.string().uuid(),
  brandName: z.string().min(1).max(200),
  existingLogoId: z.string().uuid().optional(),
  dataBase64: z.string().min(1),
  filename: z.string().min(1).max(120),
  contentType: z.string().min(1),
});

/**
 * Server function que faz upload E upsert no banco em uma única operação.
 * Usa supabaseAdmin para bypass de RLS.
 */
export const saveBrandLogo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => saveLogoSchema.parse(d))
  .handler(async ({ data }) => {
    // Garante que o bucket existe
    const { data: bucket } = await supabaseAdmin.storage.getBucket(BUCKET);
    if (!bucket) {
      const { error: createErr } = await supabaseAdmin.storage.createBucket(BUCKET, {
        public: true,
        fileSizeLimit: 5 * 1024 * 1024,
        allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
      });
      if (createErr && !createErr.message.toLowerCase().includes("already")) {
        throw new Error(createErr.message);
      }
    }

    // Remove arquivo anterior se existir
    if (data.existingLogoId) {
      const { data: old } = await supabaseAdmin
        .from("brand_logos")
        .select("logo_url")
        .eq("id", data.existingLogoId)
        .maybeSingle();
      if (old?.logo_url) {
        const oldPath = extractStoragePath(old.logo_url);
        if (oldPath) await supabaseAdmin.storage.from(BUCKET).remove([oldPath]);
      }
    }

    // Faz upload do arquivo
    const ext = (data.filename.split(".").pop() || "jpg").toLowerCase();
    const safeExt = ["jpg", "jpeg", "png", "webp"].includes(ext) ? ext : "jpg";
    const idPart = data.existingLogoId ?? "new";
    const path = `${data.companyId}/${idPart}-${Date.now()}.${safeExt}`;

    const buffer = Buffer.from(data.dataBase64, "base64");
    const { error: upErr } = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(path, buffer, { contentType: data.contentType, upsert: true });
    if (upErr) throw new Error(upErr.message);

    const { data: pub } = supabaseAdmin.storage.from(BUCKET).getPublicUrl(path);
    const publicUrl = (pub?.publicUrl ?? pub?.publicURL) as string | null;
    if (!publicUrl) throw new Error("Não foi possível obter URL pública do arquivo.");

    // Upsert no banco
    const { error: upsertErr } = await supabaseAdmin
      .from("brand_logos")
      .upsert(
        {
          company_id: data.companyId,
          brand_name: data.brandName,
          logo_url: publicUrl,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "company_id,brand_name" },
      );
    if (upsertErr) throw new Error(upsertErr.message);

    return { publicUrl, path };
  });

const deleteLogoSchema = z.object({
  logoId: z.string().uuid(),
  logoUrl: z.string().optional(),
});

export const deleteBrandLogo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => deleteLogoSchema.parse(d))
  .handler(async ({ data }) => {
    if (data.logoUrl) {
      const path = extractStoragePath(data.logoUrl);
      if (path) await supabaseAdmin.storage.from(BUCKET).remove([path]);
    }
    const { error } = await supabaseAdmin
      .from("brand_logos")
      .delete()
      .eq("id", data.logoId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
