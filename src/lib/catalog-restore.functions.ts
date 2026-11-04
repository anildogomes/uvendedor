import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { productIdentityKey } from "./product-import-identity";

function snapshotIdentity(product: Record<string, unknown>): string {
  return productIdentityKey({ sku: String(product.sku ?? ""),
    brand: typeof product.brand === "string" ? product.brand : null,
    internal_code: typeof product.internal_code === "string" ? product.internal_code : "" });
}

const BUCKET = "catalog-snapshots";

// Campos do produto que fazem sentido restaurar a partir de um snapshot.
export const RESTORABLE_FIELDS = [
  "name",
  "description",
  "price",
  "cost_price",
  "stock",
  "image_url",
  "category",
  "unit",
  "barcode",
  "weight",
] as const;
export type RestorableField = (typeof RESTORABLE_FIELDS)[number];

const previewInput = z.object({
  company_id: z.string().uuid(),
  snapshot_id: z.string().uuid(),
});

/**
 * Lê o snapshot e devolve um resumo (contagem + amostra) para o UI mostrar
 * antes de confirmar a restauração.
 */
export const previewCatalogSnapshot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => previewInput.parse(d))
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
      throw new Error("Apenas o proprietário pode restaurar snapshots.");
    }

    const { data: snap, error } = await supabase
      .from("catalog_snapshots")
      .select("storage_path, created_at, product_count")
      .eq("id", data.snapshot_id)
      .eq("company_id", data.company_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!snap) throw new Error("Snapshot não encontrado.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: file, error: dErr } = await supabaseAdmin.storage
      .from(BUCKET)
      .download(snap.storage_path);
    if (dErr || !file) throw new Error(dErr?.message ?? "Falha ao ler snapshot.");

    const text = await file.text();
    const parsed = JSON.parse(text) as {
      products: Array<Record<string, unknown>>;
    };
    const products = parsed.products ?? [];

    const existing = new Set<string>();
    const PAGE = 1000;
    for (let from = 0; ; from += PAGE) {
      const { data: rows, error: readError } = await supabase.from("products")
        .select("sku,brand,internal_code").eq("company_id", data.company_id)
        .order("id").range(from, from + PAGE - 1);
      if (readError) throw new Error(readError.message);
      for (const row of rows ?? []) existing.add(snapshotIdentity(row));
      if ((rows?.length ?? 0) < PAGE) break;
    }
    const missing = products.filter((product) => !existing.has(snapshotIdentity(product)));

    return {
      snapshot_created_at: snap.created_at as string,
      total_in_snapshot: products.length,
      matching_current: products.length - missing.length,
      missing_in_current: missing.length,
      missing_sample: missing.slice(0, 20).map((p) => `${p.sku} · ${p.internal_code ?? ""}`),
    };
  });

const restoreInput = z.object({
  company_id: z.string().uuid(),
  snapshot_id: z.string().uuid(),
  fields: z.array(z.enum(RESTORABLE_FIELDS)).min(1),
  recreate_missing: z.boolean().default(false),
});

/**
 * Restaura os campos escolhidos aplicando UPDATE nos SKUs que existem hoje.
 * Se `recreate_missing` for true, também recria os SKUs ausentes com os dados do snapshot.
 * NUNCA apaga produtos.
 */
