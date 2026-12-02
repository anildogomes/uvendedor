import { describe, expect, it } from "vitest";
import { imageCoverageByBrand, summarizeImageCoverage, mergeImageCoverageCounts } from "../product-image-coverage";

describe("cobertura de imagens do catálogo", () => {
  const products = [
    { brand: "Marca A", image_url: "https://example.com/a.jpg" },
    { brand: "Marca A", image_url: null },
    { brand: "Marca B", image_url: "https://example.com/b.jpg" },
    { brand: "Marca B", image_url: "  " },
  ];
  it("mostra quantidades e porcentagens com e sem imagens", () => {
    expect(summarizeImageCoverage(products)).toMatchObject({ total: 4, withImage: 2, missingImage: 2, withImagePercent: 50, missingImagePercent: 50 });
  });
  it("calcula as porcentagens usando o total de cada marca", () => {
    expect(imageCoverageByBrand(products)).toEqual([
      { brand: "Marca A", total: 2, withImage: 1, missingImage: 1, withImagePercent: 50, missingImagePercent: 50 },
      { brand: "Marca B", total: 2, withImage: 1, missingImage: 1, withImagePercent: 50, missingImagePercent: 50 },
    ]);
  });
  it("trata catálogo vazio sem divisão por zero", () => {
    expect(summarizeImageCoverage([])).toMatchObject({ total: 0, withImagePercent: 0, missingImagePercent: 0 });
  });
  it("inclui produtos sem marca", () => {
    expect(imageCoverageByBrand([{ brand: null, image_url: null }])[0]).toMatchObject({ brand: "Sem marca", missingImage: 1, missingImagePercent: 100 });
  });
});

describe("totais compactos do catálogo", () => {
  it("preserva totais e percentuais sem baixar cada produto", () => {
    expect(mergeImageCoverageCounts([
      { brand: "A", total: 1500, with_image: 900 },
      { brand: "B", total: 500, with_image: 100 },
    ])).toMatchObject({ total: 2000, withImage: 1000, missingImage: 1000, withImagePercent: 50, missingImagePercent: 50 });
  });
  it("preserva o cálculo de uma marca e o catálogo vazio", () => {
    expect(mergeImageCoverageCounts([{ brand: "A", total: 4, with_image: 3 }], "A")).toMatchObject({ brand: "A", total: 4, withImagePercent: 75, missingImagePercent: 25 });
    expect(mergeImageCoverageCounts([])).toMatchObject({ total: 0, withImagePercent: 0, missingImagePercent: 0 });
  });
});
