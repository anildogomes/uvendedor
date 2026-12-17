// Local persistence for the store cart and the CRM quote draft.
// One key per company/slug so users can switch between accounts.

export type CartLine = {
  product_id: string;
  name: string;
  sku?: string | null;
  price: number;
  image_url?: string | null;
  image_thumbnail_url?: string | null;
  qty: number;
};

/**
 * Linha do carrinho da loja virtual.
 * `price: null` significa que a distribuidora não publica o preço daquele
 * item (o valor é "sob consulta"). O preço nunca é tratado como autoridade:
 * o servidor sempre recalcula o valor antes de gravar o pedido.
 */
export type StoreCartLine = {
  product_id: string;
  name: string;
  sku?: string | null;
  price: number | null;
  image_url?: string | null;
  image_thumbnail_url?: string | null;
  qty: number;
};

const STORE_CART_KEY = (slug: string) => `uv:store-cart:${slug}`;
// Cache auxiliar (NÃO é o armazenamento principal) do carrinho do lojista
// autenticado. O carrinho oficial vive no Supabase e é recuperado pelo
// usuário autenticado + distribuidora acessada.
const STORE_CART_USER_KEY = (slug: string, userId: string) => `uv:store-cart:${slug}:u${userId}`;
const QUOTE_DRAFT_KEY = (companyId: string) => `uv:quote-draft:${companyId}`;

function read(key: string): CartLine[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as CartLine[]) : [];
  } catch {
    return [];
  }
}

function write(key: string, lines: CartLine[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(lines));
    window.dispatchEvent(new CustomEvent("uv:cart-changed", { detail: { key } }));
  } catch (error) {
    // Ex.: cota do `localStorage` esgotada ou navegação privada.
    console.warn("[cart-storage] Não foi possível gravar o rascunho local:", error);
  }
}

function addLine(key: string, line: CartLine) {
  const lines = read(key);
  const existing = lines.find((l) => l.product_id === line.product_id);
  if (existing) existing.qty += line.qty;
  else lines.push(line);
  write(key, lines);
}

function readStore(key: string): StoreCartLine[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as StoreCartLine[]) : [];
  } catch {
    return [];
  }
}

function writeStore(key: string, lines: StoreCartLine[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(lines));
    window.dispatchEvent(new CustomEvent("uv:cart-changed", { detail: { key } }));
  } catch (error) {
    // Ex.: cota do `localStorage` esgotada ou navegação privada.
    console.warn("[cart-storage] Não foi possível gravar o carrinho local:", error);
  }
}

function addStoreLine(key: string, line: StoreCartLine) {
  const lines = readStore(key);
  const existing = lines.find((l) => l.product_id === line.product_id);
  if (existing) existing.qty += line.qty;
  else lines.push(line);
  writeStore(key, lines);
}

export const storeCart = {
  get: (slug: string) => readStore(STORE_CART_KEY(slug)),
  add: (slug: string, line: StoreCartLine) => addStoreLine(STORE_CART_KEY(slug), line),
  setQty: (slug: string, productId: string, qty: number) => {
    const lines = readStore(STORE_CART_KEY(slug));
    const next = lines
      .map((l) => (l.product_id === productId ? { ...l, qty } : l))
      .filter((l) => l.qty > 0);
    writeStore(STORE_CART_KEY(slug), next);
  },
  remove: (slug: string, productId: string) => {
    writeStore(STORE_CART_KEY(slug), readStore(STORE_CART_KEY(slug)).filter((l) => l.product_id !== productId));
  },
  clear: (slug: string) => writeStore(STORE_CART_KEY(slug), []),
  setAll: (slug: string, lines: StoreCartLine[]) => writeStore(STORE_CART_KEY(slug), lines),
};

/**
 * Cache auxiliar do carrinho do lojista autenticado.
 * Usado apenas para pintura imediata da interface; o servidor é a fonte da
 * verdade e sempre reenvia o carrinho oficial.
 */
export const storeCartCache = {
  get: (slug: string, userId: string) => readStore(STORE_CART_USER_KEY(slug, userId)),
  set: (slug: string, userId: string, lines: StoreCartLine[]) =>
    writeStore(STORE_CART_USER_KEY(slug, userId), lines),
  clear: (slug: string, userId: string) => writeStore(STORE_CART_USER_KEY(slug, userId), []),
};

export const quoteDraft = {
  get: (companyId: string) => read(QUOTE_DRAFT_KEY(companyId)),
  add: (companyId: string, line: CartLine) => addLine(QUOTE_DRAFT_KEY(companyId), line),
  clear: (companyId: string) => write(QUOTE_DRAFT_KEY(companyId), []),
};
