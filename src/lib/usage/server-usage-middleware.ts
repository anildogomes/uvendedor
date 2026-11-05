/**
 * Global server-function middleware: counts each successful server function
 * call (exact) and the serialized size of its input/output. The company is
 * stored as an unverified hint and resolved against `companies` during the
 * daily consolidation; unknown hints stay unattributed.
 */
import { createMiddleware } from "@tanstack/react-start";
import { companyHintFromInput } from "./usage-packet";

function jsonSize(value: unknown): number {
  try {
    const s = JSON.stringify(value ?? null);
    return new TextEncoder().encode(s).length;
  } catch {
    return 0;
  }
}

export const serverUsageMiddleware = createMiddleware({ type: "function" }).server(async ({ next, data }) => {
  const result = await next();
  // The ingest endpoint marks its input; never measure it (avoids self-counting).
  if (data && typeof data === "object" && (data as { __usage?: boolean }).__usage) return result;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("usage_events" as never).insert({
      packet_id: crypto.randomUUID(),
      channel: "server",
      method: "exact",
      source: "server",
      company_hint: companyHintFromInput(data),
      requests: 1,
      bytes_received: jsonSize(data),
      bytes_sent: jsonSize((result as { result?: unknown }).result),
    } as never);
  } catch {
    /* measurement must never break business operations */
  }
  return result;
});
