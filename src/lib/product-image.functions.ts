import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const BUCKET = "product-images";
const PUBLIC_MARK = `/storage/v1/object/public/${BUCKET}/`;
const CACHE_CONTROL = "31536000";

function extractStoragePath(url: string | null | undefined): string | null {
  if (!url) return null;
  const i = url.indexOf(PUBLIC_MARK);
  if (i === -1) return null;
  return url.substring(i + PUBLIC_MARK.length);
}

type AuthCtx = { supabase: import("@supabase/supabase-js").SupabaseClient; userId: string };

/**
 * Confirma, com o cliente do próprio usuário (RLS), que ele pertence à empresa.
 * - manage=true: exige proprietário/gerente.
 * - permissionKey: membros comuns precisam dessa permissão liberada pelo proprietário.
 */
async function requireCompanyAccess(
  ctx: AuthCtx,
  companyId: string,
  manage: boolean,
  permissionKey?: string,
) {
  const { data, error } = await ctx.supabase
    .from("memberships")
    .select("id, role, is_manager")
    .eq("user_id", ctx.userId)
    .eq("company_id", companyId)
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (error) throw new Error("Não foi possível verificar seu acesso.");
  if (!data) throw new Error("Acesso negado.");
  const isManager = data.role === "OWNER" || Boolean(data.is_manager);
  if (isManager) return;
  if (manage) throw new Error("Acesso negado.");
  if (permissionKey) {
    const { data: perm, error: permError } = await ctx.supabase
      .from("member_permissions")
      .select("allowed")
      .eq("membership_id", data.id)
      .eq("permission_key", permissionKey)
      .maybeSingle();
    if (permError) throw new Error("Não foi possível verificar sua permissão.");
    if (!perm?.allowed) throw new Error("Você não tem permissão para adicionar imagens nos produtos.");
  }
}

const uploadSchema = z.object({
  productId: z.string().uuid(),
  filename: z.string().min(1).max(120),
  contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  dataBase64: z.string().min(1),
  thumbnailDataBase64: z.string().min(1).optional(),
  thumbnailContentType: z.literal("image/webp").optional(),
}).superRefine((value, ctx) => {
  if (Boolean(value.thumbnailDataBase64) !== Boolean(value.thumbnailContentType)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "A miniatura e seu tipo de conteúdo devem ser enviados juntos.",
      path: ["thumbnailDataBase64"],
    });
  }
});

function safeImageExtension(filename: string, contentType: string): string {
  const fromType = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
  const fromName = filename.split(".").pop()?.toLowerCase();
  return fromName && ["jpg", "jpeg", "png", "webp"].includes(fromName) ? fromName : fromType;
}

