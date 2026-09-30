import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

async function supabaseAdmin() {
  const resp = await fetch(`${SUPABASE_URL}/rest/v1/`, {
    method: "POST",
    headers: {
      "apikey": SUPABASE_SERVICE_ROLE_KEY,
      "Authorization": `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      "Prefer": "return=representation",
    },
    body: JSON.stringify({ query: "" }),
  });
  return { url: SUPABASE_URL, headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` } };
}

serve(async (req: Request) => {
  // Auth
  const apiKey = req.headers.get("apikey");
  const expected = Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (!apiKey || !expected || apiKey !== expected) {
    return new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const client = await supabaseAdmin();

    // Busca os IDs dos registros mais antigos que 7 dias — em lotes de 500
    const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

    let totalDeleted = 0;
    let batchDeleted = 0;

    do {
      // Pega até 500 ids velhos
      const selectUrl = `${client.url}/rest/v1/audit_log?select=id&created_at=lt.${encodeURIComponent(cutoff)}&limit=500`;

      const res = await fetch(selectUrl, {
        headers: client.headers,
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`SELECT failed: ${res.status} ${errText}`);
      }

      const rows: Array<{ id: string }> = await res.json();
      batchDeleted = rows.length;

      if (batchDeleted === 0) break;

      const ids = rows.map((r) => r.id);

      // Deleta em lote
      const deleteUrl = `${client.url}/rest/v1/audit_log?id=in.(${ids.map(encodeURIComponent).join(",")})`;
      const delRes = await fetch(deleteUrl, {
        method: "DELETE",
        headers: {
          ...client.headers,
          "Prefer": "return=representation",
        },
      });

      if (!delRes.ok) {
        const errText = await delRes.text();
        throw new Error(`DELETE failed: ${delRes.status} ${errText}`);
      }

      totalDeleted += batchDeleted;
    } while (batchDeleted > 0);

    return new Response(
      JSON.stringify({ ok: true, total_deleted: totalDeleted, cutoff }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[cleanup-audit-log]", message);
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});
