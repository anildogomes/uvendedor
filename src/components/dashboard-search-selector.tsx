import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import type { ProductCategory } from "@/lib/product-categories";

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
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const { roots, childrenByParent, categoryProductIds, productCount } = useMemo(() => {
    const active = categories.filter((category) => category.is_active);
    const productCounts = new Map<string, Set<string>>();
    for (const assignment of assignments) {
      const ids = productCounts.get(assignment.category_id) ?? new Set<string>();
      ids.add(assignment.product_id);
      productCounts.set(assignment.category_id, ids);
    }
    const children = new Map<string, ProductCategory[]>();
    for (const category of active.filter((entry) => entry.parent_id !== null)) {
      const parent = category.parent_id!;
      children.set(parent, [...(children.get(parent) ?? []), category]);
    }
    const rootCategories = active
      .filter((category) => category.parent_id === null)
      .filter((category) => (productCounts.get(category.id)?.size ?? 0) > 0)
      .sort((a, b) => a.name.localeCompare(b.name));
    const counts = new Map<string, number>();
    for (const [categoryId, ids] of productCounts) counts.set(categoryId, ids.size);
    return { roots: rootCategories, childrenByParent: children, categoryProductIds: counts, productCount: counts };
  }, [assignments, categories]);

  const toggleExpanded = (id: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleBrand = (brand: string) => {
    onBrandsChange(selectedBrands.includes(brand)
      ? selectedBrands.filter((item) => item !== brand)
      : [...selectedBrands, brand]);
  };

  const childrenFor = (root: ProductCategory) => (childrenByParent.get(root.id) ?? [])
    .filter((child) => (categoryProductIds.get(child.id) ?? 0) > 0)
    .sort((a, b) => a.name.localeCompare(b.name));

  const toggleAll = (root: ProductCategory) => {
    const descendants = new Set<string>([root.id]);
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
    const allSelected = selectedCategoryIds.includes(root.id);
    const remove = new Set(allSelected ? descendants : new Set<string>());
    onCategoriesChange(selectedCategoryIds.filter((id) => !remove.has(id) && id !== root.id));
  };

  const toggleChild = (root: ProductCategory, childId: string) => {
    const childSelected = selectedCategoryIds.includes(childId);
    const next = childSelected
      ? selectedCategoryIds.filter((id) => id !== childId)
      : [...selectedCategoryIds.filter((id) => id !== root.id), childId];
    onCategoriesChange(next);
  };

  const clearCurrent = () => {
    if (mode === "brands") onBrandsChange([]);
    else {
      onCategoriesChange([]);
      setExpanded(new Set());
    }
  };

  return (
    <section className="mt-2 rounded-2xl border border-[#E2E8F0] bg-white p-3 text-left shadow-sm" aria-label="Modo de seleção de produtos">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
        <div className="flex flex-wrap items-center gap-4" role="radiogroup" aria-label="Modalidade de navegação">
          {(["brands", "categories"] as const).map((option) => (
            <label key={option} className="inline-flex cursor-pointer items-center gap-2 py-1 text-xs font-semibold uppercase tracking-wide text-[#475569]">
              <input type="radio" name="dashboard-search-mode" value={option} checked={mode === option} onChange={() => onModeChange(option)} className="h-4 w-4 accent-[#0A84FF]" />
              {option === "brands" ? "Marcas" : "Categorias"}
            </label>
          ))}
        </div>
        <button type="button" onClick={clearCurrent} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]">
          <RotateCcw className="h-3.5 w-3.5" /> Limpar
        </button>
      </div>

      {mode === "brands" ? (
        <div className="mt-2 max-h-64 overflow-y-auto pr-1">
          {brands.length === 0 ? (
            <p className="rounded-lg bg-[#F8FAFC] px-3 py-5 text-center text-sm text-[#64748B]">Nenhuma marca disponível.</p>
          ) : brands.map((brand) => (
            <label key={brand} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm text-[#334155] hover:bg-[#F8FAFC]">
              <Checkbox checked={selectedBrands.includes(brand)} onCheckedChange={() => toggleBrand(brand)} aria-label={`Selecionar marca ${brand}`} />
              <span className="min-w-0 flex-1 truncate">{brand}</span>
            </label>
          ))}
        </div>
      ) : (
        <div className="mt-2 max-h-72 overflow-y-auto pr-1">
          {loading ? (
            <p className="px-3 py-6 text-center text-sm text-[#64748B]">Carregando categorias...</p>
          ) : roots.length === 0 ? (
            <p className="rounded-lg bg-[#F8FAFC] px-3 py-5 text-center text-sm text-[#64748B]">Nenhuma categoria com produtos disponível.</p>
          ) : roots.map((root) => {
            const isExpanded = expanded.has(root.id);
            const children = childrenFor(root);
            const rootSelected = selectedCategoryIds.includes(root.id);
            return (
              <div key={root.id} className="border-b border-[#F1F5F9] last:border-0">
                <div className="flex min-h-10 items-center gap-1 py-1">
                  <button type="button" onClick={() => toggleExpanded(root.id)} className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-[#64748B] hover:bg-[#F1F5F9]" aria-label={`${isExpanded ? "Recolher" : "Expandir"} ${root.name}`}>
                    {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  </button>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-[#334155]">{root.name}</span>
                  <span className="pr-1 text-xs text-[#94A3B8]">{categoryProductIds.get(root.id) ?? 0}</span>
                </div>
                {isExpanded && (
                  <div className="mb-2 ml-7 space-y-1 rounded-lg bg-[#F8FAFC] p-2">
                    <label className="flex min-h-9 cursor-pointer items-center gap-3 rounded-md px-2 text-xs font-semibold text-[#334155] hover:bg-white">
                      <Checkbox checked={rootSelected} onCheckedChange={() => toggleAll(root)} aria-label={`Ver tudo ${root.name}`} />
                      <span className="min-w-0 flex-1">VER TUDO {root.name}</span>
                    </label>
                    {children.map((child) => (
                      <label key={child.id} className="flex min-h-9 cursor-pointer items-center gap-3 rounded-md px-2 text-xs text-[#475569] hover:bg-white">
                        <Checkbox checked={selectedCategoryIds.includes(child.id)} onCheckedChange={() => toggleChild(root, child.id)} aria-label={`Selecionar subcategoria ${child.name}`} />
                        <span className="min-w-0 flex-1 truncate">{child.name}</span>
                        <span className="text-[#94A3B8]">{categoryProductIds.get(child.id) ?? 0}</span>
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
