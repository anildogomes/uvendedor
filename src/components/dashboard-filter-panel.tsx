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
    <section aria-label="Filtros do painel" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Filtros do painel</p>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-[#64748B] transition hover:bg-[#F1F5F9] hover:text-[#0F172A]"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Limpar
        </button>
      </div>

      <div className="space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Lista de preços</p>
        <Select value={priceList ?? "__none"} onValueChange={(v) => onPriceListChange(v === "__none" ? null : v)}>
          <SelectTrigger className="h-10 w-full rounded-lg border-[#E2E8F0] bg-white text-sm font-medium text-[#1E293B]">
            <SelectValue placeholder="Padrão" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__none">Padrão</SelectItem>
            {priceListOptions.map((pl) => (
              <SelectItem key={pl.id} value={pl.id}>{pl.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Estoque</p>
        <div className="flex items-center gap-1 rounded-full border border-[#E2E8F0] bg-white p-1">
          <button type="button" onClick={() => onAvailabilityChange("available")} className={cn("flex-1 rounded-full px-3 py-2 text-xs font-semibold transition", availability === "available" ? "bg-[#0F172A] text-white shadow-sm" : "text-[#64748B] hover:text-[#1E293B]")}>Disponível</button>
          <button type="button" onClick={() => onAvailabilityChange("all")} className={cn("flex-1 rounded-full px-3 py-2 text-xs font-semibold transition", availability === "all" ? "bg-[#0F172A] text-white shadow-sm" : "text-[#64748B] hover:text-[#1E293B]")}>Todos</button>
        </div>
      </div>

      <div className="space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Visualização</p>
        <div className="flex items-center gap-1 rounded-full border border-[#E2E8F0] bg-white p-1">
          <button type="button" onClick={() => onViewModeChange("grid")} className={cn("flex-1 rounded-full px-3 py-2 text-xs font-semibold transition", viewMode === "grid" ? "bg-[#0F172A] text-white shadow-sm" : "text-[#64748B] hover:text-[#1E293B]")}>Grade</button>
          <button type="button" onClick={() => onViewModeChange("list")} className={cn("flex-1 rounded-full px-3 py-2 text-xs font-semibold transition", viewMode === "list" ? "bg-[#0F172A] text-white shadow-sm" : "text-[#64748B] hover:text-[#1E293B]")}>Lista</button>
        </div>
      </div>

      <div className="space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Ordenar por</p>
        <Select value={sortBy} onValueChange={onSortByChange}>
          <SelectTrigger className="h-10 w-full rounded-lg border-[#E2E8F0] bg-white text-sm font-medium text-[#1E293B]"><SelectValue /></SelectTrigger>
          <SelectContent>{SORT_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    </section>
  );
}
