/**
 * Leitura paginada e mascarada do catálogo da loja virtual.
 *
 * A vitrine pública NÃO pode ler o preço direto da tabela/view de produtos:
 * a regra `companies.visibilidade_precos` ('publica' | 'privada') precisa ser
 * aplicada NO BANCO, para que o preço nunca chegue ao navegador de quem não
 * tem acesso aprovado.
 *
 * Por isso usamos as RPCs mascaradas:
 *  - `obter_produtos_loja_pagina` → página do catálogo (busca + filtros +
 *    paginação por offset + `total_count`);
 *  - `obter_produtos_loja_por_ids` → produtos de seções/destaques;
 *  - `loja_visibilidade_precos`     → modo de visibilidade da loja;
 *  - `loja_meu_acesso`              → status de acesso do visitante logado.
 *
 * Se as RPCs ainda não existirem no banco (migration não aplicada), caímos
 * para o caminho legado (view `store_catalog_public`), preservando o
 * comportamento atual da loja.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { StoreProduct } from "@/lib/store-pagination";
import { buildSearchOrFilter } from "@/lib/store-search-query";
import {
  PRICE_VISIBILITY_PUBLIC,
  PRICE_VISIBILITY_PRIVATE,
  type PriceVisibilityMode,
} from "@/lib/store-price-visibility-mode";

/** Status de acesso do visitante a uma loja com preços privados. */
export type StoreAccessStatus = "pendente" | "aprovado" | "recusado" | "bloqueado";

/** Linha devolvida pelas RPCs mascaradas do catálogo. */
export type MaskedStoreProduct = StoreProduct & {
  price: number | null;
  stock: number | null;
  image_thumbnail_url?: string | null;
  total_count?: number | null;
};

export type StoreProductPage = {
  products: MaskedStoreProduct[];
  /** Total de itens do filtro (vem do banco em `total_count`). */
  total: number | null;
  /** `true` quando a página veio da RPC mascarada do banco. */
  masked: boolean;
};

export type StoreProductPageOptions = {
  /** Texto de busca (o banco tokeniza e casa em nome/marca/sku/categoria). */
  search?: string | null;
  brand?: string | null;
  /** Categoria textual (legado) do produto. */
  category?: string | null;
  /** Categoria hierárquica do CRM (uuid) — o banco inclui as subcategorias. */
  categoryId?: string | null;
  ids?: string[] | null;
  order?: string | null;
  /** `true` (padrão) lista apenas produtos com estoque > 0. */
  onlyStock?: boolean;
  limit?: number;
  offset?: number;
  /**
   * No caminho legado (RPC ausente no banco) os preços chegam sem máscara.
   * Com `true`, o fallback legado zera os preços para não vazar valor
   * de loja com preços privados.
   */
  maskLegacyPrices?: boolean;
};

/** Tamanho padrão de cada página do catálogo carregada no navegador. */
export const STORE_PAGE_SIZE = 60;

/** Colunas lidas da view legada (fallback). */
const LEGACY_SELECT =
  "id, name, brand, category, description, price, stock, image_url, image_thumbnail_url, sku";

function normalizeToken(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toLocaleLowerCase("pt-BR");
}

/** Remove acentos/pontuação, para busca tolerante no fallback legado. */
function legacySearchMatch(row: any, term: string): boolean {
  const needle = normalizeToken(term);
  if (!needle) return true;
  const haystack = [row?.name, row?.brand, row?.category, row?.sku, row?.description]
    .map((v) => normalizeToken(String(v ?? "")))
    .join(" ");
  return haystack.includes(needle);
}

/**
 * Lê uma página do catálogo usando a RPC mascarada.
 *
 * Fallback (RPC ausente): view `store_catalog_public` paginada, com busca e
 * filtros aplicados no cliente (comportamento legado).
 */
export async function fetchStoreProductPage(
  client: SupabaseClient<any>,
  companyId: string,
  options: StoreProductPageOptions = {},
): Promise<StoreProductPage> {
  const limit = Math.max(1, Math.min(options.limit ?? STORE_PAGE_SIZE, 200));
  const offset = Math.max(0, options.offset ?? 0);

  const { data, error } = await client.rpc("obter_produtos_loja_pagina", {
    p_empresa_id: companyId,
    p_busca: options.search?.trim() ? options.search.trim() : null,
    p_marca: options.brand?.trim() ? options.brand.trim() : null,
    p_categoria: options.category?.trim() ? options.category.trim() : null,
    p_categoria_id: options.categoryId ? options.categoryId : null,
    p_ids: options.ids?.length ? options.ids : null,
    p_ordem: options.order ?? "sku_asc",
    p_somente_estoque: options.onlyStock !== false,
    p_limite: limit,
    p_offset: offset,
  });

  if (!error && Array.isArray(data)) {
    const rows = data as MaskedStoreProduct[];
    const total =
      typeof rows[0]?.total_count === "number"
        ? Number(rows[0].total_count)
        : rows.length + offset;
    return {
      products: rows.map((row) => ({
        ...row,
        price: row.price == null ? null : Number(row.price),
      })),
      total,
      masked: true,
    };
  }

  // ---- Fallback legado (migration ainda não aplicada) ----
  const legacy = await fetchLegacyPage(client, companyId, options, limit, offset);
  return legacy;
}

