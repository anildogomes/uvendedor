import { useMemo, useState } from "react";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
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
  // Quantidade mínima de categorias visíveis antes do botão "Veja todas as categorias".
  const CATEGORY_PREVIEW_COUNT = 4;
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [showAllCategories, setShowAllCategories] = useState(false);

  const toggleExpanded = (categoryId: string) => {
    setExpandedIds((previous) => {
      const next = new Set(previous);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      return next;
    });
  };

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
          ) : (
            <>
              {(showAllCategories ? roots : roots.slice(0, CATEGORY_PREVIEW_COUNT)).map((root) => {
                const children = childrenFor(root);
                const rootSelected = selectedCategoryIds.includes(root.id);
                const expanded = expandedIds.has(root.id);
                return (
                  <div key={root.id} className="border-b border-[#F1F5F9] py-1 last:border-0">
                    <div
                      className={cn(
                        "flex min-h-9 items-center gap-1 rounded-lg px-2 py-1 hover:bg-[#F8FAFC]",
                        rootSelected ? "bg-emerald-50" : "",
                      )}
                    >
                      <label className="flex min-h-7 min-w-0 flex-1 cursor-pointer items-center gap-2">
                        <Checkbox
                          checked={rootSelected}
                          onCheckedChange={() => toggleAll(root)}
                          aria-label={`Selecionar todos os produtos de ${root.name}`}
                        />
                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate text-[13px] font-bold",
                            rootSelected ? "text-emerald-700" : "text-[#334155]",
                          )}
                        >
                          {root.name}
                        </span>
                        <span className="shrink-0 text-xs font-medium text-[#94A3B8]">{rootProductCounts.get(root.id) ?? 0}</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => toggleExpanded(root.id)}
                        aria-expanded={expanded}
                        aria-label={`${expanded ? "Recolher" : "Mostrar subcategorias de"} ${root.name}`}
                        className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-[#64748B] outline-none transition hover:bg-[#E2E8F0] focus-visible:ring-2 focus-visible:ring-emerald-600/30"
                      >
                        {expanded
                          ? <ChevronDown className="h-4 w-4" aria-hidden="true" />
                          : <ChevronRight className="h-4 w-4" aria-hidden="true" />}
                      </button>
                    </div>

                    {expanded && (
                      <div className="mb-2 ml-7 space-y-1 rounded-lg bg-[#F8FAFC] p-2">
                        <button
                          type="button"
                          onClick={() => toggleAll(root)}
                          aria-pressed={rootSelected}
                          className={cn(
                            "flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs font-semibold outline-none transition hover:bg-white focus-visible:ring-2 focus-visible:ring-emerald-600/30",
                            rootSelected ? "bg-emerald-50 text-emerald-700" : "text-[#334155]",
                          )}
                        >
                          {rootSelected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                          <span className="min-w-0 flex-1 truncate">Ver tudo em {root.name}</span>
                        </button>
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
              {roots.length > CATEGORY_PREVIEW_COUNT && (
                <button
                  type="button"
                  onClick={() => setShowAllCategories((previous) => !previous)}
                  aria-expanded={showAllCategories}
                  className="mt-1 flex min-h-9 w-full items-center justify-center rounded-lg border-t border-[#F1F5F9] px-2 pt-1 text-center text-xs font-semibold text-emerald-700 outline-none transition hover:bg-emerald-50 focus-visible:ring-2 focus-visible:ring-emerald-600/30"
                >
                  {showAllCategories ? "Ver menos categorias" : "Veja todas as categorias"}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
