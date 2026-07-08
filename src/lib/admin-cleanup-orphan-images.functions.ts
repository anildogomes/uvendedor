import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const BUCKET = "product-images";

/**
 * Remove arquivos órfãos do bucket `product-images` — objetos cujo
 * product_id embutido no nome não corresponde mais a nenhum produto vivo.
 * Ferramenta administrativa: exige perfil `admin` no `profiles`.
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

    // Lista todos os objetos do bucket (paginado, sem prefixo).
    const allObjects: { name: string }[] = [];
    const PAGE = 1000;
    let offset = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const { data, error } = await supabaseAdmin.storage
        .from(BUCKET)
        .list("", { limit: PAGE, offset, sortBy: { column: "name", order: "asc" } });
      if (error) throw new Error(error.message);
      const batch = data ?? [];
      if (batch.length === 0) break;
      // Como o bucket é organizado como {company_id}/{product_id}-{ts}.ext,
      // listar sem prefixo pode devolver apenas as "pastas". Fazemos list
      // recursivo abaixo, então só quebramos a paginação aqui.
      break;
    }

    // Lista os "diretórios" (company_ids) e depois os arquivos de cada um.
    const { data: rootEntries, error: rootErr } = await supabaseAdmin.storage
      .from(BUCKET)
      .list("", { limit: 1000, offset: 0 });
    if (rootErr) throw new Error(rootErr.message);

    const companyDirs = (rootEntries ?? []).filter((e) => e.id === null).map((e) => e.name);

    for (const dir of companyDirs) {
      offset = 0;
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const { data, error } = await supabaseAdmin.storage
          .from(BUCKET)
          .list(dir, { limit: PAGE, offset, sortBy: { column: "name", order: "asc" } });
        if (error) throw new Error(error.message);
        const batch = data ?? [];
        if (batch.length === 0) break;
        for (const f of batch) {
          if (f.id !== null) allObjects.push({ name: `${dir}/${f.name}` });
        }
        if (batch.length < PAGE) break;
        offset += PAGE;
      }
    }

    // Extrai product_id embutido no nome do arquivo.
    const UUID_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
    const parsed = allObjects.map((o) => {
      const filename = o.name.split("/")[1] ?? "";
      const m = filename.match(UUID_RE);
      return { name: o.name, productId: m?.[1] ?? null };
    });

    const productIds = Array.from(
      new Set(parsed.map((p) => p.productId).filter((v): v is string => !!v)),
    );

    // Verifica quais desses IDs ainda existem em products.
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

    return {
      scanned: allObjects.length,
      orphans: orphans.length,
      deleted,
    };
  });
