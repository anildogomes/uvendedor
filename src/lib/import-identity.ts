/**
 * Identidade de produto na importação XLSX: referência (SKU) + marca + código interno.
 * Linhas com as três partes iguais são duplicadas (fica só a última);
 * basta uma parte diferente (ex.: código interno) para virar outro produto.
 */
export interface ProductIdentity {
  sku: string;
  brand: string | null | undefined;
  internal_code: string | null | undefined;
}

const norm = (v: string | null | undefined): string => String(v ?? "").trim().toLowerCase();

export function productIdentityKey(p: ProductIdentity): string {
  return [norm(p.sku), norm(p.brand), norm(p.internal_code)].join("\u0001");
}

export function identityLabel(p: ProductIdentity): string {
  const parts = [p.sku, p.brand ?? "", p.internal_code ?? ""].map((s) => String(s).trim());
  return parts.filter(Boolean).join(" · ");
}

/** Remove duplicados da planilha mantendo a última ocorrência de cada identidade. */
export function dedupeByIdentity<T extends ProductIdentity>(rows: T[]): { unique: T[]; duplicates: number } {
  const map = new Map<string, T>();
  for (const r of rows) map.set(productIdentityKey(r), r);
  const unique = Array.from(map.values());
  return { unique, duplicates: rows.length - unique.length };
}
