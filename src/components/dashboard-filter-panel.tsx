import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export interface DashboardFilterPanelProps {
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
}

const SORT_OPTIONS = [
  { value: "sku_asc", label: "Referência ↗" },
  { value: "sku_desc", label: "Referência ↘" },
  { value: "name_asc", label: "Descrição A-Z" },
  { value: "name_desc", label: "Descrição Z-A" },
  { value: "brand_asc", label: "Marca A-Z" },
  { value: "brand_desc", label: "Marca Z-A" },
  { value: "price_asc", label: "Menor preço" },
  { value: "price_desc", label: "Maior preço" },
];

export function DashboardFilterPanel({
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
}: DashboardFilterPanelProps) {
  return (
    <section aria-label="Filtros do painel" className="w-full min-w-0 rounded-2xl border border-[#E2E8F0] bg-white p-3 shadow-[0_8px_24px_rgba(15,23,42,0.04)] sm:p-4">
      <div className="mb-4 flex items-start justify-between gap-2 border-b border-[#E2E8F0] pb-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#EFF6FF] text-[#0A84FF]">
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-[#0F172A]">Filtros do painel</h2>
            <p className="mt-0.5 text-xs leading-4 text-[#64748B]">Refine os produtos exibidos</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-[#64748B] transition hover:bg-[#F1F5F9] hover:text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A84FF]/30"
          aria-label="Limpar todos os filtros do painel"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Limpar</span>
        </button>
      </div>

      <div className="space-y-3">
        <div className="min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/70 p-3">
          <label htmlFor="dashboard-price-list" className="mb-2 block text-xs font-semibold text-[#475569]">
            Lista de preços
          </label>
          <Select value={priceList ?? "__none"} onValueChange={(value) => onPriceListChange(value === "__none" ? null : value)}>
            <SelectTrigger id="dashboard-price-list" aria-label="Selecionar lista de preços" className="h-10 w-full min-w-0 rounded-lg border-[#CBD5E1] bg-white px-3 text-sm font-medium text-[#1E293B] shadow-sm transition hover:border-[#94A3B8] focus:ring-2 focus:ring-[#0A84FF]/20">
              <SelectValue placeholder="Padrão" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none">Padrão</SelectItem>
              {priceListOptions.map((option) => (
                <SelectItem key={option.id} value={option.id}>{option.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <fieldset className="min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/70 p-3">
          <legend className="px-1 text-xs font-semibold text-[#475569]">Estoque</legend>
          <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#E2E8F0]/60 p-1" role="radiogroup" aria-label="Filtrar por estoque">
            <button
              type="button"
              role="radio"
              aria-checked={availability === "available"}
              onClick={() => onAvailabilityChange("available")}
              className={cn(
                "min-w-0 rounded-md px-2 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A84FF]/40",
                availability === "available"
                  ? "bg-white text-[#0F172A] shadow-sm ring-1 ring-black/5"
                  : "text-[#64748B] hover:bg-white/70 hover:text-[#334155]",
              )}
            >
              Disponível
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={availability === "all"}
              onClick={() => onAvailabilityChange("all")}
              className={cn(
                "min-w-0 rounded-md px-2 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A84FF]/40",
                availability === "all"
                  ? "bg-white text-[#0F172A] shadow-sm ring-1 ring-black/5"
                  : "text-[#64748B] hover:bg-white/70 hover:text-[#334155]",
              )}
            >
              Todos
            </button>
          </div>
        </fieldset>

        <fieldset className="min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/70 p-3">
          <legend className="px-1 text-xs font-semibold text-[#475569]">Visualização</legend>
          <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#E2E8F0]/60 p-1" role="radiogroup" aria-label="Escolher visualização dos produtos">
            <button
              type="button"
              role="radio"
              aria-checked={viewMode === "grid"}
              onClick={() => onViewModeChange("grid")}
              className={cn(
                "min-w-0 rounded-md px-2 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A84FF]/40",
                viewMode === "grid"
                  ? "bg-white text-[#0F172A] shadow-sm ring-1 ring-black/5"
                  : "text-[#64748B] hover:bg-white/70 hover:text-[#334155]",
              )}
            >
              Grade
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={viewMode === "list"}
              onClick={() => onViewModeChange("list")}
              className={cn(
                "min-w-0 rounded-md px-2 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A84FF]/40",
                viewMode === "list"
                  ? "bg-white text-[#0F172A] shadow-sm ring-1 ring-black/5"
                  : "text-[#64748B] hover:bg-white/70 hover:text-[#334155]",
              )}
            >
              Lista
            </button>
          </div>
        </fieldset>

        <div className="min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/70 p-3">
          <label htmlFor="dashboard-sort-by" className="mb-2 block text-xs font-semibold text-[#475569]">
            Ordenar por
          </label>
          <Select value={sortBy} onValueChange={onSortByChange}>
            <SelectTrigger id="dashboard-sort-by" aria-label="Ordenar produtos por" className="h-10 w-full min-w-0 rounded-lg border-[#CBD5E1] bg-white px-3 text-sm font-medium text-[#1E293B] shadow-sm transition hover:border-[#94A3B8] focus:ring-2 focus:ring-[#0A84FF]/20">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    </section>
  );
}
