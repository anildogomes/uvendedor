import { describe, expect, it } from "vitest";
import { productSearchSuggestions, productSuggestions, type SuggestedProduct } from "../product-suggestions";

const product = (id: string, name: string, sku = "REF"): SuggestedProduct => ({ id, name, sku, brand: "Marca A" });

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
  it("requires both typed words to match", () => {
    expect(productSearchSuggestions([product("a", "Suporte aço"), product("b", "Suporte plástico")], "suporte aco")).toEqual(["Suporte aço"]);
  });
  it("matches three or more words with an incomplete final word", () => {
    expect(productSearchSuggestions([product("a", "Suporte aço inox reforçado"), product("b", "Suporte aço carbono")], "inox suporte aco refor")).toEqual(["Suporte aço inox reforçado"]);
  });
  it("matches words across reference, brand and description", () => {
    const item = { ...product("a", "Suporte", "ABC123"), description: "Aço inox" };
    expect(productSearchSuggestions([item], "abc marca inox")).toEqual(["Suporte"]);
  });
  it("deduplicates search phrases without needing image data", () => {
    expect(productSearchSuggestions([product("a", "Suporte aço"), product("b", "Suporte aço")], "suporte")).toEqual(["Suporte aço"]);
  });
  it("rejects unrelated suggestions", () => {
    expect(productSearchSuggestions([product("a", "Outro produto")], "suporte inox")).toEqual([]);
  });
});