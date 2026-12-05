export interface StoreFacetLabel {
  id: string;
  label: string;
}

export function initialStoreFacetMode(sharedBrand: string): "category" | "brand" {
  // Explicit shared brand links keep their original filtering semantics.
  return sharedBrand && sharedBrand !== "__all" ? "brand" : "category";
}

export function storeFacetLabel(
  mode: "category" | "brand",
  selected: string,
  categories: readonly StoreFacetLabel[],
): string {
  if (selected === "__all") return mode === "category" ? "Categorias" : "Marcas";
  if (mode === "brand") return selected;
  return categories.find((category) => category.id === selected)?.label
    ?? (selected.startsWith("legacy:") ? selected.slice("legacy:".length) : "Categorias");
}