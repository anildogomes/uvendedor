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
 * Busca produtos por empresa com busca completa:
 * - código (SKU)
 * - descrição (nome, category, description)
 * - marca (brand)
 * - referência (sku, brand)
 *
 * NÃO limita resultados — retorna TODOS os produtos que matching.
 * Para catálogos grandes (150k, 300k+) pode demorar mais na primeira
 * chamada; subsequent calls benefit from CDN/browser caching.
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

  let req = supabase
    .from("products")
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

  // Busca por tokens: divide o query em palavras e busca todas no OR
  const tokens = (query ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => t.replace(/[,()]/g, " "));

  if (tokens.length > 0) {
    // Busca por nome, SKU, marca, categoria e descrição
    const orExpr = tokens
      .flatMap((tok) => [
        `name.ilike.%${tok}%`,
        `sku.ilike.%${tok}%`,
        `brand.ilike.%${tok}%`,
        `category.ilike.%${tok}%`,
        `description.ilike.%${tok}%`,
      ])
      .join(",");
    req = req.or(orExpr);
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
  let req = supabase
    .from("products")
    .select("brand")
    .eq("company_id", companyId)
    .not("brand", "is", null)
    .not("brand", "eq", "");

  if (!includeHidden) {
    req = req.eq("hidden", false);
  }

  const { data } = await req;

  if (!data) return [];

  return Array.from(
    new Set(
      data
        .map((r: any) => r.brand)
        .filter((v: any): v is string => !!v && String(v).trim() !== ""),
    ),
  ).sort((a, b) => a.localeCompare(b));
}
