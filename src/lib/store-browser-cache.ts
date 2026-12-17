/**
 * Cache no navegador (localStorage) para os dados da loja virtual que mudam
 * pouco: metadados da vitrine (marcas, categorias, seções, marcas ocultas) e
 * os dados da própria loja (nome, logo, cores, modo de acesso).
 *
 * Objetivo: reduzir egress do Supabase. Numa nova visita ou navegação entre
 * páginas da loja, o navegador reaproveita o último resultado por alguns
 * minutos em vez de repetir as consultas (RPCs de facetas, seções, marcas e
 * a linha da empresa).
 *
 * Regras:
 *  - Só funciona no navegador (no SSR não há localStorage e nada é cacheado).
 *  - TTL curto (minutos), então alterações no painel aparecem em seguida.
 *  - Toda falha de leitura/gravação (modo privado, cota cheia, JSON inválido)
 *    é ignorada: a loja segue funcionando sem cache.
 *  - Nunca guarda sessão, token, preço ou dado pessoal — apenas metadados
 *    públicos da vitrine.
 */

const PREFIX = "uv:store-cache:v1:";

/** Metadados da vitrine (marcas, categorias, seções) — mudam pouco. */
export const STORE_META_TTL_MS = 15 * 60 * 1000; // 15 minutos

/** Dados da loja (nome, logo, cores, modo de acesso) — mudam pouco. */
export const STORE_DATA_TTL_MS = 10 * 60 * 1000; // 10 minutos

/** Lista de categorias/marcas exibida na navegação da vitrine. */
export const STORE_CATEGORIES_TTL_MS = 30 * 60 * 1000; // 30 minutos

type CacheEnvelope<T> = {
  /** Momento (ms) em que o valor foi gravado. */
  savedAt: number;
  value: T;
};

function storage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function readRaw<T>(key: string, ttlMs: number): T | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T> | null;
    if (!parsed || typeof parsed !== "object" || typeof parsed.savedAt !== "number") {
      store.removeItem(PREFIX + key);
      return null;
    }
    if (Date.now() - parsed.savedAt > ttlMs) {
      store.removeItem(PREFIX + key);
      return null;
    }
    return parsed.value ?? null;
  } catch {
    return null;
  }
}

function writeRaw<T>(key: string, value: T): void {
  const store = storage();
  if (!store) return;
  try {
    const envelope: CacheEnvelope<T> = { savedAt: Date.now(), value };
    store.setItem(PREFIX + key, JSON.stringify(envelope));
  } catch {
    // Cota cheia ou armazenamento indisponível: tenta limpar as entradas da
    // loja antes de desistir, para não atrapalhar o restante da página.
    try {
      clearStoreBrowserCache();
      const envelope: CacheEnvelope<T> = { savedAt: Date.now(), value };
      store.setItem(PREFIX + key, JSON.stringify(envelope));
    } catch {
      /* Segue sem cache. */
    }
  }
}

/** Remove um item específico do cache da loja. */
export function removeStoreCacheItem(key: string): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(PREFIX + key);
  } catch {
    /* Ignora. */
  }
}

/** Remove todas as entradas de cache da loja guardadas neste navegador. */
export function clearStoreBrowserCache(): void {
  const store = storage();
  if (!store) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const k = store.key(i);
      if (k && k.startsWith(PREFIX)) keys.push(k);
    }
    keys.forEach((k) => store.removeItem(k));
  } catch {
    /* Ignora. */
  }
}

/* ------------------------------------------------------------------ */
/* Metadados da vitrine: marcas, categorias, seções e marcas ocultas.   */
/* ------------------------------------------------------------------ */

export function readStoreMetaCache<T>(companyId: string): T | null {
  if (!companyId) return null;
  return readRaw<T>(`meta:${companyId}`, STORE_META_TTL_MS);
}

export function writeStoreMetaCache<T>(companyId: string, meta: T): void {
  if (!companyId) return;
  writeRaw(`meta:${companyId}`, meta);
}

/* ------------------------------------------------------------------ */
/* Dados da loja (empresa/vitrine).                                     */
/* ------------------------------------------------------------------ */

export function readStoreDataCache<T>(slug: string): T | null {
  if (!slug) return null;
  return readRaw<T>(`data:${slug}`, STORE_DATA_TTL_MS);
}

/**
 * Lê os dados da loja pelo cache (TTL maior, usado quando o chamador quer
 * reaproveitar a configuração por mais tempo, ex.: cores/logo).
 */
export function readStoreDataCacheLong<T>(slug: string): T | null {
  if (!slug) return null;
  return readRaw<T>(`data:${slug}`, STORE_CATEGORIES_TTL_MS);
}

export function writeStoreDataCache<T>(slug: string, data: T): void {
  if (!slug) return;
  writeRaw(`data:${slug}`, data);
}
