import { describe, it, expect } from "vitest";
import { assignmentSummary, categoryDescendants, categoryPath, type ProductCategory } from "../product-categories";

function category(id: string, name: string, parent_id: string | null = null): ProductCategory {
  return { id, name, parent_id, company_id: "company", slug: id, description: null, image_url: null, position: 0, is_active: true, created_by: null, created_at: "", updated_at: "" };
}

describe("organização de produtos", () => {
  it("permite o mesmo produto em várias categorias", () => {
    expect(assignmentSummary(["produto"], ["categoria", "subcategoria"], [])).toEqual({ total: 2, added: 2, duplicates: 0 });
  });
  it("avisa sobre repetição na mesma categoria antes de salvar", () => {
    expect(assignmentSummary(["produto"], ["categoria"], [{ id: "a", product_id: "produto", category_id: "categoria" }])).toEqual({ total: 1, added: 0, duplicates: 1 });
  });
  it("em lote preserva associações existentes e adiciona apenas novas", () => {
    expect(assignmentSummary(["a", "b"], ["c", "d"], [{ id: "1", product_id: "a", category_id: "c" }])).toEqual({ total: 4, added: 3, duplicates: 1 });
  });
  it("não repete associações quando a seleção contém IDs repetidos", () => {
    expect(assignmentSummary(["a", "a"], ["c", "c"], [])).toEqual({ total: 1, added: 1, duplicates: 0 });
  });
  it("identifica categoria e subcategoria no caminho", () => {
    const list = [category("a", "Peças"), category("b", "Motor", "a"), category("c", "Filtros", "b")];
    expect(categoryPath(list[2], list)).toBe("Peças / Motor / Filtros");
    expect(categoryDescendants("a", list)).toEqual(["a", "b", "c"]);
  });
});