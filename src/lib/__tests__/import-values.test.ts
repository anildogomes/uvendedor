import { describe, expect, it } from "vitest";
import { parseImportedInteger, parseImportedNumber } from "../import-values";

describe("normalização de números na importação de produtos", () => {
  it("interpreta o formato brasileiro", () => {
    expect(parseImportedNumber("R$ 1.234,56")).toBe(1234.56);
    expect(parseImportedNumber("49,90")).toBe(49.9);
  });

  it("interpreta o formato internacional", () => {
    expect(parseImportedNumber("123.45")).toBe(123.45);
    expect(parseImportedNumber("1,234.56")).toBe(1234.56);
  });

  it("trata separadores de milhar sem alterar o valor", () => {
    expect(parseImportedNumber("1.234")).toBe(1234);
    expect(parseImportedNumber("12.500")).toBe(12500);
  });

  it("normaliza estoque e valores inválidos", () => {
    expect(parseImportedInteger("10,00")).toBe(10);
    expect(parseImportedInteger("7.9")).toBe(7);
    expect(parseImportedNumber("inválido")).toBeNull();
  });
});