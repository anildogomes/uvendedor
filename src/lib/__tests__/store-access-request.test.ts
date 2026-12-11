import { describe, it, expect } from "vitest";
import {
  cnpjDigits,
  formatCnpj,
  isValidCnpj,
} from "@/lib/store-access-request";

describe("máscara e validação de CNPJ", () => {
  it("remove tudo que não for dígito", () => {
    expect(cnpjDigits("11.222.333/0001-81")).toBe("11222333000181");
    expect(cnpjDigits("abc")).toBe("");
    expect(cnpjDigits(null)).toBe("");
  });

  it("aplica a máscara 00.000.000/0000-00", () => {
    expect(formatCnpj("11222333000181")).toBe("11.222.333/0001-81");
    expect(formatCnpj("1122233300018")).toBe("11.222.333/0001-8");
    expect(formatCnpj("")).toBe("");
    // Texto maior que 14 dígitos é truncado.
    expect(formatCnpj("112223330001819999")).toBe("11.222.333/0001-81");
  });

  it("aceita CNPJs válidos (dígitos verificadores conferem)", () => {
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("04.252.011/0001-10")).toBe(true);
    expect(isValidCnpj("11222333000181")).toBe(true);
  });

  it("recusa CNPJ com dígito verificador errado", () => {
    expect(isValidCnpj("11.222.333/0001-82")).toBe(false);
    expect(isValidCnpj("04.252.011/0001-11")).toBe(false);
  });

  it("recusa CNPJ incompleto, com letras ou de dígitos repetidos", () => {
    expect(isValidCnpj("11.222.333/0001-8")).toBe(false);
    expect(isValidCnpj("")).toBe(false);
    expect(isValidCnpj("11.111.111/1111-11")).toBe(false);
    expect(isValidCnpj("00.000.000/0000-00")).toBe(false);
  });
});
