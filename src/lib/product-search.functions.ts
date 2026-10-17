import { supabase } from "@/integrations/supabase/client";

export type ProductSearchResult = {
  id: string;
  name: string;
  sku: string | null;
  brand: string | null;
  category: string | null;
  description: string | null;
  price: number;
  stock: number | null;
  image_url: string | null;
  hidden: boolean;
  company_id: string;
};

/**
 * Busca produtos por empresa — mesma lógica da loja virtual:
 * - Exclui produtos e marcas ocultos em todas as pesquisas de seleção.
 * - Cada token gera um OR (name, sku, brand, category, description) acumulado
 * - Tokens são combinados com AND (todos precisam bater)
 * - Busca parcial ou integral em todos os campos
 *
 * NÃO limita resultados — retorna TODOS os produtos que matching.
 *
 * @param companyId  UUID da empresa
 * @param query      Texto digitado pelo usuário (será tokenizado por espaços)
 * @param options.hideHidden  Omite produtos hidden=true (padrão: false)
 * @param options.stockFilter  'available' = só com estoque > 0
 * @param options.brandFilter  Filtrar por marca exata (opcional)
 */
export async function sharedProductSearch(
  companyId: string,
  query: string,
  options: {
    hideHidden?: boolean;
    stockFilter?: "available" | "all";
    brandFilter?: string | null;
  } = {},
): Promise<ProductSearchResult[]> {
  const { hideHidden = false, stockFilter = "all", brandFilter = null } = options;

  const tokens = (query ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  let req = supabase
    .from("visible_products")
    .select("id, name, sku, brand, category, description, price, stock, image_url, hidden, company_id")
    .eq("company_id", companyId);

  // Aplica filtro de ocultos
  if (hideHidden) {
    req = req.eq("hidden", false);
  }

  // Filtro de estoque
  if (stockFilter === "available") {
    req = req.gt("stock", 0);
  }

  // Filtro por marca
  if (brandFilter && brandFilter !== "__all") {
    req = req.eq("brand", brandFilter);
  }

  // Busca por tokens: cada token gera OR em múltiplos campos (mesmo padrão da loja virtual)
  // Cada .or() é acumulado na query — o resultado é AND entre tokens e OR entre campos
  if (tokens.length > 0) {
    for (const tok of tokens) {
      const safe = tok.replace(/[,()]/g, " ");
      req = req.or(
        `name.ilike.%${safe}%,sku.ilike.%${safe}%,brand.ilike.%${safe}%,category.ilike.%${safe}%,description.ilike.%${safe}%`,
      );
    }
  }

  // Ordena por nome — sem limite
  req = req.order("name");

  const { data, error } = await req;

  if (error) {
    console.error("[productSearch]", error);
    return [];
  }

  return (data ?? []) as ProductSearchResult[];
}

/**
 * Carrega todas as marcas distintas dos produtos de uma empresa.
 * Usado para popular o dropdown de filtro de marcas.
 */
export async function loadCompanyBrands(companyId: string, includeHidden = false): Promise<string[]> {
  const { fetchAllRows } = await import("./fetch-all-rows");
  const data = await fetchAllRows<{ brand: string | null }>(() => {
    let req = supabase
      .from("visible_products")
      .select("id, brand")
      .eq("company_id", companyId)
      .not("brand", "is", null)
      .not("brand", "eq", "");
    if (!includeHidden) req = req.eq("hidden", false);
    return req;
  }).catch(() => null);

  if (!data) return [];

  return Array.from(
    new Set(
      data
        .map((r) => r.brand)
        .filter((v): v is string => !!v && String(v).trim() !== ""),
    ),
  ).sort((a, b) => a.localeCompare(b));
}