export const uploadProductImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => uploadSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: product, error: prodErr } = await supabaseAdmin
      .from("products")
      .select("id, company_id, image_url, image_thumbnail_url, name")
      .eq("id", data.productId)
      .maybeSingle();

    if (prodErr) throw new Error(prodErr.message);
    if (!product) throw new Error("Produto não encontrado.");
    await requireCompanyAccess(context as unknown as AuthCtx, product.company_id, false, "add_product_images");

    // Valida o tipo e o tamanho real dos bytes antes de criar/escrever arquivos.
    const { decodeProductImageBase64 } = await import("@/lib/product-image-validation.server");
    const originalBuffer = decodeProductImageBase64(data.dataBase64, data.contentType);
    const thumbnailBuffer = data.thumbnailDataBase64
      ? decodeProductImageBase64(data.thumbnailDataBase64, "image/webp")
      : null;

    const { data: bucket, error: bucketErr } = await supabaseAdmin.storage.getBucket(BUCKET);
    if (bucketErr) throw new Error(bucketErr.message);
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

    const version = `${Date.now()}-${crypto.randomUUID()}`;
    const originalPath = `${product.company_id}/${product.id}/${version}/original.${safeImageExtension(data.filename, data.contentType)}`;

    const { error: originalUploadError } = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(originalPath, originalBuffer, {
        contentType: data.contentType,
        upsert: false,
        cacheControl: CACHE_CONTROL,
      });
    if (originalUploadError) throw new Error(originalUploadError.message);

    const { data: originalPublic } = supabaseAdmin.storage.from(BUCKET).getPublicUrl(originalPath);
    const originalUrl = originalPublic?.publicUrl ?? null;
    if (!originalUrl) throw new Error("Não foi possível obter a URL pública da imagem original.");

    let thumbnailUrl: string | null = null;
    if (data.thumbnailDataBase64 && data.thumbnailContentType && thumbnailBuffer) {
      const thumbnailPath = `${product.company_id}/${product.id}/${version}/thumbnail.webp`;
      const { error: thumbnailUploadError } = await supabaseAdmin.storage
        .from(BUCKET)
        .upload(thumbnailPath, thumbnailBuffer, {
          contentType: data.thumbnailContentType,
          upsert: false,
          cacheControl: CACHE_CONTROL,
        });
      if (thumbnailUploadError) {
        await supabaseAdmin.storage.from(BUCKET).remove([originalPath]);
        throw new Error(thumbnailUploadError.message);
      }
      const { data: thumbnailPublic } = supabaseAdmin.storage.from(BUCKET).getPublicUrl(thumbnailPath);
      thumbnailUrl = thumbnailPublic?.publicUrl ?? null;
      if (!thumbnailUrl) {
        await supabaseAdmin.storage.from(BUCKET).remove([originalPath]);
        throw new Error("Não foi possível obter a URL pública da miniatura.");
      }
    }

    const changes: { image_url: string; image_thumbnail_url: string | null } = { image_url: originalUrl, image_thumbnail_url: thumbnailUrl };


    const { error: updateError } = await supabaseAdmin
      .from("products")
      .update(changes)
      .eq("id", product.id)
      .eq("company_id", product.company_id);
    if (updateError) {
      const paths = thumbnailUrl
        ? [originalPath, extractStoragePath(thumbnailUrl)].filter((path): path is string => Boolean(path))
        : [originalPath];
      await supabaseAdmin.storage.from(BUCKET).remove(paths);
      throw new Error(updateError.message);
    }

    // Os arquivos anteriores são deliberadamente preservados para permitir rollback e conversão controlada.
    try {
      const userId = (context as { userId?: string }).userId ?? null;
      let userName = "Usuário";
      if (userId) {
        const { data: profile } = await supabaseAdmin
          .from("profiles")
          .select("name, email")
          .eq("id", userId)
          .maybeSingle();
        userName = profile?.name || profile?.email || "Usuário";
      }
      await supabaseAdmin.from("audit_log").insert({
        company_id: product.company_id,
        user_id: userId,
        user_name: userName,
        action: "product.image.upload",
        entity_type: "product",
        entity_id: product.id,
        entity_name: product.name ?? "Produto",
        metadata: {
          image_url: originalUrl,
          image_thumbnail_url: thumbnailUrl,
          // Marca se o produto JÁ tinha imagem antes deste envio. O painel
          // "Quem está inserindo imagens" só contabiliza a primeira imagem do
          // produto; trocar a imagem de um produto que já tinha imagem não é
          // inserção e, portanto, não entra na contagem.
          had_previous_image: Boolean(product.image_url),
        },
      });
    } catch (auditError) {
      console.error("[uploadProductImage] Falha ao registrar audit_log:", auditError);
    }

    return { url: originalUrl, thumbnailUrl };
  });

const removeSchema = z.object({ productId: z.string().uuid() });

export const removeProductImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => removeSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: product, error: productError } = await context.supabase
      .from("products")
      .select("id, company_id, image_url, image_thumbnail_url")
      .eq("id", data.productId)
      .maybeSingle();
    if (productError) throw new Error(productError.message);
    if (!product) throw new Error("Produto não encontrado.");
    await requireCompanyAccess(context as unknown as AuthCtx, product.company_id, true);

    const paths = [extractStoragePath(product.image_url), extractStoragePath(product.image_thumbnail_url)]
      .filter((path): path is string => Boolean(path));
    void paths;

    const { error: updateError } = await context.supabase
      .from("products")
      .update({ image_url: null, image_thumbnail_url: null })
      .eq("id", product.id)
      .eq("company_id", product.company_id);
    if (updateError) throw new Error(updateError.message);

    // Limpeza best-effort após o banco já estar atualizado. Na dúvida, preserva o arquivo.
    const isReferenced = async (url: string): Promise<boolean> => {
      for (const col of ["image_url", "image_thumbnail_url"] as const) {
        const { count, error } = await supabaseAdmin
          .from("products")
          .select("id", { count: "exact", head: true })
          .eq(col, url)
          .neq("id", product.id);
        if (error || (count ?? 0) > 0) return true;
      }
      return false;
    };
    const toDelete: string[] = [];
    for (const url of [product.image_url, product.image_thumbnail_url]) {
      const p = extractStoragePath(url);
      if (!url || !p) continue;
      if (!p.startsWith(`${product.company_id}/`)) continue;
      // Miniaturas compartilhadas (/thumbs/) nunca são apagadas automaticamente.
      if (p.includes("/thumbs/")) continue;
      if (await isReferenced(url)) continue;
      toDelete.push(p);
    }
    if (toDelete.length > 0) {
      const { error: rmErr } = await supabaseAdmin.storage.from(BUCKET).remove(toDelete);
      if (rmErr) console.error("[removeProductImage] limpeza falhou:", rmErr.message);
    }
    return { ok: true };
  });
