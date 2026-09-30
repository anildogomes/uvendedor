import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const BUCKET = "category-images";
const PUBLIC_MARK = `/storage/v1/object/public/${BUCKET}/`;

function extractStoragePath(url: string | null | undefined): string | null {
  if (!url) return null;
  const i = url.indexOf(PUBLIC_MARK);
  if (i === -1) return null;
  return url.substring(i + PUBLIC_MARK.length);
}

const uploadSchema = z.object({
  companyId: z.string().uuid(),
  file: z.instanceof(File),
});

export const uploadCategoryImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => uploadSchema.parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Verificar/criar bucket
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

    const ext = (data.file.name.split(".").pop() || "jpg").toLowerCase();
    const safeExt = ["jpg", "jpeg", "png", "webp"].includes(ext) ? ext : "jpg";
    const path = `${data.companyId}/${Date.now()}.${safeExt}`;

    const buffer = Buffer.from(await data.file.arrayBuffer());
    const { error: upErr } = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(path, buffer, { contentType: data.file.type, upsert: true });
    if (upErr) throw new Error(upErr.message);

    const { data: pub } = supabaseAdmin.storage.from(BUCKET).getPublicUrl(path);
    const publicUrl = pub?.publicUrl ?? null;
    if (!publicUrl) throw new Error("Não foi possível obter URL pública da imagem.");

    return publicUrl;
  });
