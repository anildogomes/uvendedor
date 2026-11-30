import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const BUCKET = "product-images";
const PUBLIC_MARK = `/storage/v1/object/public/${BUCKET}/`;
const MAX_THUMB_BYTES = 200 * 1024;

type AuthCtx = { supabase: import("@supabase/supabase-js").SupabaseClient; userId: string };
type AdminClient = (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"];

async function requireManager(ctx: AuthCtx, companyId: string) {
  const { data, error } = await ctx.supabase
    .from("memberships")
    .select("role, is_manager")
    .eq("user_id", ctx.userId)
    .eq("company_id", companyId)
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (error) throw new Error("Não foi possível verificar seu acesso.");
  if (!data) throw new Error("Acesso negado.");
  if (data.role !== "OWNER" && !data.is_manager) throw new Error("Acesso negado.");
}

/** Confere assinatura RIFF....WEBP e tamanho máximo. */
function isValidWebp(bytes: Uint8Array): boolean {
  if (bytes.length < 12 || bytes.length > MAX_THUMB_BYTES) return false;
  const tag = (i: number, n: number) => String.fromCharCode(...bytes.slice(i, i + n));
  return tag(0, 4) === "RIFF" && tag(8, 4) === "WEBP";
}

const companySchema = z.object({ companyId: z.string().uuid() });

export const getThumbnailStats = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => companySchema.parse(d))
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as AuthCtx;
    await requireManager(ctx, data.companyId);
    const base = () => ctx.supabase.from("products").select("id", { count: "exact", head: true }).eq("company_id", data.companyId);
    const [all, withImage, withThumb] = await Promise.all([
      base(),
      base().not("image_url", "is", null).neq("image_url", ""),
      base().not("image_thumbnail_url", "is", null).neq("image_thumbnail_url", ""),
    ]);
    const err = all.error ?? withImage.error ?? withThumb.error;
    if (err) throw new Error(err.message);
    return { total: all.count ?? 0, withImage: withImage.count ?? 0, withThumb: withThumb.count ?? 0 };
  });

/** Indicadores detalhados (produtos x URLs únicas). Somente leitura, paginado de 1000 em 1000. */
export const getThumbnailDetailedStats = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => companySchema.parse(d))
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as AuthCtx;
    await requireManager(ctx, data.companyId);
    const urls = new Map<string, { pending: boolean; bucket: boolean }>();
    let productsWithImage = 0, productsWithThumb = 0, pendingProducts = 0;
    for (let from = 0; ; from += 1000) {
      const { data: rows, error } = await ctx.supabase
        .from("products")
        .select("image_url, image_thumbnail_url")
        .eq("company_id", data.companyId)
        .not("image_url", "is", null)
        .neq("image_url", "")
        .order("id")
        .range(from, from + 999);
      if (error) throw new Error(error.message);
      for (const r of rows ?? []) {
        const url = r.image_url as string;
        const hasThumb = !!(r.image_thumbnail_url as string | null);
        const bucket = url.includes(PUBLIC_MARK);
        productsWithImage++;
        if (hasThumb) productsWithThumb++;
        const cur = urls.get(url) ?? { pending: false, bucket };
        if (!hasThumb && bucket) { cur.pending = true; pendingProducts++; }
        urls.set(url, cur);
      }
      if (!rows || rows.length < 1000) break;
    }
    let pendingUrls = 0;
    for (const v of urls.values()) if (v.pending) pendingUrls++;
    return {
      productsWithImage,
      uniqueUrls: urls.size,
      uniqueWithThumb: urls.size - pendingUrls,
      productsWithThumb,
      pendingUrls,
      pendingProducts,
    };
  });

export const listPendingThumbnails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    companySchema.extend({ afterId: z.string().uuid().nullable(), limit: z.number().int().min(1).max(300) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as AuthCtx;
    await requireManager(ctx, data.companyId);
    let q = ctx.supabase
      .from("products")
      .select("id, image_url")
      .eq("company_id", data.companyId)
      .not("image_url", "is", null)
      .ilike("image_url", `%${PUBLIC_MARK}%`)
      .is("image_thumbnail_url", null)
      .order("id")
      .limit(data.limit);
    if (data.afterId) q = q.gt("id", data.afterId);
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    return (rows ?? []) as { id: string; image_url: string }[];
  });

/**
 * Devolve até `limit` URLs únicas pendentes. O cursor só avança até a última
 * linha realmente consumida: linhas além do lote continuam disponíveis.
 */
