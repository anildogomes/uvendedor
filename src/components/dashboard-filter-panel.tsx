import { useState } from "react";
import { ChevronDown, Filter, SlidersHorizontal, Trash2 } from "lucide-react";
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
  { value: "sku_asc", label: "Referência A–Z" },
  { value: "sku_desc", label: "Referência Z–A" },
  { value: "name_asc", label: "Descrição A–Z" },
  { value: "name_desc", label: "Descrição Z–A" },
  { value: "brand_asc", label: "Marca A–Z" },
  { value: "brand_desc", label: "Marca Z–A" },
  { value: "price_asc", label: "Menor preço" },
  { value: "price_desc", label: "Maior preço" },
];

function ConditionSelect({
  id,
  label,
  value,
  onValueChange,
  children,
}: {
  id: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-[11px] font-semibold text-[#334155]">
        {label}
      </label>
      <Select value={value} onValueChange={onValueChange}>
        <SelectTrigger
          id={id}
          className="h-11 w-full min-w-0 rounded-xl border-black/[0.09] bg-white px-3 text-[13px] font-medium text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.03)] outline-none transition hover:border-black/[0.16] focus:ring-2 focus:ring-emerald-600/15"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {children}
        </SelectContent>
      </Select>
    </div>
  );
}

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
  const [conditionsExpanded, setConditionsExpanded] = useState(false);

  return (
    <section
      aria-label="Filtros"
      className="flex w-full min-w-0 flex-col overflow-hidden rounded-[22px] border border-black/[0.07] bg-white shadow-[0_12px_36px_rgba(15,23,42,0.07)]"
    >
      <header className="flex min-h-[72px] shrink-0 items-center justify-between gap-3 border-b border-black/[0.06] bg-white px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700">
            <Filter className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <h2 className="truncate text-[19px] font-semibold tracking-[-0.025em] text-[#111827]">Filtros</h2>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl px-2 py-1.5 text-[12px] font-semibold text-emerald-700 outline-none transition hover:bg-emerald-50 focus-visible:ring-2 focus-visible:ring-emerald-600/30"
          aria-label="Limpar todos os filtros"
        >
          <Trash2 className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
          <span>Limpar tudo</span>
        </button>
      </header>

      <div className="min-h-0 flex-1 p-3.5">
        <fieldset className="min-w-0 rounded-[18px] bg-[#F5F6F7] p-3">
          <legend className="sr-only">Condições dos filtros</legend>
          <button
            type="button"
            onClick={() => setConditionsExpanded((expanded) => !expanded)}
            className="mb-3 flex w-full items-center gap-2 rounded-lg px-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30"
            aria-expanded={conditionsExpanded}
            aria-controls="dashboard-conditions-content"
          >
            <span className="h-5 w-1 rounded-full bg-emerald-600" aria-hidden="true" />
            <span className="text-[15px] font-semibold tracking-[-0.01em] text-[#111827]">Condições</span>
            <SlidersHorizontal className="ml-auto h-4 w-4 text-[#64748B]" aria-hidden="true" />
            <ChevronDown
              className={cn(
                "h-4 w-4 shrink-0 text-[#64748B] transition-transform duration-200",
                conditionsExpanded && "rotate-180",
              )}
              strokeWidth={2}
              aria-hidden="true"
            />
          </button>

          <div
            id="dashboard-conditions-content"
            hidden={!conditionsExpanded}
            className="space-y-2.5"
          >
            <ConditionSelect
              id="dashboard-price-list"
              label="Lista de preços"
              value={priceList ?? "__none"}
              onValueChange={(value) => onPriceListChange(value === "__none" ? null : value)}
            >
              <SelectItem value="__none">Padrão</SelectItem>
              {priceListOptions.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.name}
                </SelectItem>
              ))}
            </ConditionSelect>

            <ConditionSelect
              id="dashboard-availability"
              label="Estoque"
              value={availability}
              onValueChange={(value) => onAvailabilityChange(value as "available" | "all")}
            >
              <SelectItem value="available">Disponível</SelectItem>
              <SelectItem value="all">Todos</SelectItem>
            </ConditionSelect>

            <ConditionSelect
              id="dashboard-view-mode"
              label="Visualização"
              value={viewMode}
              onValueChange={(value) => onViewModeChange(value as "grid" | "list")}
            >
              <SelectItem value="grid">Grade</SelectItem>
              <SelectItem value="list">Lista</SelectItem>
            </ConditionSelect>

            <ConditionSelect
              id="dashboard-sort-by"
              label="Ordenar por"
              value={sortBy}
              onValueChange={onSortByChange}
            >
              {SORT_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </ConditionSelect>
          </div>
        </fieldset>
      </div>

      <footer className="shrink-0 border-t border-black/[0.05] bg-white px-4 py-2.5 text-[10px] leading-4 text-[#94A3B8]">
        Os filtros são aplicados automaticamente
      </footer>
    </section>
  );
}
