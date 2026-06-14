import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const BUCKET = "product-images";
const PUBLIC_MARK = `/storage/v1/object/public/${BUCKET}/`;

function extractStoragePath(url: string | null | undefined): string | null {
  if (!url) return null;
  const i = url.indexOf(PUBLIC_MARK);
  if (i === -1) return null;
  return url.substring(i + PUBLIC_MARK.length);
}

const uploadSchema = z.object({
  productId: z.string().uuid(),
  filename: z.string().min(1).max(120),
  contentType: z.string().min(1),
  dataBase64: z.string().min(1),
});

export const uploadProductImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => uploadSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: product, error: prodErr } = await context.supabase
      .from("products")
      .select("id, company_id, image_url")
      .eq("id", data.productId)
      .maybeSingle();
    if (prodErr) throw new Error(prodErr.message);
    if (!product) throw new Error("Produto não encontrado.");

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

    const ext = (data.filename.split(".").pop() || "jpg").toLowerCase();
    const safeExt = ["jpg", "jpeg", "png", "webp"].includes(ext) ? ext : "jpg";
    const path = `${product.company_id}/${product.id}-${Date.now()}.${safeExt}`;
    const buffer = Buffer.from(data.dataBase64, "base64");

    const { error: upErr } = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(path, buffer, { contentType: data.contentType, upsert: true });
    if (upErr) throw new Error(upErr.message);

    const { data: pub } = supabaseAdmin.storage.from(BUCKET).getPublicUrl(path);

    const { error: updErr } = await supabaseAdmin
      .from("products")
      .update({ image_url: pub.publicUrl })
      .eq("id", product.id);
    if (updErr) throw new Error(updErr.message);

    // Best-effort: delete previous storage object
    const oldPath = extractStoragePath(product.image_url);
    if (oldPath && oldPath !== path) {
      await supabaseAdmin.storage.from(BUCKET).remove([oldPath]);
    }

    return { url: pub.publicUrl };
  });

const removeSchema = z.object({ productId: z.string().uuid() });

export const removeProductImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => removeSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: product, error: prodErr } = await context.supabase
      .from("products")
      .select("id, image_url")
      .eq("id", data.productId)
      .maybeSingle();
    if (prodErr) throw new Error(prodErr.message);
    if (!product) throw new Error("Produto não encontrado.");

    const path = extractStoragePath(product.image_url);
    if (path) {
      await supabaseAdmin.storage.from(BUCKET).remove([path]);
    }

    const { error: updErr } = await supabaseAdmin
      .from("products")
      .update({ image_url: null })
      .eq("id", product.id);
    if (updErr) throw new Error(updErr.message);

    return { ok: true };
  });