export const restoreCatalogSnapshot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => restoreInput.parse(d))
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
      throw new Error("Apenas o proprietário pode restaurar snapshots.");
    }

    const { data: snap, error } = await supabase
      .from("catalog_snapshots")
      .select("storage_path")
      .eq("id", data.snapshot_id)
      .eq("company_id", data.company_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!snap) throw new Error("Snapshot não encontrado.");

    // Antes de restaurar, cria um snapshot de segurança do estado atual.
    // Se essa etapa falhar, aborta a restauração para o usuário não perder o estado atual.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const nowProducts: Array<Record<string, unknown>> = [];
    let safetySnapshotId: string | null = null;
    {
      const PAGE = 1000;
      let from = 0;
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const { data: rows, error: rErr } = await supabaseAdmin
          .from("products")
          .select("*")
          .eq("company_id", data.company_id)
          .order("id", { ascending: true })
          .range(from, from + PAGE - 1);
        if (rErr) throw new Error(rErr.message);
        const chunk = rows ?? [];
        nowProducts.push(...(chunk as Array<Record<string, unknown>>));
        if (chunk.length < PAGE) break;
        from += PAGE;
      }
      const payload = {
        version: 1,
        company_id: data.company_id,
        created_at: new Date().toISOString(),
        source: "pre-restore",
        product_count: nowProducts.length,
        products: nowProducts,
      };
      const body = new TextEncoder().encode(JSON.stringify(payload));
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const path = `${data.company_id}/${stamp}-pre-restore.json`;
      const { error: upErr } = await supabaseAdmin.storage
        .from(BUCKET)
        .upload(path, body, { contentType: "application/json", upsert: false });
      if (upErr) throw new Error(`Falha ao salvar snapshot de segurança: ${upErr.message}`);
      const { data: safety, error: safetyErr } = await supabaseAdmin
        .from("catalog_snapshots")
        .insert({
          company_id: data.company_id,
          storage_path: path,
          product_count: nowProducts.length,
          byte_size: body.byteLength,
          source: "pre-restore",
          notes: `Antes da restauração do snapshot ${data.snapshot_id}`,
          created_by: userId,
        })
        .select("id")
        .single();
      if (safetyErr) throw new Error(safetyErr.message);
      safetySnapshotId = safety.id as string;
    }

    // Lê o snapshot original.
    const { data: file, error: dErr } = await supabaseAdmin.storage
      .from(BUCKET)
      .download(snap.storage_path);
    if (dErr || !file) throw new Error(dErr?.message ?? "Falha ao ler snapshot.");
    const parsed = JSON.parse(await file.text()) as {
      products: Array<Record<string, unknown>>;
    };
    const snapshotProducts = parsed.products ?? [];

    const currentByIdentity = new Map(nowProducts.map((product) => [snapshotIdentity(product), product]));

    let updated = 0;
    let created = 0;
    const errors: string[] = [];

    for (const snapProd of snapshotProducts) {
      const sku = typeof snapProd.sku === "string" ? snapProd.sku : "";
      if (!sku) continue;
      const cur = currentByIdentity.get(snapshotIdentity(snapProd));

      if (cur) {
        // UPDATE apenas dos campos escolhidos.
        const changes: Record<string, unknown> = {};
        for (const f of data.fields) {
          if (f in snapProd) changes[f] = snapProd[f];
        }
        if (Object.keys(changes).length === 0) continue;
        const { error: uErr } = await supabaseAdmin
          .from("products")
          .update(changes as never)
          .eq("company_id", data.company_id)
          .eq("id", String(cur.id));
        if (uErr) errors.push(`${sku}: ${uErr.message}`);
        else updated++;
      } else if (data.recreate_missing) {
        // INSERT: usa o registro completo do snapshot (limpa id/created_at para deixar defaults).
        const payload: Record<string, unknown> = { ...snapProd };
        delete payload.id;
        delete payload.created_at;
        delete payload.updated_at;
        payload.company_id = data.company_id;
        const { error: iErr } = await supabaseAdmin.from("products").insert(payload as never);
        if (iErr) errors.push(`${sku}: ${iErr.message}`);
        else created++;
      }
    }

    // Registra no histórico de restaurações.
    await supabaseAdmin.from("catalog_restore_log").insert({
      company_id: data.company_id,
      snapshot_id: data.snapshot_id,
      restored_by: userId,
      fields: data.fields,
      recreate_missing: data.recreate_missing,
      updated_count: updated,
      created_count: created,
      error_count: errors.length,
      safety_snapshot_id: safetySnapshotId,
    });

    return { updated, created, errors: errors.slice(0, 20), error_count: errors.length };
  });

const logInput = z.object({ company_id: z.string().uuid() });

export const listCatalogRestoreLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => logInput.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: rows, error } = await supabase
      .from("catalog_restore_log")
      .select("id, created_at, fields, recreate_missing, updated_count, created_count, error_count, snapshot_id, safety_snapshot_id, restored_by")
      .eq("company_id", data.company_id)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) throw new Error(error.message);
    return rows ?? [];
  });
