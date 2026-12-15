import { LayoutGrid, List, RotateCcw } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DashboardSearchFilter } from "@/components/dashboard-search-filter";
import { SegmentedControl, SORT_OPTIONS } from "@/components/filter-panel-primitives";
import type { ProductCategory } from "@/lib/product-categories";

type SelectionMode = "brands" | "categories";

export interface DashboardFilterBarProps {
  priceList: string | null;
  onPriceListChange: (value: string | null) => void;
  priceListOptions: { id: string; name: string; adjustment_type: string; adjustment_percent: number }[];
  availability: "available" | "all";
  onAvailabilityChange: (value: "available" | "all") => void;
  sortBy: string;
  onSortByChange: (value: string) => void;
  viewMode: "grid" | "list";
  onViewModeChange: (value: "grid" | "list") => void;
  onReset: () => void;
  searchMode: SelectionMode;
  categories: ProductCategory[];
  assignments: Array<{ product_id: string; category_id: string }>;
  brands: string[];
  selectedBrands: string[];
  selectedCategoryIds: string[];
  loading?: boolean;
  onSearchModeChange: (mode: SelectionMode) => void;
  onBrandsChange: (brands: string[]) => void;
  onCategoriesChange: (categoryIds: string[]) => void;
}

const barLabelClass = "shrink-0 text-[11px] font-medium leading-4 text-[#64748B]";
const barSelectClass =
  "h-8 w-[10rem] rounded-lg border border-black/10 bg-[#F8FAFC] px-2 text-[12px] font-medium text-[#334155] shadow-none outline-none transition hover:bg-[#F1F5F9] focus:ring-0 [&>span]:truncate";

/**
 * Barra horizontal de filtros do dashboard no modo PC.
 * Substitui a barra lateral: mantém os mesmos controles (lista de preços,
 * visualização, estoque, ordenação e marcas/categorias) numa linha abaixo
 * da busca, ao lado dos botões de catálogo e seleção.
 */
export function DashboardFilterBar({
  priceList,
  onPriceListChange,
  priceListOptions,
  availability,
  onAvailabilityChange,
  sortBy,
  onSortByChange,
  viewMode,
  onViewModeChange,
  onReset,
  searchMode,
  categories,
  assignments,
  brands,
  selectedBrands,
  selectedCategoryIds,
  loading = false,
  onSearchModeChange,
  onBrandsChange,
  onCategoriesChange,
}: DashboardFilterBarProps) {
  return (
    <div aria-label="Filtros" className="hidden min-w-0 flex-wrap items-center gap-x-3 gap-y-2 xl:flex">
      <div className="flex min-w-0 items-center gap-1.5">
        <span className={barLabelClass}>Lista de preços</span>
        <Select value={priceList ?? "__none"} onValueChange={(value) => onPriceListChange(value === "__none" ? null : value)}>
          <SelectTrigger aria-label="Lista de preços" className={barSelectClass}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__none">Padrão</SelectItem>
            {priceListOptions.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                {option.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex min-w-0 items-center gap-1.5">
        <span className={barLabelClass}>Visualização</span>
        <SegmentedControl
          ariaLabel="Visualização"
          value={viewMode}
          onChange={onViewModeChange}
          options={[
            { value: "grid", label: "Grade", icon: <LayoutGrid className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" /> },
            { value: "list", label: "Lista", icon: <List className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" /> },
          ]}
        />
      </div>

      <div className="flex min-w-0 items-center gap-1.5">
        <span className={barLabelClass}>Estoque</span>
        <SegmentedControl
          ariaLabel="Estoque"
          value={availability}
          onChange={onAvailabilityChange}
          options={[
            { value: "available", label: "Disponível" },
            { value: "all", label: "Todos" },
          ]}
        />
      </div>

      <div className="flex min-w-0 items-center gap-1.5">
        <span className={barLabelClass}>Ordenar por</span>
        <Select value={sortBy} onValueChange={onSortByChange}>
          <SelectTrigger aria-label="Ordenar por" className={`${barSelectClass} w-[11rem]`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORT_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <DashboardSearchFilter
        compact
        mode={searchMode}
        categories={categories}
        assignments={assignments}
        brands={brands}
        selectedBrands={selectedBrands}
        selectedCategoryIds={selectedCategoryIds}
        loading={loading}
        onModeChange={onSearchModeChange}
        onBrandsChange={onBrandsChange}
        onCategoriesChange={onCategoriesChange}
      />

      <button
        type="button"
        onClick={onReset}
        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-[#64748B] outline-none transition hover:bg-[#F1F5F9] hover:text-[#1C1C1E] focus-visible:ring-2 focus-visible:ring-emerald-600/30"
      >
        <RotateCcw className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
        Limpar
      </button>
    </div>
  );
}
