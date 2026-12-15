/**
 * Busca por texto da loja virtual com o mesmo critério do CRM:
 * todas as palavras digitadas precisam casar com o produto (E lógico entre
 * os termos), e os produtos mais relevantes ficam no topo.
 *
 * Sem isso, o banco devolvia qualquer produto que tivesse UMA das palavras
 * ("CALOTA ELITTE" trazia "lampada elitte" e "tapete elitte"), ordenados
 * apenas por referência.
 */

export type StoreSearchProduct = {
  name?: string | null;
  sku?: string | null;
  brand?: string | null;
  category?: string | null;
  description?: string | null;
};

/** Minúsculas e sem acentos, para comparar texto digitado com o cadastro. */
export function normalizeSearchText(value: string | null | undefined): string {
  return (value ?? "")
    .toString()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Separa o termo digitado em palavras já normalizadas. */
export function searchTokens(query: string): string[] {
  return normalizeSearchText(query)
    .split(/\s+/)
    .filter(Boolean);
}

/** O produto só entra no resultado se TODAS as palavras digitadas casarem. */
export function matchesAllSearchTokens(product: StoreSearchProduct, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const haystack = normalizeSearchText(
    [product.name, product.sku, product.brand, product.category, product.description]
      .filter(Boolean)
      .join(" "),
  );
  return tokens.every((token) => haystack.includes(token));
}

/**
 * Filtra pelos termos (E lógico) e ordena por relevância:
 * descrição exata/que começa pelo termo > descrição contém o termo > referência.
 */
export function rankStoreSearchResults<T extends StoreSearchProduct>(
  products: T[],
  query: string,
): T[] {
  const tokens = searchTokens(query);
  if (tokens.length === 0) return products;
  const phrase = tokens.join(" ");

  const scored = products
    .filter((product) => matchesAllSearchTokens(product, tokens))
    .map((product) => {
      const name = normalizeSearchText(product.name);
      const sku = normalizeSearchText(product.sku);
      const brand = normalizeSearchText(product.brand);
      const category = normalizeSearchText(product.category);
      const description = normalizeSearchText(product.description);

      let score = 0;
      // Descrição (nome do produto)
      if (name === phrase) score += 10000;
      else if (name.startsWith(phrase)) score += 5000;
      else if (name.includes(phrase)) score += 3000;
      if (tokens.every((token) => name.includes(token))) score += 1200;
      // Referência (SKU)
      if (sku === phrase) score += 4000;
      else if (sku.startsWith(phrase)) score += 2000;
      else if (sku.includes(phrase)) score += 1000;
      // Palavras isoladas: mais peso quando aparecem já no início do nome
      for (const token of tokens) {
        if (name.startsWith(token)) score += 40;
        else if (name.includes(token)) score += 20;
        if (sku.includes(token)) score += 10;
      }
      if (brand.includes(phrase)) score += 60;
      if (category.includes(phrase)) score += 30;
      if (description.includes(phrase)) score += 10;

      return { product, score, name, sku };
    });

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.name.localeCompare(b.name, "pt-BR") ||
      a.sku.localeCompare(b.sku, "pt-BR"),
  );

  return scored.map((entry) => entry.product);
}
