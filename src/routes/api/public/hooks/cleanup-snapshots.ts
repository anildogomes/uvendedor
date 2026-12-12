import { createFileRoute } from "@tanstack/react-router";

/**
 * Limpeza automática de snapshots do catálogo com mais de 30 dias.
 * Chamado por pg_cron diariamente. Remove tanto o arquivo do Storage
 * quanto o registro na tabela catalog_snapshots.
 */
export const Route = createFileRoute("/api/public/hooks/cleanup-snapshots")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // A short-lived, single-use task nonce is consumed by the service-only verifier.
        const apiKey = request.headers.get("x-cron-secret");
        if (!apiKey || !/^[a-f0-9]{64}$/.test(apiKey)) {
          return new Response(JSON.stringify({ error: "unauthorized" }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: authorized, error: authError } = await supabaseAdmin.rpc("verify_catalog_snapshot_cron", { _task: "cleanup", _secret: apiKey });
        if (authError || authorized !== true) return Response.json({ error: "unauthorized" }, { status: 401 });
        const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

        const { data: old, error } = await supabaseAdmin
          .from("catalog_snapshots")
          .select("id, storage_path")
          .lt("created_at", cutoff)
          .limit(500);
        if (error) {
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }

        const rows = old ?? [];
        if (rows.length === 0) {
          return new Response(JSON.stringify({ ok: true, deleted: 0 }), {
            headers: { "Content-Type": "application/json" },
          });
        }

        const paths = rows.map((r) => r.storage_path as string);
        const ids = rows.map((r) => r.id as string);

        // Remove os arquivos em lote (400 por chamada).
        for (let i = 0; i < paths.length; i += 400) {
          const slice = paths.slice(i, i + 400);
          await supabaseAdmin.storage.from("catalog-snapshots").remove(slice).catch(() => {});
        }

        const { error: dErr } = await supabaseAdmin
          .from("catalog_snapshots")
          .delete()
          .in("id", ids);
        if (dErr) {
          return new Response(JSON.stringify({ error: dErr.message }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }

        return new Response(
          JSON.stringify({ ok: true, deleted: rows.length, cutoff }),
          { headers: { "Content-Type": "application/json" } },
        );
      },
    },
  },
});
