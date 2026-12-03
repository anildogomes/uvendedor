import { useState } from "react";
import { ChevronDown, Filter, LayoutGrid, List, Trash2 } from "lucide-react";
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

function GroupRow({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-[#C6C6C8]/60 px-3 py-2 last:border-b-0">
      <label htmlFor={id} className="shrink-0 text-[15px] leading-5 text-[#1C1C1E]">
        {label}
      </label>
      <div className="min-w-0 max-w-full flex-1 text-right">{children}</div>
    </div>
  );
}

function ValueSelect({
  id,
  value,
  onValueChange,
  children,
}: {
  id: string;
  value: string;
  onValueChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger
        id={id}
        className="h-auto w-full max-w-full justify-end gap-1 border-0 bg-transparent px-0 py-0 text-[15px] font-normal leading-5 text-[#007AFF] shadow-none outline-none transition hover:bg-transparent hover:text-[#007AFF] focus:ring-0 [&>svg]:h-4 [&>svg]:w-4 [&>svg]:shrink-0 [&>svg]:text-[#C7C7CC]"
      >
        <SelectValue className="truncate text-right" />
      </SelectTrigger>
      <SelectContent>
        {children}
      </SelectContent>
    </Select>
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
      className="flex w-full min-w-0 flex-col overflow-hidden rounded-lg border border-black/10 bg-white"
    >
      <header className="flex min-h-11 shrink-0 items-center justify-between gap-2 border-b border-[#C6C6C8] bg-white px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Filter className="h-4 w-4 shrink-0 text-[#8E8E93]" strokeWidth={2} aria-hidden="true" />
          <h2 className="truncate text-[17px] font-semibold leading-5 text-[#1C1C1E]">Filtros</h2>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="shrink-0 rounded px-1.5 py-0.5 text-[15px] font-normal text-[#007AFF] outline-none transition active:opacity-50 focus-visible:ring-2 focus-visible:ring-[#007AFF]/40"
          aria-label="Limpar todos os filtros"
        >
          Limpar tudo
        </button>
      </header>

      <div className="min-h-0 flex-1">
        <fieldset className="min-w-0 border-b border-[#C6C6C8] bg-white">
          <legend className="sr-only">Condições dos filtros</legend>
          <button
            type="button"
            onClick={() => setConditionsExpanded((expanded) => !expanded)}
            className="flex w-full min-h-11 items-center gap-2 px-3 py-2 text-left outline-none transition active:bg-[#EFEFF0] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#007AFF]/40"
            aria-expanded={conditionsExpanded}
            aria-controls="dashboard-conditions-content"
          >
            <span className="text-[15px] font-medium text-[#1C1C1E]">Condições</span>
            <ChevronDown
              className={cn(
                "ml-auto h-4 w-4 shrink-0 text-[#C7C7CC] transition-transform duration-200",
                conditionsExpanded && "rotate-180",
              )}
              strokeWidth={2}
              aria-hidden="true"
            />
          </button>

          <div id="dashboard-conditions-content" hidden={!conditionsExpanded}>
            <div className="mx-2 mb-2 overflow-hidden rounded-md border border-[#C6C6C8]/70">
              <GroupRow id="dashboard-view-mode" label="Visualização">
                <div className="flex items-center justify-end gap-1" role="group" aria-label="Visualização">
                  <button
                    type="button"
                    onClick={() => onViewModeChange("grid")}
                    aria-label="Visualização em grade"
                    aria-pressed={viewMode === "grid"}
                    className={cn(
                      "grid h-7 w-7 place-items-center rounded-full transition",
                      viewMode === "grid"
                        ? "bg-[#007AFF] text-white"
                        : "bg-[#EFEFF0] text-[#8E8E93] active:bg-[#E5E5EA]",
                    )}
                  >
                    <LayoutGrid className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onViewModeChange("list")}
                    aria-label="Visualização em lista"
                    aria-pressed={viewMode === "list"}
                    className={cn(
                      "grid h-7 w-7 place-items-center rounded-full transition",
                      viewMode === "list"
                        ? "bg-[#007AFF] text-white"
                        : "bg-[#EFEFF0] text-[#8E8E93] active:bg-[#E5E5EA]",
                    )}
                  >
                    <List className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>
              </GroupRow>

              <GroupRow id="dashboard-price-list" label="Lista de preços">
                <ValueSelect
                  id="dashboard-price-list"
                  value={priceList ?? "__none"}
                  onValueChange={(value) => onPriceListChange(value === "__none" ? null : value)}
                >
                  <SelectItem value="__none">Padrão</SelectItem>
                  {priceListOptions.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.name}
                    </SelectItem>
                  ))}
                </ValueSelect>
              </GroupRow>

              <GroupRow id="dashboard-availability" label="Estoque">
                <ValueSelect
                  id="dashboard-availability"
                  value={availability}
                  onValueChange={(value) => onAvailabilityChange(value as "available" | "all")}
                >
                  <SelectItem value="available">Disponível</SelectItem>
                  <SelectItem value="all">Todos</SelectItem>
                </ValueSelect>
              </GroupRow>

              <GroupRow id="dashboard-sort-by" label="Ordenar por">
                <ValueSelect id="dashboard-sort-by" value={sortBy} onValueChange={onSortByChange}>
                  {SORT_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </ValueSelect>
              </GroupRow>
            </div>
          </div>
        </fieldset>
      </div>

      <footer className="shrink-0 border-t border-[#C6C6C8]/70 bg-white px-3 py-2 text-[11px] leading-4 text-[#8E8E93]">
        Os filtros são aplicados automaticamente
      </footer>
    </section>
  );
}
