import { RotateCcw, SlidersHorizontal, ChevronDown, PackageCheck, Rows3, LayoutGrid, ListOrdered, Tag } from "lucide-react";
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

function FilterSection({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Tag;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <fieldset className="min-w-0 border-0 p-0">
      <legend className="mb-2 flex w-full items-center gap-1.5 text-[11px] font-semibold tracking-[0.01em] text-[#64748B]">
        <Icon className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" aria-hidden="true" />
        <span>{title}</span>
      </legend>
      {children}
    </fieldset>
  );
}

function SegmentedOption({
  active,
  icon: Icon,
  label,
  iconOnly = false,
  onClick,
}: {
  active: boolean;
  icon?: typeof Tag;
  label: string;
  iconOnly?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2 py-1.5 text-xs font-medium outline-none transition-all duration-200 focus-visible:ring-2 focus-visible:ring-[#0A84FF]/35",
        active
          ? "bg-white text-[#0F172A] shadow-[0_1px_3px_rgba(15,23,42,0.12),0_0_0_0.5px_rgba(15,23,42,0.05)]"
          : "text-[#64748B] hover:bg-white/60 hover:text-[#334155]",
      )}
    >
      {Icon ? <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
      {!iconOnly && <span className="min-w-0 truncate">{label}</span>}
    </button>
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
  return (
    <section
      aria-label="Filtros do painel"
      className="w-full min-w-0 overflow-hidden rounded-[20px] border border-black/[0.06] bg-white/90 shadow-[0_12px_36px_rgba(15,23,42,0.08)] backdrop-blur-xl"
    >
      <header className="border-b border-black/[0.06] bg-gradient-to-b from-white to-[#F8FAFC]/70 px-4 py-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#0A84FF]/10 text-[#0A84FF] shadow-[inset_0_0_0_1px_rgba(10,132,255,0.08)]">
              <SlidersHorizontal className="h-[18px] w-[18px]" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-[14px] font-semibold tracking-[-0.01em] text-[#0F172A]">Filtros do painel</h2>
              <p className="mt-0.5 truncate text-[11px] leading-4 text-[#94A3B8]">Refine os produtos exibidos</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium text-[#64748B] outline-none transition hover:bg-[#F1F5F9] hover:text-[#0F172A] focus-visible:ring-2 focus-visible:ring-[#0A84FF]/30"
            aria-label="Limpar todos os filtros do painel"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Limpar</span>
          </button>
        </div>
      </header>

      <div className="space-y-5 px-4 py-4">
        <FilterSection icon={LayoutGrid} title="VISUALIZAÇÃO">
          <div
            className="flex w-full min-w-0 gap-1 rounded-xl bg-[#EEF0F3] p-1"
            role="radiogroup"
            aria-label="Escolher visualização dos produtos"
          >
            <SegmentedOption
              active={viewMode === "grid"}
              icon={LayoutGrid}
              label="Grade"
              iconOnly
              onClick={() => onViewModeChange("grid")}
            />
            <SegmentedOption
              active={viewMode === "list"}
              icon={Rows3}
              label="Lista"
              iconOnly
              onClick={() => onViewModeChange("list")}
            />
          </div>
        </FilterSection>

        <FilterSection icon={Tag} title="LISTA DE PREÇOS">
          <Select value={priceList ?? "__none"} onValueChange={(value) => onPriceListChange(value === "__none" ? null : value)}>
            <SelectTrigger
              id="dashboard-price-list"
              aria-label="Selecionar lista de preços"
              className="h-10 w-full min-w-0 rounded-xl border-black/[0.08] bg-[#F5F6F8] px-3 text-[13px] font-medium text-[#334155] shadow-none outline-none transition hover:border-black/[0.14] hover:bg-white focus:ring-2 focus:ring-[#0A84FF]/20"
            >
              <SelectValue placeholder="Padrão" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none">Padrão</SelectItem>
              {priceListOptions.map((option) => (
                <SelectItem key={option.id} value={option.id}>{option.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterSection>

        <FilterSection icon={PackageCheck} title="ESTOQUE">
          <div
            className="flex w-full min-w-0 gap-1 rounded-xl bg-[#EEF0F3] p-1"
            role="radiogroup"
            aria-label="Filtrar por estoque"
          >
            <SegmentedOption
              active={availability === "available"}
              label="Disponível"
              onClick={() => onAvailabilityChange("available")}
            />
            <SegmentedOption
              active={availability === "all"}
              label="Todos"
              onClick={() => onAvailabilityChange("all")}
            />
          </div>
        </FilterSection>

        <FilterSection icon={ListOrdered} title="ORDENAR POR">
          <Select value={sortBy} onValueChange={onSortByChange}>
            <SelectTrigger
              id="dashboard-sort-by"
              aria-label="Ordenar produtos por"
              className="h-10 w-full min-w-0 rounded-xl border-black/[0.08] bg-[#F5F6F8] px-3 text-[13px] font-medium text-[#334155] shadow-none outline-none transition hover:border-black/[0.14] hover:bg-white focus:ring-2 focus:ring-[#0A84FF]/20"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterSection>
      </div>

      <footer className="border-t border-black/[0.05] bg-[#F8FAFC]/70 px-4 py-2.5 text-center text-[10px] leading-4 text-[#94A3B8]">
        Os filtros são aplicados automaticamente
      </footer>
    </section>
  );
}
