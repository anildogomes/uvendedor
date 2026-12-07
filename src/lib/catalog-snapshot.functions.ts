import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const BUCKET = "catalog-snapshots";
const PAGE = 1000;

const createInput = z.object({
  company_id: z.string().uuid(),
  source: z.string().max(60).default("manual"),
  notes: z.string().max(300).optional(),
});

/**
 * Cria um snapshot (dump JSON) de TODOS os produtos da empresa no momento.
 * Usado automaticamente antes de importações em planilha para permitir rollback manual.
 * Requer membership ativa (qualquer papel — quem pode importar pode gerar snapshot).
 */
export const createCatalogSnapshot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => createInput.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    // Autorização: membership ativa na empresa.
    const { data: mem, error: mErr } = await supabase
      .from("memberships")
      .select("role, status")
      .eq("company_id", data.company_id)
      .eq("user_id", userId)
      .eq("status", "ACTIVE")
      .maybeSingle();
    if (mErr) throw new Error(mErr.message);
    if (!mem) throw new Error("Sem acesso a esta empresa.");

    // Coleta todos os produtos (paginado). O valor de compra não é legível pelo cliente do usuário,
    // então o backup completo é lido no servidor após a verificação de membership acima.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const products: Record<string, unknown>[] = [];
    let from = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const { data: rows, error } = await supabaseAdmin
        .from("products")
        .select("*")
        .eq("company_id", data.company_id)
        .order("sku", { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      const chunk = rows ?? [];
      products.push(...(chunk as Record<string, unknown>[]));
      if (chunk.length < PAGE) break;
      from += PAGE;
    }

    const payload = {
      version: 1,
      company_id: data.company_id,
      created_at: new Date().toISOString(),
      source: data.source,
      notes: data.notes ?? null,
      product_count: products.length,
      products,
    };
    const body = JSON.stringify(payload);
    const bytes = new TextEncoder().encode(body);

    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const storagePath = `${data.company_id}/${stamp}-${data.source}.json`;


    const { error: upErr } = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(storagePath, bytes, {
        contentType: "application/json",
        upsert: false,
      });
    if (upErr) throw new Error(`Falha ao salvar snapshot: ${upErr.message}`);

    const { data: inserted, error: insErr } = await supabaseAdmin
      .from("catalog_snapshots")
      .insert({
        company_id: data.company_id,
        storage_path: storagePath,
        product_count: products.length,
        byte_size: bytes.byteLength,
        source: data.source,
        notes: data.notes ?? null,
        created_by: userId,
      })
      .select("id, created_at")
      .single();
    if (insErr) {
      // Tenta remover arquivo órfão se o insert falhou.
      await supabaseAdmin.storage.from(BUCKET).remove([storagePath]).catch(() => {});
      throw new Error(insErr.message);
    }

    return {
      id: inserted.id as string,
      created_at: inserted.created_at as string,
      product_count: products.length,
      byte_size: bytes.byteLength,
      storage_path: storagePath,
    };
  });

const listInput = z.object({ company_id: z.string().uuid() });

export const listCatalogSnapshots = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => listInput.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: rows, error } = await supabase
      .from("catalog_snapshots")
      .select("id, created_at, product_count, byte_size, source, notes, storage_path")
      .eq("company_id", data.company_id)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

const downloadInput = z.object({
  company_id: z.string().uuid(),
  snapshot_id: z.string().uuid(),
});

export const downloadCatalogSnapshot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => downloadInput.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    // Apenas OWNER pode baixar (dado sensível: catálogo inteiro).
    const { data: mem } = await supabase
      .from("memberships")
      .select("role, status")
      .eq("company_id", data.company_id)
      .eq("user_id", userId)
      .eq("status", "ACTIVE")
      .maybeSingle();
    if (!mem || mem.role !== "OWNER") {
      throw new Error("Apenas o proprietário pode baixar snapshots.");
    }

    const { data: snap, error } = await supabase
      .from("catalog_snapshots")
      .select("storage_path")
      .eq("id", data.snapshot_id)
      .eq("company_id", data.company_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!snap) throw new Error("Snapshot não encontrado.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: file, error: sErr } = await supabaseAdmin.storage
      .from(BUCKET)
      .download(snap.storage_path);
    if (sErr || !file) throw new Error("Não foi possível baixar o backup.");
    const content = await file.text();
    // Recheck access after the storage read. Never issue a revocation-independent bearer URL.
    const { requireCompanyOwner } = await import("@/lib/commercial-access.server");
    await requireCompanyOwner(supabase, userId, data.company_id);
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "private, no-store");
    return { content, filename: `backup-${data.snapshot_id}.json` };
  });

const deleteInput = z.object({
  company_id: z.string().uuid(),
  snapshot_id: z.string().uuid(),
});

export const deleteCatalogSnapshot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => deleteInput.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: mem } = await supabase
      .from("memberships")
      .select("role, status")
      .eq("company_id", data.company_id)
      .eq("user_id", userId)
      .eq("status", "ACTIVE")
      .maybeSingle();
    if (!mem || mem.role !== "OWNER") {
      throw new Error("Apenas o proprietário pode excluir snapshots.");
    }

    const { data: snap, error: gErr } = await supabase
      .from("catalog_snapshots")
      .select("storage_path")
      .eq("id", data.snapshot_id)
      .eq("company_id", data.company_id)
      .maybeSingle();
    if (gErr) throw new Error(gErr.message);
    if (!snap) return { ok: true };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.storage.from(BUCKET).remove([snap.storage_path]).catch(() => {});
    const { error: dErr } = await supabaseAdmin
      .from("catalog_snapshots")
      .delete()
      .eq("id", data.snapshot_id);
    if (dErr) throw new Error(dErr.message);
    return { ok: true };
  });
