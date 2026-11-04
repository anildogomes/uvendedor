/**
 * Identidade de produto na importação XLSX: referência (SKU) + marca + outro código interno.
 * Espelha a restrição única do banco (company_id, sku, brand, internal_code) NULLS NOT DISTINCT.
 */
export interface ProductIdentity {
  sku: string;
  brand: string | null;
  internal_code?: string | null;
}

export function productIdentityKey(p: ProductIdentity): string {
  const brand = p.brand && p.brand.trim() ? p.brand.trim() : null;
  return JSON.stringify([p.sku.trim(), brand, (p.internal_code ?? "").trim()]);
}

/** Mantém apenas a última linha de cada identidade (duplicados na planilha não são aceitos). */
export function dedupeByIdentity<T extends ProductIdentity>(rows: T[]): T[] {
  const map = new Map<string, T>();
  for (const r of rows) map.set(productIdentityKey(r), r);
  return Array.from(map.values());
}

export function identityLabel(p: ProductIdentity): string {
  const parts = [p.sku, p.brand || "sem marca"];
  if (p.internal_code) parts.push(p.internal_code);
  return parts.join(" · ");
}
