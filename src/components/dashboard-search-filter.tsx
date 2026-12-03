import { useMemo, useState } from "react";
import { ChevronDown, RotateCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DashboardSearchSelector } from "@/components/dashboard-search-selector";
import type { ProductCategory } from "@/lib/product-categories";
import { cn } from "@/lib/utils";

type SelectionMode = "brands" | "categories";

export interface DashboardSearchFilterProps {
  mode: SelectionMode;
  categories: ProductCategory[];
  assignments: Array<{ product_id: string; category_id: string }>;
  brands: string[];
  selectedBrands: string[];
  selectedCategoryIds: string[];
  loading?: boolean;
  expanded?: boolean;
  onModeChange: (mode: SelectionMode) => void;
  onBrandsChange: (brands: string[]) => void;
  onCategoriesChange: (categoryIds: string[]) => void;
}

export function DashboardSearchFilter({
  mode,
  categories,
  assignments,
  brands,
  selectedBrands,
  selectedCategoryIds,
  loading = false,
  expanded = false,
  onModeChange,
  onBrandsChange,
  onCategoriesChange,
}: DashboardSearchFilterProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visibleBrands = useMemo(() => {
    if (!normalizedQuery) return brands;
    return brands.filter((brand) => brand.toLocaleLowerCase().includes(normalizedQuery));
  }, [brands, normalizedQuery]);

  const visibleCategoryIds = useMemo(() => {
    if (!normalizedQuery) return categories.map((category) => category.id);
    return categories
      .filter((category) => category.is_active && category.name.toLocaleLowerCase().includes(normalizedQuery))
      .map((category) => category.id);
  }, [categories, normalizedQuery]);

  const activeCount = mode === "brands" ? selectedBrands.length : selectedCategoryIds.length;
  const visibleIds = mode === "brands" ? visibleBrands : visibleCategoryIds;
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((item) => mode === "brands" ? selectedBrands.includes(item) : selectedCategoryIds.includes(item));

  const toggleVisibleSelection = () => {
    if (mode === "brands") {
      const next = new Set(selectedBrands);
      for (const brand of visibleBrands) {
        if (allVisibleSelected) next.delete(brand);
        else next.add(brand);
      }
      onBrandsChange(Array.from(next));
      return;
    }

    const next = new Set(selectedCategoryIds);
    for (const categoryId of visibleCategoryIds) {
      if (allVisibleSelected) next.delete(categoryId);
      else next.add(categoryId);
    }
    onCategoriesChange(Array.from(next));
  };

  const clearCurrentSelection = () => {
    if (mode === "brands") onBrandsChange([]);
    else onCategoriesChange([]);
  };

  const selector = (
    <div className="min-w-0 space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar marca ou categoria"
          aria-label="Buscar marca ou categoria"
          className="h-11 w-full min-w-0 rounded-xl border border-black/[0.10] bg-white pl-10 pr-3 text-[13px] text-[#1F2937] outline-none transition placeholder:text-[#64748B] focus:border-emerald-600/40 focus:ring-2 focus:ring-emerald-600/10"
        />
      </div>

      <div className="grid grid-cols-2 rounded-xl border border-black/[0.08] bg-white p-1" role="radiogroup" aria-label="Navegar por marcas ou categorias">
        {(["brands", "categories"] as const).map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={mode === option}
            onClick={() => onModeChange(option)}
            className={cn(
              "h-9 min-w-0 rounded-[9px] px-3 text-[12px] font-semibold outline-none transition focus-visible:ring-2 focus-visible:ring-emerald-600/30",
              mode === option
                ? "bg-emerald-700 text-white shadow-[0_2px_7px_rgba(4,120,87,0.20)]"
                : "bg-white text-[#334155] hover:bg-[#F3F4F6]",
            )}
          >
            {option === "brands" ? "Marcas" : "Categorias"}
          </button>
        ))}
      </div>

      <div className="overflow-hidden rounded-xl border border-black/[0.07] bg-white">
        <div className="border-b border-black/[0.05] px-3 py-2.5">
          <label className="flex cursor-pointer items-center gap-2.5 text-[13px] font-semibold text-[#1F2937]">
            <Checkbox
              checked={allVisibleSelected}
              onCheckedChange={toggleVisibleSelection}
              aria-label="Selecionar todos os resultados visíveis"
            />
            Selecionar todos
          </label>
        </div>

        <div className="max-h-[230px] min-h-0 overflow-y-auto overscroll-contain">
          {loading ? (
            <p className="px-3 py-6 text-center text-[12px] text-[#64748B]">Carregando categorias...</p>
          ) : mode === "brands" ? (
            visibleBrands.length === 0 ? (
              <p className="px-3 py-6 text-center text-[12px] text-[#64748B]">Nenhuma marca encontrada.</p>
            ) : visibleBrands.map((brand) => (
              <label key={brand} className="flex min-h-10 cursor-pointer items-center gap-2.5 border-b border-black/[0.04] px-3 py-2 last:border-0 hover:bg-[#F8FAFC]">
                <Checkbox
                  checked={selectedBrands.includes(brand)}
                  onCheckedChange={() => onBrandsChange(selectedBrands.includes(brand) ? selectedBrands.filter((item) => item !== brand) : [...selectedBrands, brand])}
                  aria-label={`Selecionar marca ${brand}`}
                />
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[#334155]">{brand}</span>
              </label>
            ))
          ) : (
            <DashboardSearchSelector
              categories={categories}
              assignments={assignments}
              brands={visibleBrands}
              mode={mode}
              selectedBrands={selectedBrands}
              selectedCategoryIds={selectedCategoryIds}
              loading={loading}
              onModeChange={onModeChange}
              onBrandsChange={onBrandsChange}
              onCategoriesChange={onCategoriesChange}
            />
          )}
        </div>

        <footer className="flex min-h-11 items-center justify-between gap-3 border-t border-black/[0.06] bg-[#FAFAFA] px-3 py-2">
          <span className="text-[11px] font-semibold text-emerald-700">
            {activeCount} {activeCount === 1 ? "selecionada" : "selecionadas"}
          </span>
          <button
            type="button"
            onClick={clearCurrentSelection}
            disabled={activeCount === 0}
            className="inline-flex min-h-7 items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold text-emerald-700 outline-none transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-emerald-600/30"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Limpar seleção
          </button>
        </footer>
      </div>
    </div>
  );

  if (expanded) return selector;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="h-10 w-full shrink-0 justify-start gap-2 rounded-xl px-3 text-sm font-semibold text-black hover:bg-black/5"
          aria-label="Filtro de pesquisa por marcas ou categorias"
        >
          Filtro de pesquisa
          <ChevronDown className="h-4 w-4" />
          {activeCount > 0 && (
            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-emerald-700 px-1.5 text-[10px] font-bold text-white">
              {activeCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="bottom"
        className="w-[min(24rem,calc(100vw-1rem))] rounded-2xl border-[#E2E8F0] bg-white p-3 shadow-[0_24px_60px_rgba(15,23,42,0.16)]"
      >
        {selector}
      </PopoverContent>
    </Popover>
  );
}
