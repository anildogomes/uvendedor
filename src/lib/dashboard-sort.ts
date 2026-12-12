/**
 * Ordenação da lista de produtos do dashboard do CRM.
 *
 * A mesma rotina é usada na tela (grade/lista) e na geração do catálogo
 * em PDF, garantindo que a impressão respeite exatamente a ordenação
 * escolhida pelo usuário (Referência A–Z/Z–A, Descrição A–Z/Z–A,
 * Marca A–Z/Z–A, Menor/Maior preço).
 */

export type SortableProduct = {
  name: string;
  sku?: string | null;
  brand?: string | null;
  price: number | string | null;
};

/** Aplica a ordenação escolhida, sem alterar o array original. */
export function applySortToList<T extends SortableProduct>(list: T[], sortBy: string): T[] {
  const sorted = [...list];
  switch (sortBy) {
    case "sku_asc": return sorted.sort((a, b) => (a.sku || "").localeCompare(b.sku || ""));
    case "sku_desc": return sorted.sort((a, b) => (b.sku || "").localeCompare(a.sku || ""));
    case "name_asc": return sorted.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    case "name_desc": return sorted.sort((a, b) => (b.name || "").localeCompare(a.name || ""));
    case "brand_asc": return sorted.sort((a, b) => (a.brand || "").localeCompare(b.brand || ""));
    case "brand_desc": return sorted.sort((a, b) => (b.brand || "").localeCompare(a.brand || ""));
    case "price_asc": return sorted.sort((a, b) => Number(a.price) - Number(b.price));
    case "price_desc": return sorted.sort((a, b) => Number(b.price) - Number(a.price));
    default: return sorted;
  }
}

/**
 * Aplica o percentual da lista de preços selecionada sobre os preços.
 * `INCREASE` soma o percentual; qualquer outro tipo (incluindo
 * `DECREASE`) subtrai — é a mesma regra exibida na grade do dashboard.
 */
export function applyPriceListAdjustment<T extends { price: number | string | null }>(
  products: T[],
  priceList: { adjustment_type: string | null; adjustment_percent: number | null } | null | undefined,
): T[] {
  if (!priceList || !priceList.adjustment_percent) return products;
  const percent = Number(priceList.adjustment_percent);
  const isDecrease = (priceList.adjustment_type || "").toUpperCase() === "DECREASE";
  const multiplier = isDecrease ? 1 - percent / 100 : 1 + percent / 100;
  return products.map((p) => ({ ...p, price: Number(p.price) * multiplier }));
}
