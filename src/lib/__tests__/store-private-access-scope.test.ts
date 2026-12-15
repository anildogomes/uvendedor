import { describe, expect, it } from "vitest";
import { filterByCompany, matchCustomerByDocument } from "@/lib/store-customer-lookup";

/**
 * Garante que clientes de uma distribuidora nunca sejam retornados
 * para a loja virtual de outra distribuidora (item 8 da revisão).
 */
describe("isolamento entre distribuidoras", () => {
  it("não mistura clientes de distribuidoras diferentes", () => {
    const linhas = [
      { id: "a", company_id: "dist-1", cnpj: "11111111111" },
      { id: "b", company_id: "dist-2", cnpj: "11111111111" },
      { id: "c", company_id: "dist-1", cnpj: "22222222222" },
    ];

    const Scoped = filterByCompany(linhas as any, "dist-1");
    expect(Scoped.map((l: any) => l.id)).toEqual(["a", "c"]);
    expect(matchCustomerByDocument(Scoped as any, "11111111111")?.id).toBe("a");
    expect(matchCustomerByDocument(Scoped as any, "22222222222")?.id).toBe("c");
  });
});
