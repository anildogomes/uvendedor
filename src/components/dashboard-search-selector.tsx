import { useMemo } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import type { ProductCategory } from "@/lib/product-categories";
import { cn } from "@/lib/utils";

type SelectionMode = "brands" | "categories";

interface DashboardSearchSelectorProps {
  categories: ProductCategory[];
  assignments: Array<{ product_id: string; category_id: string }>;
  brands: string[];
  mode: SelectionMode;
  selectedBrands: string[];
  selectedCategoryIds: string[];
  loading?: boolean;
  onModeChange: (mode: SelectionMode) => void;
  onBrandsChange: (brands: string[]) => void;
  onCategoriesChange: (categoryIds: string[]) => void;
}

function descendantsOf(categoryId: string, categories: ProductCategory[]) {
  const descendants = new Set<string>([categoryId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const category of categories) {
      if (category.parent_id && descendants.has(category.parent_id) && !descendants.has(category.id)) {
        descendants.add(category.id);
        changed = true;
      }
    }
  }
  return descendants;
}

export function DashboardSearchSelector({
  categories,
  assignments,
  brands,
  mode,
  selectedBrands,
  selectedCategoryIds,
  loading = false,
  onModeChange,
  onBrandsChange,
  onCategoriesChange,
}: DashboardSearchSelectorProps) {
  const { roots, childrenByParent, categoryProductIds, rootProductCounts } = useMemo(() => {
    const active = categories.filter((category) => category.is_active);
    const productsByCategory = new Map<string, Set<string>>();

    for (const assignment of assignments) {
      const productIds = productsByCategory.get(assignment.category_id) ?? new Set<string>();
      productIds.add(assignment.product_id);
      productsByCategory.set(assignment.category_id, productIds);
    }

    const children = new Map<string, ProductCategory[]>();
    for (const category of active.filter((entry) => entry.parent_id !== null)) {
      const parentId = category.parent_id!;
      children.set(parentId, [...(children.get(parentId) ?? []), category]);
    }

    const roots = active
      .filter((category) => category.parent_id === null)
      .sort((a, b) => a.name.localeCompare(b.name));

    const rootCounts = new Map<string, number>();
    for (const root of roots) {
      const productIds = new Set<string>();
      for (const categoryId of descendantsOf(root.id, active)) {
        for (const productId of productsByCategory.get(categoryId) ?? []) {
          productIds.add(productId);
        }
      }
      rootCounts.set(root.id, productIds.size);
    }

    return {
      roots: roots.filter((root) => (rootCounts.get(root.id) ?? 0) > 0),
      childrenByParent: children,
      categoryProductIds: productsByCategory,
      rootProductCounts: rootCounts,
    };
  }, [assignments, categories]);

  const toggleBrand = (brand: string) => {
    onBrandsChange(selectedBrands.includes(brand) ? [] : [brand]);
  };

  const childrenFor = (root: ProductCategory) => (childrenByParent.get(root.id) ?? [])
    .filter((child) => (categoryProductIds.get(child.id)?.size ?? 0) > 0)
    .sort((a, b) => a.name.localeCompare(b.name));

  const toggleAll = (root: ProductCategory) => {
    onCategoriesChange(selectedCategoryIds.includes(root.id) ? [] : [root.id]);
  };

  const toggleChild = (childId: string) => {
    onCategoriesChange(selectedCategoryIds.includes(childId) ? [] : [childId]);
  };

  const changeMode = (nextMode: SelectionMode) => {
    if (nextMode === mode) return;
    if (nextMode === "brands") onCategoriesChange([]);
    else onBrandsChange([]);
    onModeChange(nextMode);
  };

  return (
    <section className="text-left" aria-label="Modo de seleção de produtos">
      {mode === "brands" ? (
        <div className="mt-2 pr-1">
          {brands.length === 0 ? (
            <p className="rounded-lg bg-[#F8FAFC] px-3 py-5 text-center text-sm text-[#64748B]">Nenhuma marca encontrada.</p>
          ) : brands.map((brand) => (
            <label
              key={brand}
              className={cn(
                "flex min-h-9 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-[13px] font-medium hover:bg-[#F8FAFC]",
                selectedBrands.includes(brand) ? "bg-emerald-50 text-emerald-700" : "text-[#334155]",
              )}
            >
              <Checkbox checked={selectedBrands.includes(brand)} onCheckedChange={() => toggleBrand(brand)} aria-label={`Selecionar marca ${brand}`} />
              <span className="min-w-0 flex-1 truncate">{brand}</span>
            </label>
          ))}
        </div>
      ) : (
        <div className="mt-2 pr-1">
          {loading ? (
            <p className="px-3 py-6 text-center text-sm text-[#64748B]">Carregando categorias...</p>
          ) : roots.length === 0 ? (
            <p className="rounded-lg bg-[#F8FAFC] px-3 py-5 text-center text-sm text-[#64748B]">Nenhuma categoria com produtos disponível.</p>
          ) : roots.map((root) => {
            const children = childrenFor(root);
            const rootSelected = selectedCategoryIds.includes(root.id);
            return (
              <div key={root.id} className="border-b border-[#F1F5F9] py-1 last:border-0">
                <label
                  className={cn(
                    "flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-[13px] font-bold hover:bg-[#F8FAFC]",
                    rootSelected ? "bg-emerald-50 text-emerald-700" : "text-[#334155]",
                  )}
                >
                  <Checkbox
                    checked={rootSelected}
                    onCheckedChange={() => toggleAll(root)}
                    aria-label={`Selecionar todos os produtos de ${root.name}`}
                  />
                  <span className="min-w-0 flex-1 truncate">{root.name}</span>
                  <span className="shrink-0 text-xs font-medium text-[#94A3B8]">{rootProductCounts.get(root.id) ?? 0}</span>
                </label>

                {children.length > 0 && (
                  <div className="mb-2 ml-7 space-y-1 rounded-lg bg-[#F8FAFC] p-2">
                    {children.map((child) => (
                      <label
                        key={child.id}
                        className={cn(
                          "flex min-h-8 cursor-pointer items-center gap-3 rounded-md px-2 text-xs font-semibold hover:bg-white",
                          selectedCategoryIds.includes(child.id) ? "bg-emerald-50 text-emerald-700" : "text-[#475569]",
                        )}
                      >
                        <Checkbox
                          checked={selectedCategoryIds.includes(child.id)}
                          onCheckedChange={() => toggleChild(child.id)}
                          aria-label={`Selecionar subcategoria ${child.name}`}
                        />
                        <span className="min-w-0 flex-1 truncate">{child.name.toLocaleUpperCase()}</span>
                        <span className="text-[#94A3B8]">{categoryProductIds.get(child.id)?.size ?? 0}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