export const listPendingThumbnailUrls = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    companySchema.extend({ afterId: z.string().uuid().nullable(), limit: z.number().int().min(1).max(50) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as AuthCtx;
    await requireManager(ctx, data.companyId);
    const PAGE = 500;
    const set = new Set<string>();
    let cursor = data.afterId;
    let exhausted = false;
    let full = false;
    for (let page = 0; page < 10 && !full && !exhausted; page++) {
      let q = ctx.supabase
        .from("products")
        .select("id, image_url")
        .eq("company_id", data.companyId)
        .not("image_url", "is", null)
        .ilike("image_url", `%${PUBLIC_MARK}%`)
        .is("image_thumbnail_url", null)
        .order("id")
        .limit(PAGE);
      if (cursor) q = q.gt("id", cursor);
      const { data: rows, error } = await q;
      if (error) throw new Error(error.message);
      const list = (rows ?? []) as { id: string; image_url: string }[];
      for (const r of list) {
        if (!set.has(r.image_url)) {
          if (set.size >= data.limit) { full = true; break; }
          set.add(r.image_url);
        }
        cursor = r.id;
      }
      if (!full && list.length < PAGE) exhausted = true;
    }
    return { urls: Array.from(set), cursor, exhausted };
  });

const failureTable = (ctx: AuthCtx) =>
  (ctx.supabase as unknown as SupabaseClient<Database>).from("thumbnail_failures");

export const listThumbnailFailures = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => companySchema.parse(d))
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as AuthCtx;
    await requireManager(ctx, data.companyId);
    const { data: rows, error } = await failureTable(ctx)
      .select("image_url, kind, message, created_at, last_attempt_at, attempts, attempt_token")
      .eq("company_id", data.companyId)
      .order("last_attempt_at", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

/**
 * Registra a falha (insert) ou atualiza a existente (attempts + 1 e novo
 * attempt_token). Update otimista condicionado ao token lido; se perder a
 * corrida, relê e tenta de novo. Nunca devolve ok sem ter gravado.
 */
export const recordThumbnailFailure = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    companySchema.extend({
      imageUrl: z.string().url().max(2000),
      kind: z.enum(["http400", "http404", "http", "network", "convert", "save"]),
      message: z.string().max(500),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as AuthCtx;
    await requireManager(ctx, data.companyId);
    if (!data.imageUrl.includes(PUBLIC_MARK)) throw new Error("URL fora do bucket product-images.");
    for (let i = 0; i < 5; i++) {
      const token = crypto.randomUUID();
      const now = new Date().toISOString();
      const { error: insErr } = await failureTable(ctx).insert({
        company_id: data.companyId, image_url: data.imageUrl, kind: data.kind, message: data.message,
        created_at: now, last_attempt_at: now, attempts: 1, attempt_token: token,
      });
      if (!insErr) return { ok: true };
      if ((insErr as { code?: string }).code !== "23505") throw new Error(insErr.message);
      const { data: cur, error: selErr } = await failureTable(ctx).select("attempts, attempt_token")
        .eq("company_id", data.companyId).eq("image_url", data.imageUrl).maybeSingle();
      if (selErr) throw new Error(selErr.message);
      if (!cur) continue; // sumiu entre insert e select: tenta reinserir
      const { data: upd, error: updErr } = await failureTable(ctx)
        .update({ kind: data.kind, message: data.message, last_attempt_at: now, attempts: cur.attempts + 1, attempt_token: token })
        .eq("company_id", data.companyId).eq("image_url", data.imageUrl).eq("attempt_token", cur.attempt_token)
        .select("id");
      if (updErr) throw new Error(updErr.message);
      if (upd?.length) return { ok: true };
    }
    throw new Error("Não foi possível registrar a falha após várias tentativas (concorrência).");
  });

async function sha1Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function thumbPathFor(companyId: string, imageUrl: string): Promise<string> {
  const path = `${companyId}/thumbs/${await sha1Hex(imageUrl)}.webp`;
  if (!path.startsWith(`${companyId}/thumbs/`)) throw new Error("Caminho inválido.");
  return path;
}

type Verification =
  | { state: "orphan" }
  | { state: "unconfirmed" }
  | { state: "checked"; linked: number; total: number };

/** Regra única de vínculo: há produtos e TODOS apontam para a miniatura esperada. */
function isFullyLinked(v: { linked: number; total: number }): boolean {
  return v.total > 0 && v.linked === v.total;
}

/**
 * Verificação somente leitura: produtos da empresa com a URL original, arquivo
 * existente no caminho da empresa (WEBP válido, até 200 KB) e quantos produtos
 * apontam para a URL pública esperada.
 */
async function verifyThumbnail(admin: AdminClient, companyId: string, imageUrl: string): Promise<Verification> {
  const path = await thumbPathFor(companyId, imageUrl);
  const { count: total, error: totErr } = await admin
    .from("products")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId)
    .eq("image_url", imageUrl);
  if (totErr) return { state: "unconfirmed" };
  if (!total) return { state: "orphan" };
  const { data: blob, error: dlErr } = await admin.storage.from(BUCKET).download(path);
  if (dlErr || !blob) return { state: "unconfirmed" };
  if (!isValidWebp(new Uint8Array(await blob.arrayBuffer()))) return { state: "unconfirmed" };
  const { data: pub } = admin.storage.from(BUCKET).getPublicUrl(path);
  const thumbUrl = pub?.publicUrl;
  if (!thumbUrl) return { state: "unconfirmed" };
  const { count: linked, error: linkErr } = await admin
    .from("products")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId)
    .eq("image_url", imageUrl)
    .eq("image_thumbnail_url", thumbUrl);
  if (linkErr) return { state: "unconfirmed" };
  return { state: "checked", linked: linked ?? 0, total };
}

