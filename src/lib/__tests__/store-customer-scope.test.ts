import { describe, expect, it } from "vitest";
import {
  filterByCompany,
  matchCustomerByDocument,
  onlyDocumentDigits,
} from "@/lib/store-customer-lookup";
import {
  validatePasswordConfirmation,
  validatePasswordStrength,
} from "@/lib/store-customer-activation.rules";

/**
 * Revisão dos fluxos da loja virtual privada:
 *  - escopo multiempresa (clientes só da distribuidora acessada);
 *  - normalização de CPF/CNPJ;
 *  - regras mínimas de senha na ativação.
 */
describe("escopo de clientes da loja virtual", () => {
  it("remove tudo que não for dígito do documento", () => {
    expect(onlyDocumentDigits("12.345.678/0001-90")).toBe("12345678000190");
    expect(onlyDocumentDigits("123.456.789-09")).toBe("12345678909");
  });

  it("só encontra clientes da distribuidora informada", () => {
    const clientes = [
      { id: "1", company_id: "empresa-a", cnpj: "12345678000190" },
      { id: "2", company_id: "empresa-b", cnpj: "12345678000190" },
    ];

    const daEmpresa = filterByCompany(clientes as any, "empresa-a");
    expect(daEmpresa).toHaveLength(1);
    expect(daEmpresa[0].id).toBe("1");
    expect(matchCustomerByDocument(daEmpresa as any, "12345678000190")?.id).toBe("1");
    expect(matchCustomerByDocument(daEmpresa as any, "99999999999")).toBeNull();
  });

  it("exige senha forte e confirmação igual", () => {
    expect(validatePasswordStrength("abc")).toBeTruthy();
    expect(validatePasswordStrength("Senha@123")).toBeFalsy();
    expect(validatePasswordConfirmation("Senha@123", "Senha@124")).toBeTruthy();
    expect(validatePasswordConfirmation("Senha@123", "Senha@123")).toBeFalsy();
  });
});
