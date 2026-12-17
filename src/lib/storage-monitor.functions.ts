import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Monitoramento de armazenamento (exclusivo do administrador do SaaS).
 *
 * - Lista os 20 maiores arquivos dos buckets do Storage.
 * - Conta produtos sem miniatura (image_thumbnail_url ausente).
 *
 * Somente leitura: não altera nem apaga nenhum arquivo ou registro.
 */

type AuthCtx = {
  supabase: { rpc: (fn: "has_role", args: { _user_id: string; _role: "admin" }) => PromiseLike<{ data: unknown }> };
  userId: string;
};

async function assertAdmin(context: unknown) {
  const ctx = context as AuthCtx;
  const { data } = await ctx.supabase.rpc("has_role", { _user_id: ctx.userId, _role: "admin" });
  if (!data) throw new Error("Apenas o administrador do sistema pode ver o monitoramento.");
}

export interface StorageFileRow {
  bucket: string;
  path: string;
  size: number;
  mimetype: string | null;
  createdAt: string | null;
}

export interface StorageBucketSummary {
  id: string;
  public: boolean;
  fileCount: number;
  totalBytes: number;
  largestBytes: number;
}

export interface StorageMonitorResult {
  buckets: StorageBucketSummary[];
  top: StorageFileRow[];
  scannedFiles: number;
  truncated: boolean;
  products: {
    total: number;
    withImage: number;
    withThumbnail: number;
    withoutThumbnail: number;
    withoutImage: number;
  };
  generatedAt: string;
}

const LIST_PAGE = 1000;
/** Trava de segurança para não varrer o Storage sem fim numa requisição. */
const MAX_SCAN_FILES = 60_000;
const TOP_N = 20;

type ListedItem = {
  name: string;
  id: string | null;
  metadata?: { size?: number; mimetype?: string } | null;
  created_at?: string | null;
};

function insertTop(top: StorageFileRow[], row: StorageFileRow) {
  if (top.length < TOP_N || row.size > top[top.length - 1].size) {
    top.push(row);
    top.sort((a, b) => b.size - a.size);
    if (top.length > TOP_N) top.length = TOP_N;
  }
}

export const getStorageMonitor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<StorageMonitorResult> => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const bucketsRes = await supabaseAdmin.storage.listBuckets();
    if (bucketsRes.error) throw new Error(bucketsRes.error.message);
    const bucketList = (bucketsRes.data ?? []).map((b) => ({
      id: b.id,
      public: Boolean((b as { public?: boolean }).public),
    }));

    const top: StorageFileRow[] = [];
    const summaries: StorageBucketSummary[] = [];
    let scannedFiles = 0;
    let truncated = false;

    for (const b of bucketList) {
      let fileCount = 0;
      let totalBytes = 0;
      let largestBytes = 0;
      const queue: string[] = [""];

      while (queue.length > 0) {
        if (scannedFiles >= MAX_SCAN_FILES) {
          truncated = true;
          break;
        }
        const prefix = queue.shift() as string;
        let offset = 0;
        for (;;) {
          const { data, error } = await supabaseAdmin.storage.from(b.id).list(prefix, {
            limit: LIST_PAGE,
            offset,
            sortBy: { column: "name", order: "asc" },
          });
          if (error) throw new Error(`Falha ao listar o bucket ${b.id}: ${error.message}`);
          const items = (data ?? []) as unknown as ListedItem[];
          for (const it of items) {
            const path = prefix ? `${prefix}/${it.name}` : it.name;
            // Pasta virtual: id nulo e sem metadata.
            if (!it.id) {
              queue.push(path);
              continue;
            }
            const size = Number(it.metadata?.size ?? 0) || 0;
            fileCount += 1;
            totalBytes += size;
            if (size > largestBytes) largestBytes = size;
            scannedFiles += 1;
            insertTop(top, {
              bucket: b.id,
              path,
              size,
              mimetype: it.metadata?.mimetype ?? null,
              createdAt: it.created_at ?? null,
            });
            if (scannedFiles >= MAX_SCAN_FILES) {
              truncated = true;
              break;
            }
          }
          if (truncated || items.length < LIST_PAGE) break;
          offset += LIST_PAGE;
        }
      }

      summaries.push({ id: b.id, public: b.public, fileCount, totalBytes, largestBytes });
      if (truncated) break;
    }

    // Produtos: contagens no servidor (head: true não trafega linhas).
    const base = () =>
      supabaseAdmin.from("products").select("id", { count: "exact", head: true });
    const [totalRes, withImageRes, withThumbRes, withoutThumbRes] = await Promise.all([
      base(),
      base().not("image_url", "is", null).neq("image_url", ""),
      base().not("image_url", "is", null).neq("image_url", "").not("image_thumbnail_url", "is", null).neq("image_thumbnail_url", ""),
      base()
        .not("image_url", "is", null)
        .neq("image_url", "")
        .or("image_thumbnail_url.is.null,image_thumbnail_url.eq."),
    ]);
    const err = totalRes.error ?? withImageRes.error ?? withThumbRes.error ?? withoutThumbRes.error;
    if (err) throw new Error(err.message);

    const total = totalRes.count ?? 0;
    const withImage = withImageRes.count ?? 0;
    const withThumbnail = withThumbRes.count ?? 0;
    const withoutThumbnail = withoutThumbRes.count ?? 0;

    return {
      buckets: summaries,
      top,
      scannedFiles,
      truncated,
      products: {
        total,
        withImage,
        withThumbnail,
        withoutThumbnail,
        withoutImage: Math.max(0, total - withImage),
      },
      generatedAt: new Date().toISOString(),
    };
  });
