import { describe, expect, it } from "vitest";
import { applyPriceListAdjustment, applySortToList } from "../dashboard-sort";
import { applyPriceAdjustment } from "../catalog-pdf";

type Item = {
  id: string;
  name: string;
  sku: string | null;
  brand: string | null;
  price: number;
};

const items: Item[] = [
  { id: "1", name: "Banana", sku: "B-002", brand: "Zeta", price: 30 },
  { id: "2", name: "Abacate", sku: "A-001", brand: "Alfa", price: 10 },
  { id: "3", name: "Caju", sku: "C-003", brand: "Bravo", price: 20 },
];

describe("ordenação do catálogo do dashboard", () => {
  it("ordena por descrição Z-A", () => {
    const sorted = applySortToList(items, "name_desc");
    expect(sorted.map((i) => i.name)).toEqual(["Caju", "Banana", "Abacate"]);
  });

  it("ordena por descrição A-Z", () => {
    const sorted = applySortToList(items, "name_asc");
    expect(sorted.map((i) => i.name)).toEqual(["Abacate", "Banana", "Caju"]);
  });

  it("ordena por referência A-Z", () => {
    const sorted = applySortToList(items, "sku_asc");
    expect(sorted.map((i) => i.sku)).toEqual(["A-001", "B-002", "C-003"]);
  });

  it("ordena por referência Z-A", () => {
    const sorted = applySortToList(items, "sku_desc");
    expect(sorted.map((i) => i.sku)).toEqual(["C-003", "B-002", "A-001"]);
  });

  it("ordena por marca A-Z", () => {
    const sorted = applySortToList(items, "brand_asc");
    expect(sorted.map((i) => i.brand)).toEqual(["Alfa", "Bravo", "Zeta"]);
  });

  it("ordena por menor e maior preço", () => {
    expect(applySortToList(items, "price_asc").map((i) => i.price)).toEqual([10, 20, 30]);
    expect(applySortToList(items, "price_desc").map((i) => i.price)).toEqual([30, 20, 10]);
  });

  it("não altera o array original", () => {
    const original = [...items];
    applySortToList(items, "name_desc");
    expect(items).toEqual(original);
  });

  it("mantém a ordem quando a ordenação é desconhecida", () => {
    expect(applySortToList(items, "desconhecida").map((i) => i.id)).toEqual(["1", "2", "3"]);
  });
});

describe("ajuste de preço por lista de preços", () => {
  it("aumenta o preço em INCREASE", () => {
    const adjusted = applyPriceListAdjustment(items, { adjustment_type: "INCREASE", adjustment_percent: 10 });
    expect(adjusted.map((i) => i.price)).toEqual([33, 11, 22].map((v) => expect.closeTo(v, 6)));
  });

  it("reduz o preço em DECREASE", () => {
    const adjusted = applyPriceListAdjustment(items, { adjustment_type: "DECREASE", adjustment_percent: 10 });
    expect(adjusted.map((i) => i.price)).toEqual([27, 9, 18].map((v) => expect.closeTo(v, 6)));
  });

  it("mantém os preços quando não há lista selecionada", () => {
    expect(applyPriceListAdjustment(items, null).map((i) => i.price)).toEqual([30, 10, 20]);
  });

  it("mantém os preços quando o percentual é zero", () => {
    expect(applyPriceListAdjustment(items, { adjustment_type: "INCREASE", adjustment_percent: 0 }).map((i) => i.price)).toEqual([30, 10, 20]);
  });

  it("aplica a mesma regra do PDF do catálogo", () => {
    const lista = { id: "l", name: "Lista", adjustment_type: "DECREASE", adjustment_percent: 10 };
    expect(applyPriceAdjustment(100, lista)).toBeCloseTo(90, 6);
    expect(applyPriceAdjustment(100, { id: "l2", name: "L2", adjustment_type: "INCREASE", adjustment_percent: 10 })).toBeCloseTo(110, 6);
  });
});
