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


type AuthCtx = { supabase: import("@supabase/supabase-js").SupabaseClient; userId: string };

/** Confirma, com o cliente do próprio usuário (RLS), que ele pertence à empresa. */
async function requireCompanyAccess(ctx: AuthCtx, companyId: string, manage: boolean) {
  const { data, error } = await ctx.supabase
    .from("memberships")
    .select("role, is_manager")
    .eq("user_id", ctx.userId)
    .eq("company_id", companyId)
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (error) throw new Error("Não foi possível verificar seu acesso.");
  if (!data) throw new Error("Acesso negado.");
  if (manage && data.role !== "OWNER" && !data.is_manager) throw new Error("Acesso negado.");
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
    console.log("[uploadProductImage] Iniciando upload para productId:", data.productId);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Usa supabaseAdmin para evitar bloqueios de RLS no servidor
    const { data: product, error: prodErr } = await supabaseAdmin
      .from("products")
      .select("id, company_id, image_url, name")
      .eq("id", data.productId)
      .maybeSingle();
    console.log("[uploadProductImage] Produto buscado:", product, "Erro:", prodErr);

    if (prodErr) throw new Error(prodErr.message);
    if (!product) throw new Error("Produto não encontrado.");
    await requireCompanyAccess(context as unknown as AuthCtx, product.company_id, false);

    // Verificar/criar bucket
    const { data: bucket, error: bucketErr } = await supabaseAdmin.storage.getBucket(BUCKET);
    console.log("[uploadProductImage] Bucket:", bucket, "Erro:", bucketErr);

    if (!bucket) {
      const { error: createErr } = await supabaseAdmin.storage.createBucket(BUCKET, {
        public: true,
        fileSizeLimit: 5 * 1024 * 1024,
        allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
      });
      console.log("[uploadProductImage] Bucket criado:", createErr);

      if (createErr && !createErr.message.toLowerCase().includes("already")) {
        throw new Error(createErr.message);
      }
    }

    const ext = (data.filename.split(".").pop() || "jpg").toLowerCase();
    const safeExt = ["jpg", "jpeg", "png", "webp"].includes(ext) ? ext : "jpg";
    const path = `${product.company_id}/${product.id}-${Date.now()}.${safeExt}`;
    console.log("[uploadProductImage] Path:", path);

    const buffer = Buffer.from(data.dataBase64, "base64");
    console.log("[uploadProductImage] Buffer size:", buffer.length);

    const { error: upErr } = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(path, buffer, { contentType: data.contentType, upsert: true, cacheControl: "31536000" });
    console.log("[uploadProductImage] Upload erro:", upErr);

    if (upErr) throw new Error(upErr.message);

    const { data: pub } = supabaseAdmin.storage.from(BUCKET).getPublicUrl(path);
    console.log("[uploadProductImage] PublicUrl result:", pub);

    const publicUrl = pub?.publicUrl ?? null;
    console.log("[uploadProductImage] URL pública:", publicUrl);

    if (!publicUrl) throw new Error("Não foi possível obter URL pública do arquivo.");

    const { error: updErr } = await supabaseAdmin
      .from("products")
      .update({ image_url: publicUrl })
      .eq("id", product.id);
    console.log("[uploadProductImage] Update erro:", updErr);

    if (updErr) throw new Error(updErr.message);

    // Best-effort: delete previous storage object
    const oldPath = extractStoragePath(product.image_url);
    if (oldPath && oldPath !== path) {
      console.log("[uploadProductImage] Removendo arquivo antigo:", oldPath);
      await supabaseAdmin.storage.from(BUCKET).remove([oldPath]);
    }

    // Audit log - registro de upload de imagem
    try {
      const userId = (context as { userId?: string }).userId ?? null;
      let userName = "Usuário";
      if (userId) {
        const { data: prof } = await supabaseAdmin
          .from("profiles")
          .select("name, email")
          .eq("id", userId)
          .maybeSingle();
        userName = prof?.name || prof?.email || "Usuário";
      }
      await supabaseAdmin.from("audit_log").insert({
        company_id: product.company_id,
        user_id: userId,
        user_name: userName,
        action: "product.image.upload",
        entity_type: "product",
        entity_id: product.id,
        entity_name: (product as { name?: string | null }).name ?? "Produto",
        metadata: { image_url: publicUrl },
      });
    } catch (auditErr) {
      console.error("[uploadProductImage] Falha ao registrar audit_log:", auditErr);
    }

    console.log("[uploadProductImage] SUCESSO - URL:", publicUrl);
    return { url: publicUrl };
  });

const removeSchema = z.object({ productId: z.string().uuid() });

export const removeProductImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => removeSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: product, error: prodErr } = await context.supabase
      .from("products")
      .select("id, company_id, image_url")
      .eq("id", data.productId)
      .maybeSingle();
    if (prodErr) throw new Error(prodErr.message);
    if (!product) throw new Error("Produto não encontrado.");
    await requireCompanyAccess(context as unknown as AuthCtx, product.company_id, true);

    const path = extractStoragePath(product.image_url);
    if (path) {
      await supabaseAdmin.storage.from(BUCKET).remove([path]);
    }

    const { error: updErr } = await supabaseAdmin
      .from("products")
      .update({ image_url: null })
      .eq("id", product.id)
      .eq("company_id", product.company_id);
    if (updErr) throw new Error(updErr.message);

    return { ok: true };
  });
