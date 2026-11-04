import { describe, it, expect } from "vitest";
import { dedupeByIdentity } from "../import-identity";

describe("identidade na importação XLSX", () => {
  it("mesma referência, marca e código interno: aceita só um", () => {
    const r = dedupeByIdentity([
      { sku: "XX", brand: "XX", internal_code: "XX", name: "A" },
      { sku: "XX", brand: "XX", internal_code: "XX", name: "B" },
    ]);
    expect(r.unique).toHaveLength(1);
    expect(r.duplicates).toBe(1);
  });

  it("código interno diferente: registra os dois", () => {
    const r = dedupeByIdentity([
      { sku: "XX", brand: "XX", internal_code: "XY", name: "A" },
      { sku: "XX", brand: "XX", internal_code: "XX", name: "B" },
    ]);
    expect(r.unique).toHaveLength(2);
    expect(r.duplicates).toBe(0);
  });
});
