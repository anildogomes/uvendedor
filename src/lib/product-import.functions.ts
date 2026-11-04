import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { importProductSchema, IMPORT_UPLOAD_BATCH } from "./product-import-jobs";

export const beginProductImport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ companyId: z.string().uuid(), fileName: z.string().max(255),
    total: z.number().int().min(1).max(1000000), duplicates: z.number().int().nonnegative(), invalid: z.number().int().nonnegative() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: id, error } = await context.supabase.rpc("begin_product_import", {
      _company: data.companyId, _file: data.fileName, _total: data.total, _duplicates: data.duplicates, _invalid: data.invalid,
    });
    if (error) throw new Error(error.message);
    if (!id) throw new Error("Não foi possível iniciar o envio.");
    return id;
  });

export const uploadProductImportBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ jobId: z.string().uuid(), offset: z.number().int().nonnegative(),
    rows: z.array(importProductSchema).min(1).max(IMPORT_UPLOAD_BATCH) }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("upload_product_import_rows", {
      _job: data.jobId, _offset: data.offset, _rows: data.rows,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

const jobInput = z.object({ jobId: z.string().uuid() });
const previewSchema = z.object({ updates: z.number(), inserts: z.number(), deletions: z.number(), total: z.number() });
export const prepareProductImport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => jobInput.parse(input))
  .handler(async ({ data, context }) => {
    const { data: preview, error } = await context.supabase.rpc("prepare_product_import", { _job: data.jobId });
    if (error) throw new Error(error.message);
    return previewSchema.parse(preview);
  });

export const enqueueProductImport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => jobInput.extend({ confirmation: z.string() }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("enqueue_product_import", { _job: data.jobId, _confirmation: data.confirmation });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const cancelProductImport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => jobInput.parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("cancel_product_import", { _job: data.jobId });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const listProductImports = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ companyId: z.string().uuid(), page: z.number().int().nonnegative().default(0) }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: jobs, count, error } = await context.supabase.from("product_import_jobs")
      .select("id,file_name,status,total,processed,created_count,updated_count,deleted_count,duplicate_count,invalid_count,delete_total,error_message,created_at,started_at,completed_at", { count: "exact" })
      .eq("company_id", data.companyId).is("deleted_at", null).order("created_at", { ascending: false })
      .range(data.page * 20, data.page * 20 + 19);
    if (error) throw new Error(error.message);
    return { jobs: jobs ?? [], total: count ?? 0 };
  });