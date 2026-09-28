import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const BUCKET = "brand-logos";
const PUBLIC_MARK = `/storage/v2/object/public/${BUCKET}/`;

function extractStoragePath(url: string | null | undefined): string | null {
  if (!url) return null;

  // URLs públicas do Supabase podem usar a versão v1 ou v2 do endpoint.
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
  .handler(async ({ data, middlewares }) => {
    // Validação inline para evitar bugs de serialização do inputValidator
    const parsed = saveLogoSchema.safeParse(data);
    if (!parsed.success) {
      console.error("[saveBrandLogo] input validation error:", parsed.error.format(), "received:", JSON.stringify(data));
      return Response.json({ error: "Dados inválidos", details: parsed.error.format() }, { status: 400 });
    }
    const input = parsed.data;

    const auth = middlewares?.get("requireSupabaseAuth");
    const userId = (auth as any)?.user?.id ?? null;

    // Garante que o bucket existe
    const { data: bucket } = await supabaseAdmin.storage.getBucket(BUCKET);
    if (!bucket) {
      const { error: createErr } = await supabaseAdmin.storage.createBucket(BUCKET, {
        public: true,
        fileSizeLimit: 5 * 1024 * 1024,
        allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
      });
      if (createErr && !createErr.message.toLowerCase().includes("already")) {
        return Response.json({ error: createErr.message }, { status: 500 });
      }
    }

    // Busca o logo existente para remover arquivo antigo
    let existingId: string | null = input.existingLogoId ?? null;
    let existingUrl: string | null = null;
    if (!existingId) {
      const { data: existing } = await supabaseAdmin
        .from("brand_logos")
        .select("id, logo_url")
        .eq("company_id", input.companyId)
        .eq("brand_name", input.brandName)
        .maybeSingle();
      existingId = existing?.id ?? null;
      existingUrl = existing?.logo_url ?? null;
    }

    // Remove arquivo anterior se existir
    if (existingUrl) {
      const oldPath = extractStoragePath(existingUrl);
      if (oldPath) await supabaseAdmin.storage.from(BUCKET).remove([oldPath]);
    }

    // Faz upload do arquivo
    const ext = (input.filename.split(".").pop() || "jpg").toLowerCase();
    const safeExt = ["jpg", "jpeg", "png", "webp"].includes(ext) ? ext : "jpg";
    const idPart = existingId ?? "new";
    const path = `${input.companyId}/${idPart}-${Date.now()}.${safeExt}`;

    let buffer: Buffer;
    try {
      buffer = Buffer.from(input.dataBase64, "base64");
    } catch {
      return Response.json({ error: "Dados da imagem inválidos (base64 mal formatado)" }, { status: 400 });
    }

    const { error: upErr } = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(path, buffer, { contentType: input.contentType, upsert: true });
    if (upErr) {
      console.error("[saveBrandLogo] upload error:", upErr);
      return Response.json({ error: upErr.message }, { status: 500 });
    }

    const { data: pub } = supabaseAdmin.storage.from(BUCKET).getPublicUrl(path);
    const publicUrl = (pub?.publicUrl ?? (pub as any)?.publicURL) as string | null;
    if (!publicUrl) {
      console.error("[saveBrandLogo] getPublicUrl returned null for path:", path);
      return Response.json({ error: "Não foi possível obter URL pública do arquivo." }, { status: 500 });
    }

    // Prepara dados para upsert — inclui id quando existente para fazer UPDATE, não INSERT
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

    // Upsert no banco
    const { error: upsertErr } = await supabaseAdmin
      .from("brand_logos")
      .upsert(upsertData, { onConflict: "id" });
    if (upsertErr) {
      console.error("[saveBrandLogo] upsert error:", upsertErr);
      return Response.json({ error: upsertErr.message }, { status: 500 });
    }

    return Response.json({ publicUrl, path });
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
