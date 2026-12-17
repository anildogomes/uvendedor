import { ArrowUpDown, ChartColumnIncreasing, LayoutGrid, List, Package, RotateCcw, Tag } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { DashboardSearchFilter } from "@/components/dashboard-search-filter";
import { SORT_OPTIONS } from "@/components/filter-panel-primitives";
import type { ProductCategory } from "@/lib/product-categories";
import { cn } from "@/lib/utils";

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
  /** Total de produtos retornados pela pesquisa (exibido ao lado dos filtros). */
  resultCount?: number | null;
  /** Habilita o botão "Limpar tudo" apenas quando há filtro ativo. */
  canReset?: boolean;
  onSearchModeChange: (mode: SelectionMode) => void;
  onBrandsChange: (brands: string[]) => void;
  onCategoriesChange: (categoryIds: string[]) => void;
}

const barIconClass = "h-3.5 w-3.5 shrink-0 text-[#64748B]";
const barDividerClass = "mx-0.5 h-4 w-px shrink-0 bg-black/[0.08]";
const barItemClass =
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium text-[#334155] outline-none transition hover:bg-[#F1F5F9] focus-visible:ring-2 focus-visible:ring-emerald-600/30";

/**
 * Barra horizontal de ferramentas do dashboard.
 * Reúne categorias, marcas, ordenação, visualização, estoque, contador de
 * (barra de ferramentas usada apenas no desktop; no mobile/tablet os mesmos
 * filtros ficam no ícone de filtro dentro da barra de busca)
 * resultados e o botão "Limpar tudo" numa única linha compacta abaixo da busca.
 */
export function DashboardFilterBar({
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
  resultCount = null,
  canReset = true,
  onSearchModeChange,
  onBrandsChange,
  onCategoriesChange,
}: DashboardFilterBarProps) {
  const sharedSelectorProps = {
    compact: true,
    triggerVariant: "toolbar" as const,
    hideModeToggle: true,
    categories,
    assignments,
    brands,
    selectedBrands,
    selectedCategoryIds,
    loading,
    onModeChange: onSearchModeChange,
    onBrandsChange,
    onCategoriesChange,
  };

  return (
    <div
      aria-label="Filtros"
      className="flex w-full min-w-0 items-center gap-1 overflow-x-auto rounded-xl border border-black/[0.06] bg-white px-1.5 py-1 shadow-[0_1px_2px_rgba(15,23,42,0.04)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <DashboardSearchFilter
        {...sharedSelectorProps}
        mode="categories"
        triggerIcon={<List className={barIconClass} strokeWidth={2} />}
      />

      <span className={barDividerClass} aria-hidden="true" />

      <DashboardSearchFilter
        {...sharedSelectorProps}
        mode="brands"
        triggerIcon={<Tag className={barIconClass} strokeWidth={2} />}
      />

      <span className={barDividerClass} aria-hidden="true" />

      <Select value={sortBy} onValueChange={onSortByChange}>
        <SelectTrigger
          aria-label={`Ordenar por (${SORT_OPTIONS.find((option) => option.value === sortBy)?.label ?? ""})`}
          className={cn(
            barItemClass,
            "w-auto shrink-0 justify-start gap-1.5 border-0 bg-transparent p-2 shadow-none focus:ring-0 [&>svg]:h-3 [&>svg]:w-3 [&>svg]:shrink-0 [&>svg]:text-[#94A3B8]",
          )}
        >
          <ArrowUpDown className={barIconClass} strokeWidth={2} aria-hidden="true" />
          <span className="text-[12px] font-medium text-[#334155]">Ordenar por</span>
        </SelectTrigger>
        <SelectContent>
          {SORT_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <span className={barDividerClass} aria-hidden="true" />

      <Select value={viewMode} onValueChange={(value) => onViewModeChange(value as "grid" | "list")}>
        <SelectTrigger
          aria-label={`Visualização (${viewMode === "list" ? "Lista" : "Grade"})`}
          className={cn(
            barItemClass,
            "w-auto shrink-0 justify-start gap-1.5 border-0 bg-transparent p-2 shadow-none focus:ring-0 [&>svg]:h-3 [&>svg]:w-3 [&>svg]:shrink-0 [&>svg]:text-[#94A3B8]",
          )}
        >
          <LayoutGrid className={barIconClass} strokeWidth={2} aria-hidden="true" />
          <span className="text-[12px] font-medium text-[#334155]">Visualização</span>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="grid">
            <span className="inline-flex items-center gap-1.5">
              <LayoutGrid className="h-3.5 w-3.5 text-[#64748B]" strokeWidth={2} aria-hidden="true" />
              Grade
            </span>
          </SelectItem>
          <SelectItem value="list">
            <span className="inline-flex items-center gap-1.5">
              <List className="h-3.5 w-3.5 text-[#64748B]" strokeWidth={2} aria-hidden="true" />
              Lista
            </span>
          </SelectItem>
        </SelectContent>
      </Select>

      <span className={barDividerClass} aria-hidden="true" />

      <Select
        value={availability}
        onValueChange={(value) => onAvailabilityChange(value as "available" | "all")}
      >
        <SelectTrigger
          aria-label={`Estoque (${availability === "available" ? "Disponível" : "Todos"})`}
          className={cn(
            barItemClass,
            "w-auto shrink-0 justify-start gap-1.5 border-0 bg-transparent p-2 shadow-none focus:ring-0 [&>svg]:h-3 [&>svg]:w-3 [&>svg]:shrink-0 [&>svg]:text-[#94A3B8]",
          )}
        >
          <ChartColumnIncreasing className={barIconClass} strokeWidth={2} aria-hidden="true" />
          <span className="text-[12px] font-medium text-[#334155]">Estoque</span>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="available">Disponível</SelectItem>
          <SelectItem value="all">Todos</SelectItem>
        </SelectContent>
      </Select>

      <div className="ml-auto flex shrink-0 items-center gap-2 pl-1">
        <span className={barDividerClass} aria-hidden="true" />
        <span
          className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] text-[#334155]"
          aria-live="polite"
        >
          <Package className={barIconClass} strokeWidth={2} aria-hidden="true" />
          <span className="font-semibold tabular-nums">{resultCount ?? 0}</span>
          <span className="text-[#64748B]">resultados</span>
        </span>
        <button
          type="button"
          onClick={onReset}
          disabled={!canReset}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-black/[0.08] bg-[#F8FAFC] px-2.5 text-[12px] font-semibold text-[#334155] outline-none transition hover:bg-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-emerald-600/30"
        >
          <RotateCcw className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
          Limpar tudo
        </button>
      </div>
    </div>
  );
}
