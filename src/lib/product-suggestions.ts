export interface SuggestedProduct {
  id: string;
  name: string;
  sku: string;
  brand: string | null;
  image_url: string | null;
}

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim();
}

/** Rank already-authorized search results; never introduce products outside the active filters. */
export function productSuggestions<T extends SuggestedProduct>(products: T[], query: string, limit = 6): T[] {
  const term = normalize(query);
  if (!term || limit <= 0) return [];
  const tokens = term.split(/\s+/);
  const score = (product: T): number => {
    const sku = normalize(product.sku);
    const name = normalize(product.name);
    const text = `${name} ${sku} ${normalize(product.brand ?? "")}`;
    if (sku === term) return 100;
    if (name === term) return 90;
    if (sku.startsWith(term)) return 80;
    if (name.startsWith(term)) return 70;
    if (name.includes(term)) return 60;
    return tokens.every((token) => text.includes(token)) ? 40 : 0;
  };
  return Array.from(new Map(products.map((product) => [product.id, product])).values())
    .map((product) => ({ product, score: score(product) }))
    .sort((a, b) => b.score - a.score || a.product.name.localeCompare(b.product.name, "pt-BR"))
    .slice(0, limit)
    .map(({ product }) => product);
}