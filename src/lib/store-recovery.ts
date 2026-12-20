const ALLOWED_RECOVERY_HOSTS = new Set([
  "uvendedor.com",
  "www.uvendedor.com",
  "uvendedor.lovable.app",
  "id-preview--02dededf-4ace-49b4-b869-87e61686a36d.lovable.app",
]);

/** Aceita somente origens HTTPS conhecidas do SaaS (ou o servidor local). */
export function safeStoreRecoveryOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return null;
    if (!local && !ALLOWED_RECOVERY_HOSTS.has(url.hostname)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function storeRecoveryPath(slug?: string | null): string {
  const cleanSlug = slug?.trim() ?? "";
  return `/redefinir-senha${cleanSlug ? `?slug=${encodeURIComponent(cleanSlug)}` : ""}`;
}
