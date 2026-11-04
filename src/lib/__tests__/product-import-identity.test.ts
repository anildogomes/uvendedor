import { describe, expect, it } from "vitest";
import { deduplicateImport, planProductImport } from "../product-import-identity";

describe("XLSX product identity", () => {
  it("keeps one product for reference XX, brand XX and internal code XX", () => {
    const products = deduplicateImport([
      { name: "produto A", sku: "XX", brand: "XX", internal_code: "XX" },
      { name: "produto B", sku: "XX", brand: "XX", internal_code: "XX" },
    ]);
    expect(products).toHaveLength(1);
  });

  it("keeps both products for internal codes XY and XX with the same reference and brand", () => {
    const products = deduplicateImport([
      { name: "produto A", sku: "XX", brand: "XX", internal_code: "XY" },
      { name: "produto B", sku: "XX", brand: "XX", internal_code: "XX" },
    ]);
    expect(products.map((product) => product.internal_code)).toEqual(["XY", "XX"]);
  });

  it("updates only the matching ID and deletes only the absent identity", () => {
    const plan = planProductImport([{ sku: "XX", brand: "XX", internal_code: "XY" }], [
      { id: "A", sku: "XX", brand: "XX", internal_code: "XY" },
      { id: "B", sku: "XX", brand: "XX", internal_code: "XX" },
    ]);
    expect(plan.entries[0]?.existingId).toBe("A");
    expect(plan.toDelete.map((product) => product.id)).toEqual(["B"]);
  });

  it("retains a legacy product ID when its internal code is first supplied", () => {
    const plan = planProductImport([
      { sku: "XX", brand: "XX", internal_code: "XY" },
      { sku: "XX", brand: "XX", internal_code: "XX" },
    ], [{ id: "legacy-photo", sku: "XX", brand: "XX", internal_code: "" }]);
    expect(plan.entries.map((entry) => entry.existingId)).toEqual(["legacy-photo", undefined]);
    expect(plan.toDelete).toEqual([]);
  });

  it("reserves an exact legacy match instead of stealing its image for another code", () => {
    const plan = planProductImport([
      { sku: "XX", brand: "XX", internal_code: "XY" },
      { sku: "XX", brand: "XX", internal_code: "" },
    ], [{ id: "original", sku: "XX", brand: "XX", internal_code: "" }]);
    expect(plan.entries.map((entry) => entry.existingId)).toEqual([undefined, "original"]);
  });
});