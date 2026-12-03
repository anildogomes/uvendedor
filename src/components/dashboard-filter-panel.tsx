import { RotateCcw } from "lucide-react";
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
    <section aria-label="Filtros do painel" className="space-y-4">
      <div className="flex items-center justify-between gap-3 border-b border-[#E2E8F0] pb-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#0F172A]">Filtros do painel</p>
          <p className="mt-0.5 text-xs text-[#64748B]">Refine a exibição dos produtos</p>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-transparent px-2.5 py-1.5 text-xs font-semibold text-[#64748B] transition hover:border-[#E2E8F0] hover:bg-white hover:text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A84FF]/30"
          aria-label="Limpar todos os filtros do painel"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Limpar
        </button>
      </div>

      <div className="space-y-2 rounded-2xl border border-[#E2E8F0] bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] focus-within:border-[#0A84FF]/40">
        <label htmlFor="dashboard-price-list" className="block text-[11px] font-bold uppercase tracking-[0.1em] text-[#64748B]">
          Lista de preços
        </label>
        <Select value={priceList ?? "__none"} onValueChange={(v) => onPriceListChange(v === "__none" ? null : v)}>
          <SelectTrigger id="dashboard-price-list" aria-label="Selecionar lista de preços" className="h-10 w-full rounded-xl border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm font-medium text-[#1E293B] shadow-none transition hover:border-[#CBD5E1] focus:ring-2 focus:ring-[#0A84FF]/20">
            <SelectValue placeholder="Padrão" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__none">Padrão</SelectItem>
            {priceListOptions.map((pl) => (
              <SelectItem key={pl.id} value={pl.id}>{pl.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-[11px] leading-4 text-[#94A3B8]">Define os valores exibidos nos cards.</p>
      </div>

      <fieldset className="space-y-2 rounded-2xl border border-[#E2E8F0] bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <legend className="px-1 text-[11px] font-bold uppercase tracking-[0.1em] text-[#64748B]">
          Estoque
        </legend>
        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#F1F5F9] p-1" role="radiogroup" aria-label="Filtrar por estoque">
          <button
            type="button"
            role="radio"
            aria-checked={availability === "available"}
            onClick={() => onAvailabilityChange("available")}
            className={cn(
              "min-h-10 rounded-lg px-3 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A84FF]/40",
              availability === "available"
                ? "bg-white text-[#0F172A] shadow-sm ring-1 ring-black/5"
                : "text-[#64748B] hover:bg-white/60 hover:text-[#334155]",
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
              "min-h-10 rounded-lg px-3 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A84FF]/40",
              availability === "all"
                ? "bg-white text-[#0F172A] shadow-sm ring-1 ring-black/5"
                : "text-[#64748B] hover:bg-white/60 hover:text-[#334155]",
            )}
          >
            Todos
          </button>
        </div>
      </fieldset>

      <fieldset className="space-y-2 rounded-2xl border border-[#E2E8F0] bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <legend className="px-1 text-[11px] font-bold uppercase tracking-[0.1em] text-[#64748B]">
          Visualização
        </legend>
        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#F1F5F9] p-1" role="radiogroup" aria-label="Escolher visualização dos produtos">
          <button
            type="button"
            role="radio"
            aria-checked={viewMode === "grid"}
            onClick={() => onViewModeChange("grid")}
            className={cn(
              "min-h-10 rounded-lg px-3 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A84FF]/40",
              viewMode === "grid"
                ? "bg-white text-[#0F172A] shadow-sm ring-1 ring-black/5"
                : "text-[#64748B] hover:bg-white/60 hover:text-[#334155]",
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
              "min-h-10 rounded-lg px-3 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A84FF]/40",
              viewMode === "list"
                ? "bg-white text-[#0F172A] shadow-sm ring-1 ring-black/5"
                : "text-[#64748B] hover:bg-white/60 hover:text-[#334155]",
            )}
          >
            Lista
          </button>
        </div>
      </fieldset>

      <div className="space-y-2 rounded-2xl border border-[#E2E8F0] bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] focus-within:border-[#0A84FF]/40">
        <label htmlFor="dashboard-sort-by" className="block text-[11px] font-bold uppercase tracking-[0.1em] text-[#64748B]">
          Ordenar por
        </label>
        <Select value={sortBy} onValueChange={onSortByChange}>
          <SelectTrigger id="dashboard-sort-by" aria-label="Ordenar produtos por" className="h-10 w-full rounded-xl border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm font-medium text-[#1E293B] shadow-none transition hover:border-[#CBD5E1] focus:ring-2 focus:ring-[#0A84FF]/20">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORT_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </section>
  );
}
