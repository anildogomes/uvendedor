import { describe, expect, it } from "vitest";
import { productSuggestions, type SuggestedProduct } from "../product-suggestions";

const product = (id: string, name: string, sku = "REF"): SuggestedProduct => ({ id, name, sku, brand: "Marca A", image_url: null });

describe("product suggestions", () => {
  it("prioritizes exact references over matching names", () => {
    expect(productSuggestions([product("name", "ABC suporte"), product("sku", "Suporte", "ABC")], "abc").map((p) => p.id)).toEqual(["sku", "name"]);
  });
  it("matches accents and multiple tokens irrespective of order", () => {
    expect(productSuggestions([product("other", "Outro"), product("match", "Aço resistente")], "resistente aco")[0]?.id).toBe("match");
  });
  it("never adds products not supplied by the scoped search", () => {
    expect(productSuggestions([], "produto")).toEqual([]);
  });
  it("deduplicates products and limits suggestions", () => {
    const first = product("a", "Produto A");
    expect(productSuggestions([first, first, product("b", "Produto B"), product("c", "Produto C")], "produto", 2).map((p) => p.id)).toEqual(["a", "b"]);
  });
  it("shows no suggestions for empty input", () => {
    expect(productSuggestions([product("a", "Produto")], " ")).toEqual([]);
  });
});