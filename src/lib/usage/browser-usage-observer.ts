/**
 * Centralized, passive browser observer. It wraps window.fetch once and only
 * looks at calls to the Supabase URL: the original Response is returned
 * untouched; sizes are read from a clone in the background. Image loads from
 * public Storage are seen via PerformanceObserver (no change to delivery).
 * Totals are batched and sent to the server roughly once per minute.
 */
import { classifyPath, isPotentialImageTransfer, storagePublicPath, type UsageSource } from "./usage-packet";

type Bucket = { slug: string | null; source: UsageSource; requests: number; bytesSent: number; bytesReceived: number; images: string[] };

const FLUSH_MS = 60_000;
let installed = false;

export function installBrowserUsageObserver(send: (packet: unknown) => Promise<unknown>): void {
  if (installed || typeof window === "undefined" || typeof window.fetch !== "function") return;
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!base) return;
  installed = true;

  const clientKey = getClientKey();
  const buckets = new Map<string, Bucket>();
  const seenImages = new Set<string>();

  const bucketFor = (source?: UsageSource): Bucket => {
    const c = classifyPath(window.location.pathname);
    const src = source ?? c.source;
    const slug = src === "auth" ? null : c.slug;
    const key = `${slug ?? ""}|${src}`;
    let b = buckets.get(key);
    if (!b) {
      b = { slug, source: src, requests: 0, bytesSent: 0, bytesReceived: 0, images: [] };
      buckets.set(key, b);
    }
    return b;
  };

  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const response = await original(input, init);
    try {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith(base) && !url.includes("/storage/v1/object/public/")) {
        const b = bucketFor(url.includes("/auth/v1/") ? "auth" : undefined);
        b.requests += 1;
        b.bytesSent += bodySize(init?.body);
        const len = Number(response.headers.get("content-length"));
        if (Number.isFinite(len) && len > 0) {
          b.bytesReceived += len;
        } else if (response.body) {
          // Read a clone in the background; the caller's response is not touched.
          response.clone().arrayBuffer().then((buf) => { b.bytesReceived += buf.byteLength; }).catch(() => {});
        }
      }
    } catch {
      /* never interfere with the request */
    }
    return response;
  };

  try {
    const po = new PerformanceObserver((list) => {
      for (const e of list.getEntries() as PerformanceResourceTiming[]) {
        const path = storagePublicPath(e.name);
        if (!path || seenImages.has(path)) continue; // repeat views in this session are ignored
        if (!isPotentialImageTransfer(e.transferSize, e.decodedBodySize)) continue; // cache hit
        seenImages.add(path);
        const b = bucketFor();
        if (b.images.length < 300) b.images.push(path);
      }
    });
    po.observe({ type: "resource", buffered: true });
  } catch {
    /* PerformanceObserver unavailable → images not estimated */
  }

  const flush = () => {
    const pending = Array.from(buckets.values()).filter((b) => b.requests > 0 || b.images.length > 0);
    buckets.clear();
    for (const b of pending) {
      const packet = {
        packetId: crypto.randomUUID(),
        clientKey,
        slug: b.slug,
        source: b.source,
        requests: Math.min(b.requests, 5_000),
        bytesSent: Math.min(Math.round(b.bytesSent), 500 * 1024 * 1024),
        bytesReceived: Math.min(Math.round(b.bytesReceived), 500 * 1024 * 1024),
        images: b.images.slice(0, 300),
      };
      // Sent through the original fetch path of the server function; failures are dropped silently.
      send(packet).catch(() => {});
    }
  };

  window.setInterval(flush, FLUSH_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
}

function bodySize(body: BodyInit | null | undefined): number {
  if (!body) return 0;
  if (typeof body === "string") return new TextEncoder().encode(body).length;
  if (body instanceof Blob) return body.size;
  if (body instanceof ArrayBuffer) return body.byteLength;
  if (ArrayBuffer.isView(body)) return body.byteLength;
  return 0; // FormData/streams: size unknown → not counted
}

function getClientKey(): string {
  try {
    const k = sessionStorage.getItem("uv_usage_ck");
    if (k) return k;
    const n = crypto.randomUUID();
    sessionStorage.setItem("uv_usage_ck", n);
    return n;
  } catch {
    return crypto.randomUUID();
  }
}
