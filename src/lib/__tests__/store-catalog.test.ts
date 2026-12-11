import { describe, expect, it, vi } from "vitest";
import { loadStoreCatalog } from "../store-catalog";

type Row = Record<string, any>;

/**
 * Mock simples do cliente Supabase: cada `from()` devolve um builder
 * encadeável whose final method returns { data, error }.
 */
function createClient(tables: Record<string, Row[]>, rpcs: Record<string, any> = {}) {
  const from = vi.fn((table: string) => {
    const state: any = { filters: {} };
    const builder: any = {
      select: vi.fn(() => builder),
      eq: vi.fn((col: string, val: any) => {
        state.filters[col] = val;
        return builder;
      }),
      in: vi.fn((col: string, vals: any[]) => {
        state.filters[col] = vals;
        return builder;
      }),
      order: vi.fn(() => builder),
      range: vi.fn(() => builder),
      limit: vi.fn(() => builder),
      not: vi.fn(() => builder),
      gt: vi.fn(() => builder),
      then: (resolve: (value: any) => unknown) => {
        const rows = tables[table] ?? [];
        let out = rows;
        for (const [col, val] of Object.entries(state.filters)) {
          if (Array.isArray(val)) out = out.filter((r) => r[col] === undefined || val.includes(r[col]));
          else out = out.filter((r) => r[col] === undefined || r[col] === val);
        }
        return Promise.resolve({ data: out, error: null }).then(resolve);
      },
    };
    return builder;
  });
  const rpc = vi.fn(async (fn: string) => {
    const value = rpcs[fn];
    if (value === undefined) return { data: null, error: { message: "function does not exist" } };
    return { data: value, error: null };
  });
  return { from, rpc } as any;
}

describe("loadStoreCatalog", () => {
  it("lista os produtos das seções da vitrine", async () => {
    const client = createClient({
      storefront_sections: [{ id: "s1", title: "Destaques", product_ids: ["p1", "p2"], position: 0 }],
      store_catalog_public: [
        { id: "p1", name: "Produto 1", sku: "A1" },
        { id: "p2", name: "Produto 2", sku: "A2" },
        { id: "p3", name: "Produto 3", sku: "A3" },
      ],
    }, {
      store_catalog_facets: { brands: ["Marca A"] },
      store_category_facets: [],
    });

    const catalog = await loadStoreCatalog(client, "empresa-1");

    expect(catalog.sections).toHaveLength(1);
    expect(catalog.featured.map((p) => p.id)).toEqual(["p1", "p2"]);
    // O catálogo geral também é carregado (fallback da vitrine).
    expect(catalog.products.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
  });

  it("carrega o catálogo geral quando não há seções (vitrine não fica vazia)", async () => {
    const client = createClient({
      storefront_sections: [],
      store_catalog_public: [
        { id: "p1", name: "Produto 1", sku: "A1" },
        { id: "p2", name: "Produto 2", sku: "A2" },
      ],
    }, {
      store_catalog_facets: { brands: [] },
      store_category_facets: [],
    });

    const catalog = await loadStoreCatalog(client, "empresa-1");

    expect(catalog.sections).toHaveLength(0);
    expect(catalog.featured).toHaveLength(0);
    expect(catalog.products.map((p) => p.id)).toEqual(["p1", "p2"]);
  });

  it("não duplica produtos: as seções têm prioridade no mapa de produtos", async () => {
    const client = createClient({
      storefront_sections: [{ id: "s1", title: "Destaques", product_ids: ["p1"], position: 0 }],
      store_catalog_public: [{ id: "p1", name: "Produto 1", sku: "A1" }],
    }, {
      store_catalog_facets: { brands: [] },
      store_category_facets: [],
    });

    const catalog = await loadStoreCatalog(client, "empresa-1");

    expect(catalog.featured).toHaveLength(1);
    expect(catalog.products).toHaveLength(1);
  });
});
