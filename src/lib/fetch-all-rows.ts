/**
 * Busca TODAS as linhas de uma consulta, paginando em blocos.
 * O banco devolve no máximo 1000 linhas por requisição; sem paginação,
 * listas de marcas/categorias ficavam incompletas em catálogos grandes.
 *
 * `build` deve retornar uma nova query (ex.: supabase.from(...).select(...).eq(...)).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchAllRows<T = any>(build: () => any, pageSize = 1000): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; from < 200000; from += pageSize) {
    const { data, error } = await build().order("id").range(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    all.push(...rows);
    if (rows.length < pageSize) break;
  }
  return all;
}
