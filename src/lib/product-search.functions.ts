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
 * - código (SKU) — busca parcial ou integral
 * - descrição (nome, category, description)
 * - marca (brand)
 * - referência (sku, brand)
 * - conversões de produtos (original_sku, equivalent_sku)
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

  const tokens = (query ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => t.replace(/[,()]/g, " "));

  // Se há query, busca primeiro as conversões para encontrar SKUs equivalentes
  let conversionSkus: string[] = [];
  if (tokens.length > 0) {
    const { data: convData } = await supabase
      .from("product_conversions")
      .select("original_sku, equivalent_sku")
      .eq("company_id", companyId)
      .or(`original_sku.ilike.%${tokens[0]}%,equivalent_sku.ilike.%${tokens[0]}%`);

    if (convData && convData.length > 0) {
      // Coleta todos os SKUs de conversões que batem com a busca
      const matchedSkus = new Set<string>();
      for (const conv of convData) {
        // Verifica se o token bate com original ou equivalent
        const tokenLower = tokens[0].toLowerCase();
        const origMatch = conv.original_sku?.toLowerCase().includes(tokenLower);
        const equivMatch = conv.equivalent_sku?.toLowerCase().includes(tokenLower);
        if (origMatch || equivMatch) {
          if (conv.original_sku) matchedSkus.add(conv.original_sku.toLowerCase());
          if (conv.equivalent_sku) matchedSkus.add(conv.equivalent_sku.toLowerCase());
        }
      }
      conversionSkus = Array.from(matchedSkus);
    }
  }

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
  if (tokens.length > 0) {
    // Componentes da busca
    const searchComponents: string[] = [];

    // Nome, SKU, marca, categoria e descrição
    const productFields = tokens.flatMap((tok) => [
      `name.ilike.%${tok}%`,
      `sku.ilike.%${tok}%`,
      `brand.ilike.%${tok}%`,
      `category.ilike.%${tok}%`,
      `description.ilike.%${tok}%`,
    ]);
    searchComponents.push(...productFields);

    // Adiciona SKUs de conversões encontradas
    if (conversionSkus.length > 0) {
      const conversionSearches = conversionSkus.map((sku) => `sku.ilike.%${sku}%`);
      searchComponents.push(...conversionSearches);
    }

    req = req.or(searchComponents.join(","));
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