async function fetchLegacyPage(
  client: SupabaseClient<any>,
  companyId: string,
  options: StoreProductPageOptions,
  limit: number,
  offset: number,
): Promise<StoreProductPage> {
  let query = client
    .from("store_catalog_public")
    .select(LEGACY_SELECT)
    .eq("company_id", companyId)
    .order("sku", { ascending: true })
    .order("id", { ascending: true });

  if (options.brand) query = query.eq("brand", options.brand);
  if (options.category) query = query.eq("category", options.category);
  if (options.ids?.length) query = query.in("id", options.ids);

  const terms = String(options.search ?? "")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
  // Mesmo critério do CRM: TODAS as palavras digitadas precisam casar. Um
  // `.or()` por palavra, encadeados (E lógico), já no banco — antes a busca
  // filtrava depois do range e a página podia vir vazia.
  for (const term of terms) {
    const orFilter = buildSearchOrFilter([term]);
    if (orFilter) query = query.or(orFilter);
  }

  const { data, error } = await query.range(offset, offset + limit - 1);
  if (error) {
    console.error("[store] obter_produtos_loja_pagina indisponível:", error);
    return { products: [], total: null, masked: false };
  }

  let rows = (data ?? []) as MaskedStoreProduct[];
  const total = rows.length ? offset + rows.length : 0;

  if (terms.length) {
    rows = rows.filter((row) => terms.every((term) => legacySearchMatch(row, term)));
  }

  const mask = options.maskLegacyPrices === true;
  return {
    products: rows.map((row) => ({
      ...row,
      price: mask ? null : row.price == null ? null : Number(row.price),
    })),
    total,
    masked: false,
  };
}

/**
 * Busca produtos específicos (seções/destaques) pela RPC mascarada, com
 * fallback para a view legada.
 */
export async function fetchStoreProductsByIds(
  client: SupabaseClient<any>,
  companyId: string,
  ids: string[],
  options: { maskLegacyPrices?: boolean } = {},
): Promise<MaskedStoreProduct[]> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (!uniqueIds.length) return [];

  const { data, error } = await client.rpc("obter_produtos_loja_por_ids", {
    p_empresa_id: companyId,
    p_ids: uniqueIds,
  });

  if (!error && Array.isArray(data)) {
    const rows = data as MaskedStoreProduct[];
    const byId = new Map(rows.map((row) => [row.id, row]));
    // Mantém a ordem dos ids configurados pelo gestor.
    return uniqueIds
      .map((id) => byId.get(id))
      .filter(Boolean)
      .map((row) => ({
        ...(row as MaskedStoreProduct),
        price: (row as MaskedStoreProduct).price == null ? null : Number((row as MaskedStoreProduct).price),
      }));
  }

  const out: MaskedStoreProduct[] = [];
  for (let i = 0; i < uniqueIds.length; i += 200) {
    const slice = uniqueIds.slice(i, i + 200);
    const { data: legacyRows } = await client
      .from("store_catalog_public")
      .select(LEGACY_SELECT)
      .eq("company_id", companyId)
      .in("id", slice);
    if (legacyRows) out.push(...(legacyRows as MaskedStoreProduct[]));
  }
  const mask = options.maskLegacyPrices === true;
  return out.map((row) => ({
    ...row,
    price: mask ? null : row.price == null ? null : Number(row.price),
  }));
}

/**
 * Lê o modo de visibilidade de preços da loja, tolerante à migration ausente.
 *
 * Usa a RPC `loja_visibilidade_precos` (executável por `anon`, ou seja,
 * funciona na vitrine pública sem sessão).
 */
export async function readStorePriceVisibility(
  client: SupabaseClient<any>,
  companyId: string,
): Promise<PriceVisibilityMode> {
  if (!companyId) return PRICE_VISIBILITY_PUBLIC;

  try {
    const { data, error } = await client.rpc("loja_visibilidade_precos", {
      p_empresa_id: companyId,
    });
    if (!error && data != null) {
      return String(data) === PRICE_VISIBILITY_PRIVATE
        ? PRICE_VISIBILITY_PRIVATE
        : PRICE_VISIBILITY_PUBLIC;
    }
  } catch {
    /* ignora: fallback abaixo */
  }

  // Coluna direta: pode exigir privilégio de SELECT (anon costuma ter).
  try {
    const { data, error } = await client
      .from("companies")
      .select("visibilidade_precos")
      .eq("id", companyId)
      .maybeSingle();
    if (!error && data != null) {
      return String((data as any)?.visibilidade_precos) === PRICE_VISIBILITY_PRIVATE
        ? PRICE_VISIBILITY_PRIVATE
        : PRICE_VISIBILITY_PUBLIC;
    }
  } catch {
    /* ignora: fallback abaixo */
  }

  return PRICE_VISIBILITY_PUBLIC;
}

/**
 * Lê o status de acesso do visitante autenticado à loja.
 *
 * Retorna `null` quando: o visitante não está autenticado, não tem registro
 * em `acessos_loja` ou a tabela/RPC ainda não existe no banco.
 */
export async function fetchMyStoreAccess(
  client: SupabaseClient<any>,
  companyId: string,
): Promise<StoreAccessStatus | null> {
  if (!companyId) return null;

  try {
    const { data, error } = await client.rpc("loja_meu_acesso", {
      p_empresa_id: companyId,
    });
    if (!error && data != null) {
      const value = String(data).trim().toLowerCase();
      if (
        value === "pendente" ||
        value === "aprovado" ||
        value === "recusado" ||
        value === "bloqueado"
      ) {
        return value as StoreAccessStatus;
      }
    }
  } catch {
    /* ignora: sem status conhecido */
  }

  return null;
}
