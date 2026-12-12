import { createFileRoute } from "@tanstack/react-router";

const BUCKET = "catalog-snapshots";
const PAGE = 1000;

/**
 * Backup semanal automático: para cada empresa ativa, gera um snapshot
 * completo do catálogo e registra em catalog_snapshots com source='weekly'.
 * Chamado por pg_cron uma vez por semana.
 */
export const Route = createFileRoute("/api/public/hooks/weekly-snapshots")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const apiKey = request.headers.get("x-cron-secret");
        if (!apiKey || !/^[a-f0-9]{64}$/.test(apiKey)) {
          return new Response(JSON.stringify({ error: "unauthorized" }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: authorized, error: authError } = await supabaseAdmin.rpc("verify_catalog_snapshot_cron", { _task: "weekly", _secret: apiKey });
        if (authError || authorized !== true) return Response.json({ error: "unauthorized" }, { status: 401 });

        // Lista todas as empresas que têm ao menos um produto.
        const { data: companies, error: cErr } = await supabaseAdmin
          .from("companies")
          .select("id");
        if (cErr) {
          return new Response(JSON.stringify({ error: cErr.message }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }

        // Evita duplicar se já rodou nas últimas 24h.
        const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const results: Array<{ company_id: string; product_count: number; skipped?: boolean }> = [];
        const errors: string[] = [];

        for (const c of companies ?? []) {
          const companyId = c.id as string;
          try {
            const { data: recent } = await supabaseAdmin
              .from("catalog_snapshots")
              .select("id")
              .eq("company_id", companyId)
              .eq("source", "weekly")
              .gte("created_at", since)
              .limit(1);
            if (recent && recent.length > 0) {
              results.push({ company_id: companyId, product_count: 0, skipped: true });
              continue;
            }

            // Coleta todos os produtos da empresa.
            const products: Array<Record<string, unknown>> = [];
            let from = 0;
            // eslint-disable-next-line no-constant-condition
            while (true) {
              const { data: rows, error: pErr } = await supabaseAdmin
                .from("products")
                .select("*")
                .eq("company_id", companyId)
                .order("sku", { ascending: true })
                .range(from, from + PAGE - 1);
              if (pErr) throw new Error(pErr.message);
              const chunk = rows ?? [];
              products.push(...(chunk as Array<Record<string, unknown>>));
              if (chunk.length < PAGE) break;
              from += PAGE;
            }

            // Se não há produtos, pula sem gerar arquivo vazio.
            if (products.length === 0) {
              results.push({ company_id: companyId, product_count: 0, skipped: true });
              continue;
            }

            const payload = {
              version: 1,
              company_id: companyId,
              created_at: new Date().toISOString(),
              source: "weekly",
              product_count: products.length,
              products,
            };
            const body = new TextEncoder().encode(JSON.stringify(payload));
            const stamp = new Date().toISOString().replace(/[:.]/g, "-");
            const path = `${companyId}/${stamp}-weekly.json`;

            const { error: upErr } = await supabaseAdmin.storage
              .from(BUCKET)
              .upload(path, body, { contentType: "application/json", upsert: false });
            if (upErr) throw new Error(upErr.message);

            const { error: iErr } = await supabaseAdmin.from("catalog_snapshots").insert({
              company_id: companyId,
              storage_path: path,
              product_count: products.length,
              byte_size: body.byteLength,
              source: "weekly",
              notes: "Backup semanal automático",
              created_by: null,
            });
            if (iErr) throw new Error(iErr.message);

            results.push({ company_id: companyId, product_count: products.length });
          } catch (err) {
            errors.push(`${companyId}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }

        return new Response(
          JSON.stringify({
            ok: true,
            processed: results.length,
            created: results.filter((r) => !r.skipped).length,
            skipped: results.filter((r) => r.skipped).length,
            errors: errors.slice(0, 20),
            error_count: errors.length,
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      },
    },
  },
});
