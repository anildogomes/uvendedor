import { describe, it, expect } from "vitest";
import { dedupeByIdentity } from "../import-identity";

describe("identidade na importação XLSX", () => {
  it("mesma referência, marca e código interno: aceita só um", () => {
    const out = dedupeByIdentity([
      { sku: "XX", brand: "XX", internal_code: "XX" },
      { sku: "XX", brand: "XX", internal_code: "XX" },
    ]);
    expect(out).toHaveLength(1);
  });
  it("código interno diferente: registra os dois", () => {
    const out = dedupeByIdentity([
      { sku: "XX", brand: "XX", internal_code: "XY" },
      { sku: "XX", brand: "XX", internal_code: "XX" },
    ]);
    expect(out).toHaveLength(2);
  });
});
