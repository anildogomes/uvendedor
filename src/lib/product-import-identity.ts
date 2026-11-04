export interface ProductIdentity {
  sku: string;
  brand: string | null;
  internal_code?: string;
}

export interface ExistingImportProduct extends ProductIdentity {
  id: string;
}

/** Use the same tuple as the database unique constraint; trim spreadsheet cells only. */
export function productIdentityKey(product: ProductIdentity): string {
  return JSON.stringify([product.sku, product.brand, product.internal_code ?? ""]);
}

export function deduplicateImport<T extends ProductIdentity>(products: T[]): T[] {
  const unique = new Map<string, T>();
  for (const product of products) unique.set(productIdentityKey(product), product);
  return Array.from(unique.values());
}

export function planProductImport<T extends ProductIdentity>(products: T[], existing: ExistingImportProduct[]) {
  const exact = new Map(existing.map((product) => [productIdentityKey(product), product]));
  const used = new Set<string>();
  // Reserve exact matches before attempting to attach a new internal code to a legacy row.
  for (const product of products) {
    const match = exact.get(productIdentityKey(product));
    if (match) used.add(match.id);
  }
  const entries = products.map((product) => {
    let match = exact.get(productIdentityKey(product));
    if (!match && product.internal_code) {
      const legacy = existing.filter((row) => row.sku === product.sku && row.brand === product.brand
        && !row.internal_code && !used.has(row.id));
      if (legacy.length === 1) match = legacy[0];
    }
    if (match) used.add(match.id);
    return { product, existingId: match?.id };
  });
  return { entries, toDelete: existing.filter((product) => !used.has(product.id)) };
}