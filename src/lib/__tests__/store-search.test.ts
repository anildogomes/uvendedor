import { describe, expect, it } from "vitest";
import { buildSearchOrFilter } from "../store-search-query";
import { matchesAllSearchTokens, searchTokens } from "../store-search-match";

describe("busca da loja com todas as palavras", () => {
  it("CALOTA ELITTE não encontra lâmpada ou tapete da mesma marca", () => {
    const tokens = searchTokens("CALOTA ELITTE");
    expect(matchesAllSearchTokens({ name: "CALOTAS ARO 13", brand: "ELITTE" }, tokens)).toBe(true);
    expect(matchesAllSearchTokens({ name: "LAMPADA", brand: "ELITTE" }, tokens)).toBe(false);
    expect(matchesAllSearchTokens({ name: "TAPETE", brand: "ELITTE" }, tokens)).toBe(false);
  });
  it("combina palavras com E e campos com OU antes da paginação", () => {
    expect(buildSearchOrFilter(["CALOTA", "ELITTE"])).toBe(
      "and(or(name.ilike.%CALOTA%,sku.ilike.%CALOTA%,brand.ilike.%CALOTA%,category.ilike.%CALOTA%,description.ilike.%CALOTA%),or(name.ilike.%ELITTE%,sku.ilike.%ELITTE%,brand.ilike.%ELITTE%,category.ilike.%ELITTE%,description.ilike.%ELITTE%))",
    );
  });
  it("aceita três palavras distribuídas entre nome, referência e marca", () => {
    expect(matchesAllSearchTokens({ name: "CALOTAS", sku: "1012", brand: "ELITTE" }, searchTokens("calota 1012 elitte"))).toBe(true);
  });
  it("não monta filtros vazios nem permite pontuação alterar a expressão", () => {
    expect(buildSearchOrFilter(["", "%_"])).toBe("");
    expect(buildSearchOrFilter(["ELITTE),"])).toBe(buildSearchOrFilter(["ELITTE"]));
  });
});

describe("validação de CNPJ compartilhada", () => {
  it("confere dígitos numéricos sem invalidar documentos válidos", async () => {
    const { cnpjValido } = await import("../store-document-validation");
    expect(cnpjValido("11.222.333/0001-81")).toBe(true);
    expect(cnpjValido("11.222.333/0001-80")).toBe(false);
  });
});
