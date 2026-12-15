/**
 * Sanitização dos termos de busca usados nos filtros .or() do PostgREST.
 *
 * Sem isso, caracteres especiais digitados pelo visitante (aspas, vírgulas,
 * parênteses, barra invertida ou %) entram na string do filtro e podem alterar a
 * consulta enviada ao banco, vazando dados de outras empresas.
 */

/** Remove caracteres que quebram a sintaxe de filtros do PostgREST. */
export function sanitizeSearchToken(token: string): string {
  return token
    .replace(/[\\%_,()"']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Monta o filtro .or() de busca por texto (descrição, sku, marca, categoria)
 * a partir de tokens já sanitizados.
 */
export function buildSearchOrFilter(tokens: string[]): string {
  const clauses = tokens
    .map((token) => sanitizeSearchToken(token))
    .filter((token) => token.length > 0)
    .map(
      (safe) =>
        `name.ilike.%${safe}%,sku.ilike.%${safe}%,brand.ilike.%${safe}%,category.ilike.%${safe}%,description.ilike.%${safe}%`,
    )
    .map((fields) => `or(${fields})`);
  return clauses.length ? `and(${clauses.join(",")})` : "";
}
