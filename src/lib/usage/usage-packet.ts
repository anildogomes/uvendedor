/**
 * Pure helpers for usage (traffic) measurement — shared by the browser
 * observer and the server ingest function. No I/O here so it can be tested.
 */
import { z } from "zod";

/** Where the traffic happened, derived from the page path. */
export type UsageSource = "admin" | "store" | "import" | "auth" | "other";

/** Hard limits that protect the ingest endpoint from absurd or forged values. */
export const USAGE_LIMITS = {
  maxPacketChars: 32_000,
  maxRequests: 5_000,
  maxBytes: 500 * 1024 * 1024,
  maxImages: 300,
  maxPacketsPerMinute: 12,
} as const;

const slugRe = /^[a-z0-9][a-z0-9-]{0,79}$/;
const pathRe = /^(product-images|brand-logos|category-images)\/[A-Za-z0-9._\-/]{1,280}$/;

export const usagePacketSchema = z
  .object({
    packetId: z.string().uuid(),
    clientKey: z.string().uuid(),
    slug: z.string().regex(slugRe).nullable(),
    source: z.enum(["admin", "store", "import", "auth", "other"]),
    requests: z.number().int().min(0).max(USAGE_LIMITS.maxRequests),
    bytesSent: z.number().int().min(0).max(USAGE_LIMITS.maxBytes),
    bytesReceived: z.number().int().min(0).max(USAGE_LIMITS.maxBytes),
    images: z.array(z.string().regex(pathRe)).max(USAGE_LIMITS.maxImages),
  })
  .strict();

export type UsagePacket = z.infer<typeof usagePacketSchema>;

/**
 * Classify the current page path. Only /app/<slug> and /store/<slug> can be
 * attributed to a company; everything else stays unattributed (slug null).
 */
export function classifyPath(pathname: string): { slug: string | null; source: UsageSource } {
  const store = /^\/store\/([^/]+)/.exec(pathname);
  if (store) return { slug: decodeURIComponent(store[1]).toLowerCase(), source: "store" };
  const app = /^\/app\/([^/]+)(\/.*)?$/.exec(pathname);
  if (app) {
    const rest = app[2] ?? "";
    const source: UsageSource = rest.startsWith("/produtos/cadastrar") ? "import" : "admin";
    return { slug: decodeURIComponent(app[1]).toLowerCase(), source };
  }
  return { slug: null, source: "other" };
}

/** Extract "bucket/path" from a public Storage URL; null when it isn't one. */
export function storagePublicPath(url: string): string | null {
  const m = /\/storage\/v1\/object\/public\/([^?#]+)/.exec(url);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

/**
 * Decide whether a resource timing entry for an image should count as a
 * potential transfer. Cache hits (transferSize 0 with a known body) are skipped.
 * When the browser hides sizes (cross-origin, both 0), we count it as potential.
 */
export function isPotentialImageTransfer(transferSize: number, decodedBodySize: number): boolean {
  return !(transferSize === 0 && decodedBodySize > 0);
}

/** Estimated image bytes: real file size of every distinct path seen. */
export function estimateImageBytes(paths: string[], sizes: Map<string, number>): { views: number; bytes: number } {
  const unique = Array.from(new Set(paths));
  let bytes = 0;
  let views = 0;
  for (const p of unique) {
    const s = sizes.get(p);
    if (s === undefined) continue; // unknown file → not counted (no invented values)
    views += 1;
    bytes += s;
  }
  return { views, bytes };
}

/** Pick a company hint from a server function input, without trusting it. */
export function companyHintFromInput(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  for (const k of ["companyId", "company_id", "_company", "slug"]) {
    const v = d[k];
    if (typeof v === "string" && v.length > 0 && v.length <= 80) return v;
  }
  return null;
}
