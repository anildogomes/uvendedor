import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const schema = z.object({
  productId: z.string().uuid(),
  filename: z.string().min(1).max(120),
  contentType: z.string().min(1),
  dataBase64: z.string().min(1),
});

export const uploadProductImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => schema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Verify product + user membership of its company
    const { data: product, error: prodErr } = await context.supabase
      .from("products")
      .select("id, company_id")
      .eq("id", data.productId)
      .maybeSingle();
    if (prodErr) throw new Error(prodErr.message);
    if (!product) throw new Error("Produto não encontrado.");

    // Ensure bucket exists (idempotent)
    const { data: bucket } = await supabaseAdmin.storage.getBucket("product-images");
    if (!bucket) {
      const { error: createErr } = await supabaseAdmin.storage.createBucket("product-images", {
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
      .from("product-images")
      .upload(path, buffer, { contentType: data.contentType, upsert: true });
    if (upErr) throw new Error(upErr.message);

    const { data: pub } = supabaseAdmin.storage.from("product-images").getPublicUrl(path);

    const { error: updErr } = await supabaseAdmin
      .from("products")
      .update({ image_url: pub.publicUrl })
      .eq("id", product.id);
    if (updErr) throw new Error(updErr.message);

    return { url: pub.publicUrl };
  });
