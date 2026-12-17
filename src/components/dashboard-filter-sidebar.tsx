import { LayoutGrid, List, RotateCcw, SlidersHorizontal } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DashboardSearchFilter } from "@/components/dashboard-search-filter";
import {
  ConditionRow,
  SegmentedControl,
  SORT_OPTIONS,
  filterTriggerClass,
} from "@/components/filter-panel-primitives";
import type { ProductCategory } from "@/lib/product-categories";

type SelectionMode = "brands" | "categories";

export interface DashboardFilterSidebarProps {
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
  /** Fecha o container externo (ex.: o diálogo de filtros do mobile). */
  onClose?: () => void;
}


/**
 * Barra lateral de filtros do dashboard no modo PC.
 * Mantém os mesmos controles e regras do painel original
 * (visualização grade/lista, lista de preços, estoque, ordenação e marcas/categorias).
 */
export function DashboardFilterSidebar({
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
  onClose,
}: DashboardFilterSidebarProps) {
  return (
    <section aria-label="Filtros" className="flex w-full min-w-0 flex-col gap-2.5">
      <div className="rounded-xl border border-black/[0.06] bg-white p-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <header className="mb-1.5 flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-[#E7F4EE] text-[#047857]">
              <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            </span>
            <h2 className="truncate text-[13px] font-semibold leading-4 text-[#1C1C1E]">Filtros</h2>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={onReset}
              className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[11px] font-semibold text-[#64748B] outline-none transition hover:bg-[#F1F5F9] hover:text-[#1C1C1E] focus-visible:ring-2 focus-visible:ring-emerald-600/30"
            >
              <RotateCcw className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
              Limpar
            </button>
          </div>
        </header>

        <div id="dashboard-sidebar-conditions">
          <ConditionRow id="dashboard-price-list" label="Lista de preços">
            <Select
              value={priceList ?? "__none"}
              onValueChange={(value) => onPriceListChange(value === "__none" ? null : value)}
            >
              <SelectTrigger id="dashboard-price-list" className={filterTriggerClass}>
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
          </ConditionRow>

          <ConditionRow id="dashboard-view-mode" label="Visualização">
            <SegmentedControl
              ariaLabel="Visualização"
              value={viewMode}
              onChange={onViewModeChange}
              options={[
                { value: "grid", label: "Grade", icon: <LayoutGrid className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" /> },
                { value: "list", label: "Lista", icon: <List className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" /> },
              ]}
            />
          </ConditionRow>

          <ConditionRow id="dashboard-availability" label="Estoque">
            <SegmentedControl
              ariaLabel="Estoque"
              value={availability}
              onChange={onAvailabilityChange}
              options={[
                { value: "available", label: "Disponível" },
                { value: "all", label: "Todos" },
              ]}
            />
          </ConditionRow>

          <ConditionRow id="dashboard-sort-by" label="Ordenar por">
            <Select value={sortBy} onValueChange={onSortByChange}>
              <SelectTrigger id="dashboard-sort-by" className={filterTriggerClass}>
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
          </ConditionRow>
        </div>
      </div>

      <div className="rounded-xl border border-black/[0.06] bg-white p-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <DashboardSearchFilter
          expanded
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
          onClose={onClose}
        />
      </div>
    </section>
  );
}