/**
 * Remove a falha só se: o servidor confirmar miniatura válida vinculada a ao
 * todos os produtos da empresa com a URL E o attempt_token ainda for o observado.
 * O DELETE exige company_id + image_url + attempt_token.
 */
export const resolveThumbnailFailure = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    companySchema.extend({ imageUrl: z.string().url().max(2000), expectedToken: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as AuthCtx;
    await requireManager(ctx, data.companyId);
    if (!data.imageUrl.includes(PUBLIC_MARK)) throw new Error("URL fora do bucket product-images.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const v = await verifyThumbnail(supabaseAdmin, data.companyId, data.imageUrl);
    if (v.state === "orphan") return { ok: true, removed: 0, state: "orphan" as const };
    if (v.state === "unconfirmed" || !isFullyLinked(v)) return { ok: true, removed: 0, state: "unconfirmed" as const };
    const { data: del, error } = await failureTable(ctx).delete()
      .eq("company_id", data.companyId).eq("image_url", data.imageUrl)
      .eq("attempt_token", data.expectedToken)
      .select("id");
    if (error) throw new Error(error.message);
    const removed = del?.length ?? 0;
    return { ok: true, removed, state: removed > 0 ? ("removed" as const) : ("stale" as const) };
  });

export const saveProductThumbnail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    companySchema.extend({ imageUrl: z.string().url().max(2000), thumbnailBase64: z.string().min(1) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as AuthCtx;
    await requireManager(ctx, data.companyId);
    if (!data.imageUrl.includes(PUBLIC_MARK)) throw new Error("URL fora do bucket product-images.");
    const buffer = Buffer.from(data.thumbnailBase64, "base64");
    if (!buffer.length || buffer.length > MAX_THUMB_BYTES) throw new Error("Miniatura inválida ou grande demais.");
    if (!isValidWebp(new Uint8Array(buffer))) throw new Error("Miniatura inválida: não é um arquivo WebP (RIFF/WEBP).");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const path = await thumbPathFor(data.companyId, data.imageUrl);

    const { data: pending, error: pendErr } = await supabaseAdmin
      .from("products")
      .select("id")
      .eq("company_id", data.companyId)
      .eq("image_url", data.imageUrl)
      .is("image_thumbnail_url", null)
      .limit(1);
    if (pendErr) throw new Error(pendErr.message);
    if (!pending?.length) {
      // Nada pendente: confirma só com arquivo válido E todos os produtos vinculados à URL esperada.
      const v = await verifyThumbnail(supabaseAdmin, data.companyId, data.imageUrl);
      if (v.state === "orphan") return { updated: 0, skipped: true, confirmed: false, orphan: true };
      if (v.state === "unconfirmed") return { updated: 0, skipped: true, confirmed: false, orphan: false };
      return { updated: 0, skipped: true, confirmed: isFullyLinked(v), orphan: false };
    }

    const { error: upErr } = await supabaseAdmin.storage.from(BUCKET).upload(path, buffer, {
      contentType: "image/webp",
      upsert: false,
      cacheControl: "31536000",
    });
    if (upErr) {
      if (!/already exists|duplicate/i.test(upErr.message)) throw new Error(upErr.message);
      // Já existe (execução simultânea ou falha parcial): valida e reaproveita.
      const { data: blob, error: dlErr } = await supabaseAdmin.storage.from(BUCKET).download(path);
      if (dlErr || !blob) throw new Error("Miniatura existente não pôde ser verificada.");
      if (!isValidWebp(new Uint8Array(await blob.arrayBuffer()))) {
        throw new Error("Miniatura existente é inválida; não foi sobrescrita.");
      }
    }

    const { data: pub } = supabaseAdmin.storage.from(BUCKET).getPublicUrl(path);
    const thumbUrl = pub?.publicUrl;
    if (!thumbUrl) throw new Error("Não foi possível obter a URL da miniatura.");

    const { data: updated, error: updErr } = await supabaseAdmin
      .from("products")
      .update({ image_thumbnail_url: thumbUrl })
      .eq("company_id", data.companyId)
      .eq("image_url", data.imageUrl)
      .is("image_thumbnail_url", null)
      .select("id");
    if (updErr) throw new Error(updErr.message);
    const n = updated?.length ?? 0;
    return { updated: n, skipped: false, confirmed: n > 0, orphan: false };
  });
