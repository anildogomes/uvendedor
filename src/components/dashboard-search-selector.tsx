import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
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
  // Quantidade mínima de itens visíveis antes do botão "Veja todas as ...".
  const CATEGORY_PREVIEW_COUNT = 4;
  const BRAND_PREVIEW_COUNT = 4;
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [showAllBrands, setShowAllBrands] = useState(false);

  const toggleExpanded = (categoryId: string) => {
    setExpandedIds((previous) => {
      const next = new Set(previous);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      return next;
    });
  };

  const { roots, childrenByParent, categoryProductIds } = useMemo(() => {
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
    };
  }, [assignments, categories]);

  const toggleBrand = (brand: string) => {
    onBrandsChange(selectedBrands.includes(brand) ? [] : [brand]);
  };

  const sortedBrands = useMemo(
    () => [...brands].sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base" })),
    [brands],
  );

  const childrenFor = (root: ProductCategory) => (childrenByParent.get(root.id) ?? [])
    .filter((child) => (categoryProductIds.get(child.id)?.size ?? 0) > 0)
    .sort((a, b) => a.name.localeCompare(b.name));

  const toggleAll = (root: ProductCategory) => {
    onCategoriesChange(selectedCategoryIds.includes(root.id) ? [] : [root.id]);
  };

  // Clicar no nome apenas abre/fecha as subcategorias (se houver); não seleciona a categoria.
  const handleRootClick = (root: ProductCategory, hasChildren: boolean) => {
    if (hasChildren) toggleExpanded(root.id);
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
        <div className="mt-1 pr-1">
          {sortedBrands.length === 0 ? (
            <p className="rounded-lg bg-[#F8FAFC] px-3 py-5 text-center text-sm text-[#64748B]">Nenhuma marca encontrada.</p>
          ) : (
            <>
              <div className="space-y-0.5">
                {(showAllBrands ? sortedBrands : sortedBrands.slice(0, BRAND_PREVIEW_COUNT)).map((brand) => {
                  const brandSelected = selectedBrands.includes(brand);
                  return (
                    <button
                      key={brand}
                      type="button"
                      onClick={() => toggleBrand(brand)}
                      aria-pressed={brandSelected}
                      className={cn(
                        "flex min-h-8 w-full items-center rounded-lg px-2.5 text-left text-[12px] outline-none transition hover:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-red-600/20",
                        brandSelected ? "font-semibold text-[#C0221F]" : "font-normal text-[#3F3F46]",
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate">{brand}</span>
                    </button>
                  );
                })}
              </div>
              {sortedBrands.length > BRAND_PREVIEW_COUNT && (
                <button
                  type="button"
                  onClick={() => setShowAllBrands((previous) => !previous)}
                  aria-expanded={showAllBrands}
                  className="mt-0.5 flex min-h-8 w-full items-center rounded-lg px-2.5 text-left text-[12px] font-bold text-[#3F3F46] outline-none transition hover:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-red-600/20"
                >
                  {showAllBrands ? "Ver menos marcas" : "Veja todas as marcas"}
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="mt-1 pr-1">
          {loading ? (
            <p className="px-3 py-6 text-center text-sm text-[#64748B]">Carregando categorias...</p>
          ) : roots.length === 0 ? (
            <p className="rounded-lg bg-[#F8FAFC] px-3 py-5 text-center text-sm text-[#64748B]">Nenhuma categoria com produtos disponível.</p>
          ) : (
            <>
              <div className="space-y-0.5">
                {(showAllCategories ? roots : roots.slice(0, CATEGORY_PREVIEW_COUNT)).map((root) => {
                  const children = childrenFor(root);
                  const rootSelected = selectedCategoryIds.includes(root.id);
                  const expanded = expandedIds.has(root.id);
                  return (
                    <div key={root.id}>
                      <div className="flex items-center">
                        <button
                          type="button"
                          onClick={() => handleRootClick(root, children.length > 0)}
                          aria-expanded={children.length > 0 ? expanded : undefined}
                          className="flex min-h-8 min-w-0 flex-1 items-center rounded-lg px-2.5 text-left text-[12px] font-normal text-[#3F3F46] outline-none transition hover:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-red-600/20"
                        >
                          <span className="min-w-0 flex-1 truncate">{root.name}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleExpanded(root.id)}
                          aria-expanded={expanded}
                          aria-label={`${expanded ? "Recolher" : "Mostrar subcategorias de"} ${root.name}`}
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#C0221F] outline-none transition hover:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-red-600/20"
                        >
                          <ChevronRight
                            className={cn("h-4 w-4 transition-transform", expanded && "rotate-90")}
                            aria-hidden="true"
                          />
                        </button>
                      </div>

                      {expanded && (
                        <div className="my-0.5 rounded-md bg-[#F1F1F1] py-0.5">
                          <button
                            type="button"
                            onClick={() => toggleAll(root)}
                            aria-pressed={rootSelected}
                            className={cn(
                              "flex min-h-7 w-full items-center px-3 pl-6 text-left text-[12px] font-semibold outline-none transition hover:bg-[#E7E7E7] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-red-600/20",
                              rootSelected ? "text-[#C0221F]" : "text-[#3F3F46]",
                            )}
                          >
                            <span className="min-w-0 flex-1 truncate">Ver tudo em {root.name}</span>
                          </button>
                          {children.map((child) => {
                            const childSelected = selectedCategoryIds.includes(child.id);
                            return (
                              <button
                                key={child.id}
                                type="button"
                                onClick={() => toggleChild(child.id)}
                                aria-pressed={childSelected}
                                className={cn(
                                  "flex min-h-7 w-full items-center px-3 pl-6 text-left text-[12px] outline-none transition hover:bg-[#E7E7E7] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-red-600/20",
                                  childSelected ? "font-semibold text-[#C0221F]" : "font-normal text-[#3F3F46]",
                                )}
                              >
                                <span className="min-w-0 flex-1 truncate">{child.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {roots.length > CATEGORY_PREVIEW_COUNT && (
                <button
                  type="button"
                  onClick={() => setShowAllCategories((previous) => !previous)}
                  aria-expanded={showAllCategories}
                  className="mt-0.5 flex min-h-8 w-full items-center rounded-lg px-2.5 text-left text-[12px] font-bold text-[#3F3F46] outline-none transition hover:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-red-600/20"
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
