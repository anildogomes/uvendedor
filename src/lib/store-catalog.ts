/**
 * Carregamento do catálogo da loja virtual.
 *
 * A mesma rotina é usada em dois lugares:
 *  - no loader da rota `/store/$slug` (SSR, sem sessão do visitante);
 *  - no navegador, depois que o lojista tem o acesso liberado (o SSR roda
 *    sem sessão, então em lojas restritas o catálogo chega vazio e precisa
 *    ser recarregado com o JWT do lojista).
 *
 * Toda a filtragem acontece no banco (RLS + view `store_catalog_public`),
 * respeitando o modo de acesso da loja (`companies.store_access_mode`).
 *
 * ATENÇÃO: a view `store_catalog_public` NÃO conhece a coluna
 * `visibilidade_precos` (novidade da fase "Visibilidade dos preços"). Por isso
 * a vitrine pública NÃO pode ler produtos/preços direto dela quando a regra
 * de visibilidade estiver ativa: use `src/lib/store-catalog-page.ts`, que usa
 * as RPCs mascaradas do banco (`obter_produtos_loja_pagina` /
 * `obter_produtos_loja_por_ids`).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { StoreProduct } from "@/lib/store-pagination";
import { readStoreMetaCache, writeStoreMetaCache } from "@/lib/store-browser-cache";

export type StoreSection = {
  id: string;
  title: string;
  product_ids: string[];
  position: number;
};

export type StoreCategoryOption = {
  id: string;
  label: string;
  parentId: string | null;
};

export type StoreCatalog = {
  featured: StoreProduct[];
  sections: StoreSection[];
  brands: string[];
  categories: StoreCategoryOption[];
  hiddenBrandKeys: string[];
  /**
   * Catálogo geral da loja: TODOS os produtos publicados na loja virtual,
   * independentemente de a loja ser pública ou privada e de existirem ou
   * não seções configuradas. Sempre lido do catálogo público do banco
   * (RLS + modo de acesso + mascaramento de preço).
   */
  products: StoreProduct[];
};

/**
 * Metadados da vitrine (seções, marcas, categorias e marcas ocultas).
 *
 * Não traz NENHUM preço: é seguro usar tanto no SSR quanto no navegador.
 */
export type StoreCatalogMeta = {
  sections: StoreSection[];
  brands: string[];
  categories: StoreCategoryOption[];
  hiddenBrandKeys: string[];
};

/** Chave de comparação de marcas (ignora acentos, caixa e espaços extras). */
export function normalizeBrandName(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR");
}

const PRODUCT_SELECT =
  "id, name, brand, category, description, price, stock, image_url, image_thumbnail_url, sku, internal_code";

/** Quantidade de produtos lidos por página do catálogo geral. */
const CATALOG_PAGE_SIZE = 1000;

/** Teto de produtos do catálogo geral lidos de uma vez (paginação). */
const CATALOG_MAX_PRODUCTS = 5000;

/**
 * Carrega apenas os metadados da vitrine (seções, marcas, categorias e
 * marcas ocultas). Nenhum preço é lido aqui.
 *
 * No navegador usa cache de localStorage (15 minutos): marcas, categorias e
 * seções mudam pouco e não precisam ser baixadas de novo a cada visita.
 */
export async function loadStoreCatalogMeta(
  client: SupabaseClient<any>,
  companyId: string,
): Promise<StoreCatalogMeta> {
  const cached = readStoreMetaCache<StoreCatalogMeta>(companyId);
  if (cached && Array.isArray(cached.categories)) return cached;

  const meta = await fetchStoreCatalogMeta(client, companyId);

  // Só guarda quando veio algo útil (evita fixar uma resposta vazia de erro).
  if (meta.brands.length || meta.categories.length || meta.sections.length) {
    writeStoreMetaCache(companyId, meta);
  }
  return meta;
}

