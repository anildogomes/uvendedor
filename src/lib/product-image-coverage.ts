export interface ImageCoverageProduct {
  brand: string | null;
  image_url: string | null;
}

export interface ImageCoverage {
  brand: string;
  total: number;
  withImage: number;
  missingImage: number;
  withImagePercent: number;
  missingImagePercent: number;
}

export function summarizeImageCoverage(products: ImageCoverageProduct[], brand = "Todas as marcas"): ImageCoverage {
  const total = products.length;
  const withImage = products.filter((product) => Boolean(product.image_url?.trim())).length;
  return {
    brand, total, withImage, missingImage: total - withImage,
    withImagePercent: total ? (withImage / total) * 100 : 0,
    missingImagePercent: total ? ((total - withImage) / total) * 100 : 0,
  };
}

export function imageCoverageByBrand(products: ImageCoverageProduct[]): ImageCoverage[] {
  const groups = new Map<string, ImageCoverageProduct[]>();
  for (const product of products) {
    const brand = product.brand?.trim() || "Sem marca";
    const group = groups.get(brand) ?? [];
    group.push(product);
    groups.set(brand, group);
  }
  return Array.from(groups, ([brand, rows]) => summarizeImageCoverage(rows, brand))
    .sort((a, b) => a.brand.localeCompare(b.brand, "pt-BR"));
}