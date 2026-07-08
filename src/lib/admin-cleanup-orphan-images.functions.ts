import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const BUCKET = "product-images";
const UUID_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

/**
 * Remove arquivos órfãos do bucket `product-images` (objetos cujo
 * product_id embutido no nome não corresponde mais a nenhum produto vivo).
 * Restrito ao perfil `admin`.
 */
export const cleanupOrphanProductImages = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: prof, error: profErr } = await context.supabase
      .from("profiles")
      .select("role")
      .eq("id", context.userId)
      .maybeSingle();
    if (profErr) throw new Error(profErr.message);
    if (prof?.role !== "admin") throw new Error("Forbidden");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Percorre "pastas" (company_id) e coleta arquivos.
    const { data: rootEntries, error: rootErr } = await supabaseAdmin.storage
      .from(BUCKET)
      .list("", { limit: 1000, offset: 0 });
    if (rootErr) throw new Error(rootErr.message);

    const companyDirs = (rootEntries ?? []).filter((e) => e.id === null).map((e) => e.name);
    const allFiles: string[] = [];
    const PAGE = 1000;

    for (const dir of companyDirs) {
      let offset = 0;
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const { data, error } = await supabaseAdmin.storage
          .from(BUCKET)
          .list(dir, { limit: PAGE, offset, sortBy: { column: "name", order: "asc" } });
        if (error) throw new Error(error.message);
        const batch = data ?? [];
        if (batch.length === 0) break;
        for (const f of batch) if (f.id !== null) allFiles.push(`${dir}/${f.name}`);
        if (batch.length < PAGE) break;
        offset += PAGE;
      }
    }

    const parsed = allFiles.map((name) => {
      const filename = name.split("/")[1] ?? "";
      const m = filename.match(UUID_RE);
      return { name, productId: m?.[1] ?? null };
    });

    const productIds = Array.from(
      new Set(parsed.map((p) => p.productId).filter((v): v is string => !!v)),
    );

    const existing = new Set<string>();
    const CHUNK = 500;
    for (let i = 0; i < productIds.length; i += CHUNK) {
      const slice = productIds.slice(i, i + CHUNK);
      const { data, error } = await supabaseAdmin
        .from("products")
        .select("id")
        .in("id", slice);
      if (error) throw new Error(error.message);
      for (const r of data ?? []) existing.add(r.id);
    }

    const orphans = parsed
      .filter((p) => !p.productId || !existing.has(p.productId))
      .map((p) => p.name);

    let deleted = 0;
    const REMOVE_CHUNK = 100;
    for (let i = 0; i < orphans.length; i += REMOVE_CHUNK) {
      const slice = orphans.slice(i, i + REMOVE_CHUNK);
      const { error } = await supabaseAdmin.storage.from(BUCKET).remove(slice);
      if (error) throw new Error(error.message);
      deleted += slice.length;
    }

    return { scanned: allFiles.length, orphans: orphans.length, deleted };
  });