/** Consulta os metadados da vitrine no banco (sem cache). */
async function fetchStoreCatalogMeta(
  client: SupabaseClient<any>,
  companyId: string,
): Promise<StoreCatalogMeta> {
  // Seções da vitrine
  const { data: sectionRows } = await client
    .from("storefront_sections")
    .select("id, title, product_ids, position")
    .eq("company_id", companyId)
    .order("position");
  const sections = ((sectionRows ?? []) as any[]) as StoreSection[];

  // Marcas: agregação no banco a partir do catálogo público (respeita o
  // modo de acesso). Fallback para a RPC legada caso a nova ainda não exista.
  let brands: string[] = [];
  const { data: facets, error: facetsError } = await client.rpc("store_catalog_facets", {
    _company: companyId,
  });
  if (!facetsError && facets) {
    const facetData = facets as { brands?: string[] } | null;
    brands = facetData?.brands ?? [];
  } else {
    const { data: legacyFacets, error: legacyError } = await client.rpc("company_catalog_facets", {
      _company: companyId,
    });
    if (legacyError) console.error("[store] company_catalog_facets:", legacyError);
    const facetData = legacyFacets as { brands?: string[] } | null;
    brands = facetData?.brands ?? [];
  }
  brands = [...brands].sort((a, b) => a.localeCompare(b));

  // Categorias hierárquicas do CRM
  type CategoryFacetRow = {
    category_id: string;
    name: string;
    parent_id: string | null;
    path: string;
    position: number;
    product_count: number;
  };
  let categoryRows: CategoryFacetRow[] = [];
  const { data: facetRows, error: categoriesError } = await client.rpc("store_category_facets", {
    _company: companyId,
  });
  if (categoriesError) console.error("[store] store_category_facets:", categoriesError);
  categoryRows = (facetRows ?? []) as CategoryFacetRow[];

  // Fallback 1: lê a tabela de categorias direto (quando a função ainda não
  // está aplicada no banco).
  if (!categoryRows.length) {
    const { data: directRows, error: directError } = await client
      .from("product_categories")
      .select("id, name, parent_id, position")
      .eq("company_id", companyId)
      .eq("is_active", true)
      .order("position");
    if (directError) console.error("[store] product_categories:", directError);
    categoryRows = ((directRows ?? []) as any[]).map((row) => ({
      category_id: row.id,
      name: row.name,
      parent_id: row.parent_id ?? null,
      path: row.name,
      position: row.position ?? 0,
      product_count: 0,
    }));
  }

  // Fallback 2: usa a categoria que o próprio produto tem gravada.
  const legacyCategories: string[] = [];
  if (!categoryRows.length) {
    const { data: legacyRows } = await client
      .from("store_catalog_public")
      .select("category")
      .eq("company_id", companyId)
      .not("category", "is", null)
      .limit(5000);
    for (const row of legacyRows ?? []) {
      const value = String((row as any).category ?? "").trim();
      if (value) legacyCategories.push(value);
    }
  }
  const legacyUnique = Array.from(new Set(legacyCategories)).sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );

  const categories: StoreCategoryOption[] = [
    ...categoryRows.map((category) => ({
      id: category.category_id,
      label: category.path,
      parentId: category.parent_id,
    })),
    ...legacyUnique.map((name) => ({ id: `legacy:${name}`, label: name, parentId: null })),
  ];

  // Marcas administradas no CRM (ocultas da loja)
  const { data: logoRows } = await client
    .from("brand_logos")
    .select("brand_name, hidden_from_store")
    .eq("company_id", companyId)
    .order("brand_name");
  const hiddenBrandKeys: string[] = [];
  (logoRows as any ?? []).forEach((l: any) => {
    if (typeof l.brand_name !== "string") return;
    const key = normalizeBrandName(l.brand_name.trim().replace(/\s+/g, " "));
    if (!key) return;
    if (l.hidden_from_store === true) hiddenBrandKeys.push(key);
  });

  return { sections, brands, categories, hiddenBrandKeys };
}

/**
 * Carrega o catálogo visível da loja: seções, produtos em destaque, marcas,
 * categorias e marcas ocultas.
 *
 * ATENÇÃO (leitura legada): usa a view `store_catalog_public`, que não
 * aplica a regra `visibilidade_precos`. A vitrine pública deve usar
 * `src/lib/store-catalog-page.ts` no lugar desta função.
 */
export async function loadStoreCatalog(
  client: SupabaseClient<any>,
  companyId: string,
): Promise<StoreCatalog> {
  const { sections, brands, categories, hiddenBrandKeys } = await loadStoreCatalogMeta(
    client,
    companyId,
  );

  // Produtos referenciados nas seções (o catálogo pode ter centenas de milhares)
  const ids = Array.from(new Set(sections.flatMap((s) => s.product_ids ?? [])));
  const featured: StoreProduct[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const slice = ids.slice(i, i + 200);
    const { data } = await client
      .from("store_catalog_public")
      .select(PRODUCT_SELECT)
      .eq("company_id", companyId)
      .in("id", slice);
    if (data) featured.push(...(data as StoreProduct[]));
  }

  // Catálogo geral da loja: a vitrine precisa listar TODOS os produtos
  // publicados (e não só os que estão nas seções). A leitura é feita na view
  // `store_catalog_public`, que já aplica RLS, o modo de acesso da loja e o
  // mascaramento de preço (loja privada).
  // A leitura é paginada para não truncar catálogos grandes.
  const products: StoreProduct[] = [];
  let offset = 0;
  while (products.length < CATALOG_MAX_PRODUCTS) {
    const { data: catalogRows, error: catalogError } = await client
      .from("store_catalog_public")
      .select(PRODUCT_SELECT)
      .eq("company_id", companyId)
      .order("sku", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + CATALOG_PAGE_SIZE - 1);
    if (catalogError) {
      console.error("[store] store_catalog_public (catálogo geral):", catalogError);
      break;
    }
    const rows = (catalogRows ?? []) as StoreProduct[];
    products.push(...rows);
    if (rows.length < CATALOG_PAGE_SIZE) break;
    offset += CATALOG_PAGE_SIZE;
  }

  return { featured, sections, brands, categories, hiddenBrandKeys, products };
}
