// Local persistence for the store cart and the CRM quote draft.
// One key per company/slug so users can switch between accounts.

export type CartLine = {
  product_id: string;
  name: string;
  sku?: string | null;
  price: number;
  image_url?: string | null;
  qty: number;
};

const STORE_CART_KEY = (slug: string) => `uv:store-cart:${slug}`;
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
  } catch {}
}

function addLine(key: string, line: CartLine) {
  const lines = read(key);
  const existing = lines.find((l) => l.product_id === line.product_id);
  if (existing) existing.qty += line.qty;
  else lines.push(line);
  write(key, lines);
}

export const storeCart = {
  get: (slug: string) => read(STORE_CART_KEY(slug)),
  add: (slug: string, line: CartLine) => addLine(STORE_CART_KEY(slug), line),
  setQty: (slug: string, productId: string, qty: number) => {
    const lines = read(STORE_CART_KEY(slug));
    const next = lines
      .map((l) => (l.product_id === productId ? { ...l, qty } : l))
      .filter((l) => l.qty > 0);
    write(STORE_CART_KEY(slug), next);
  },
  remove: (slug: string, productId: string) => {
    write(STORE_CART_KEY(slug), read(STORE_CART_KEY(slug)).filter((l) => l.product_id !== productId));
  },
  clear: (slug: string) => write(STORE_CART_KEY(slug), []),
};

export const quoteDraft = {
  get: (companyId: string) => read(QUOTE_DRAFT_KEY(companyId)),
  add: (companyId: string, line: CartLine) => addLine(QUOTE_DRAFT_KEY(companyId), line),
  clear: (companyId: string) => write(QUOTE_DRAFT_KEY(companyId), []),
};
