/**
 * Ingest endpoint for browser usage packets. The browser never writes to the
 * monitoring tables: this server function validates everything and writes
 * with the admin client. Rejections are logged without personal data.
 */
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { USAGE_LIMITS, estimateImageBytes, usagePacketSchema } from "./usage-packet";

type IngestResult = { ok: true } | { ok: false; reason: string };

export const ingestUsagePacket = createServerFn({ method: "POST" })
  .inputValidator((input: { __usage: true; packet: unknown }) => {
    // The `__usage` marker lets the server usage middleware skip this call itself.
    return { __usage: true as const, raw: input && typeof input === "object" ? input.packet : null };
  })
  .handler(async ({ data }): Promise<IngestResult> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const raw = data.raw;
    const clientKey =
      raw && typeof raw === "object" && typeof (raw as { clientKey?: unknown }).clientKey === "string"
        ? String((raw as { clientKey: string }).clientKey).slice(0, 36)
        : null;

    const reject = async (reason: string, source?: string): Promise<IngestResult> => {
      try {
        await supabaseAdmin.from("usage_rejected_packets" as never).insert({ client_key: clientKey, reason, source: source ?? null } as never);
      } catch {
        /* never break the caller */
      }
      return { ok: false, reason };
    };

    try {
      if (JSON.stringify(raw ?? null).length > USAGE_LIMITS.maxPacketChars) return reject("packet_too_large");
      const parsed = usagePacketSchema.safeParse(raw);
      if (!parsed.success) return reject("invalid_packet");
      const p = parsed.data;

      // Rate limit per anonymous client key (random per browser tab session).
      const since = new Date(Date.now() - 60_000).toISOString();
      const { count } = await supabaseAdmin
        .from("usage_events" as never)
        .select("id", { count: "exact", head: true })
        .eq("client_key", p.clientKey)
        .gte("occurred_at", since);
      if ((count ?? 0) >= USAGE_LIMITS.maxPacketsPerMinute) return reject("rate_limited", p.source);

      // Company validation: slug must exist; /app traffic requires an active member (or SaaS admin).
      let companyId: string | null = null;
      if (p.slug) {
        const { data: company } = await supabaseAdmin.from("companies").select("id").eq("slug", p.slug).maybeSingle();
        if (!company) return reject("unknown_slug", p.source);
        if (p.source === "store") {
          companyId = company.id;
        } else {
          const auth = getRequest()?.headers.get("authorization") ?? "";
          const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
          if (!token) return reject("unauthenticated_admin_traffic", p.source);
          const { data: claims } = await supabaseAdmin.auth.getClaims(token);
          const userId = claims?.claims?.sub;
          if (!userId) return reject("invalid_token", p.source);
          const [{ data: member }, { data: profile }] = await Promise.all([
            supabaseAdmin.from("memberships").select("id").eq("user_id", userId).eq("company_id", company.id).eq("status", "ACTIVE").maybeSingle(),
            supabaseAdmin.from("profiles").select("role").eq("id", userId).maybeSingle(),
          ]);
          if (!member && profile?.role !== "admin") return reject("not_a_member", p.source);
          companyId = company.id;
        }
      }

      // Images: real Storage sizes × distinct views (estimate of potential transfer).
      let imageViews = 0;
      let imageBytes = 0;
      if (p.images.length > 0) {
        const { data: rows } = await supabaseAdmin.rpc("usage_object_sizes" as never, { _paths: p.images } as never);
        const sizes = new Map<string, number>();
        for (const r of (rows as { path: string; size: number }[] | null) ?? []) sizes.set(r.path, Number(r.size) || 0);
        const est = estimateImageBytes(p.images, sizes);
        imageViews = est.views;
        imageBytes = est.bytes;
      }

      const { error } = await supabaseAdmin.from("usage_events" as never).insert({
        packet_id: p.packetId,
        client_key: p.clientKey,
        channel: imageViews > 0 && p.requests === 0 ? "images" : "browser",
        method: "estimated",
        source: p.source,
        company_id: companyId,
        company_hint: p.slug,
        requests: p.requests,
        bytes_sent: p.bytesSent,
        bytes_received: p.bytesReceived,
        image_views: imageViews,
        image_bytes: imageBytes,
      } as never);
      if (error) {
        // Unique violation = the same packet was sent twice → ignore, no double count.
        if (error.code === "23505") return { ok: false, reason: "duplicate" };
        return reject("store_failed", p.source);
      }
      return { ok: true };
    } catch {
      return reject("internal_error");
    }
  });
