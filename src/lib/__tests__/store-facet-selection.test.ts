import { describe, expect, it } from "vitest";
import { initialStoreFacetMode, storeFacetLabel } from "../store-facet-selection";

describe("store facet selection", () => {
  it("defaults a newly opened store to categories", () => {
    expect(initialStoreFacetMode("__all")).toBe("category");
  });

  it("preserves an explicit shared brand filter", () => {
    expect(initialStoreFacetMode("BOSCH")).toBe("brand");
  });

  it("resolves category and subcategory identifiers from the full category list", () => {
    const categories = [
      { id: "1ca5963ad636afd", label: "Calotas" },
      { id: "subcategory-id", label: "Calotas / Aro 13" },
    ];
    expect(storeFacetLabel("category", "1ca5963ad636afd", categories)).toBe("Calotas");
    expect(storeFacetLabel("category", "subcategory-id", categories)).toBe("Calotas / Aro 13");
  });

  it("does not expose an unknown category identifier", () => {
    expect(storeFacetLabel("category", "1ca5963ad636afd", [])).toBe("Categorias");
  });

  it("resolves legacy categories without their internal prefix", () => {
    expect(storeFacetLabel("category", "legacy:Calotas", [])).toBe("Calotas");
  });
});