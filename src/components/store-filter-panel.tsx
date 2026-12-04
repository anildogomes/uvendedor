import { DashboardFilterPanel } from "@/components/dashboard-filter-panel";
import { cn } from "@/lib/utils";

export type StoreFacetMode = "brand" | "category";

/**
 * Coluna lateral de filtros da loja virtual, no mesmo padrão do CRM:
 * filtro por marca ou categoria + Visualização, Estoque e Ordenar por.
 * O campo "Lista de preços" não existe na loja virtual.
 */
export interface StoreFilterPanelProps {
  mode: StoreFacetMode;
  onModeChange: (mode: StoreFacetMode) => void;
  options: string[];
  selected: string | null;
  onSelect: (option: string) => void;
  availability: "available" | "all";
  onAvailabilityChange: (value: "available" | "all") => void;
  sortBy: string;
  onSortByChange: (value: string) => void;
  viewMode: "grid" | "list";
  onViewModeChange: (value: "grid" | "list") => void;
  onReset: () => void;
}

export function StoreFilterPanel({
  mode,
  onModeChange,
  options,
  selected,
  onSelect,
  availability,
  onAvailabilityChange,
  sortBy,
  onSortByChange,
  viewMode,
  onViewModeChange,
  onReset,
}: StoreFilterPanelProps) {
  return (
    <div className="space-y-4">
      <DashboardFilterPanel
        priceList={null}
        onPriceListChange={() => {}}
        priceListOptions={[]}
        showPriceList={false}
        availability={availability}
        onAvailabilityChange={onAvailabilityChange}
        sortBy={sortBy}
        onSortByChange={onSortByChange}
        viewMode={viewMode}
        onViewModeChange={onViewModeChange}
        onReset={onReset}
      />

      <section
        aria-label="Filtrar por marca ou categoria"
        className="flex w-full min-w-0 flex-col overflow-hidden rounded-lg border border-black/10 bg-white"
      >
        <header className="flex min-h-11 shrink-0 items-center justify-between gap-2 border-b border-[#C6C6C8] bg-white px-3 py-2">
          <h2 className="truncate text-[17px] font-semibold leading-5 text-[#1C1C1E]">Filtrar por</h2>
          <button
            type="button"
            onClick={onReset}
            className="shrink-0 text-[13px] leading-5 text-[#007AFF] transition hover:opacity-70"
          >
            Limpar
          </button>
        </header>

        <div className="mx-2 my-2 space-y-2">
          <div
            role="radiogroup"
            aria-label="Escolher entre marcas ou categorias"
            className="grid grid-cols-2 rounded-xl border border-black/[0.08] bg-white p-1"
          >
            {(["brand", "category"] as const).map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={mode === option}
                onClick={() => onModeChange(option)}
                className={cn(
                  "h-9 min-w-0 rounded-[9px] px-3 text-[12px] font-semibold outline-none transition focus-visible:ring-2 focus-visible:ring-[#007AFF]/30",
                  mode === option
                    ? "bg-[#007AFF] text-white shadow-[0_2px_7px_rgba(0,122,255,0.20)]"
                    : "bg-white text-[#334155] hover:bg-[#F3F4F6]",
                )}
              >
                {option === "brand" ? "Marcas" : "Categorias"}
              </button>
            ))}
          </div>

          <div className="max-h-64 overflow-y-auto rounded-md border border-[#C6C6C8]/70 p-2">
            {options.length === 0 ? (
              <p className="px-1 py-1 text-[13px] text-[#8E8E93]">Nenhuma opção disponível.</p>
            ) : (
              <div className="space-y-0.5">
                {options.map((option) => (
                  <label
                    key={option}
                    className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-[15px] leading-5 text-[#1C1C1E] transition hover:bg-[#EFEFF0]"
                  >
                    <input
                      type="checkbox"
                      checked={selected === option}
                      onChange={() => onSelect(option)}
                      className="h-4 w-4 shrink-0 rounded border-[#C6C6C8] accent-[#007AFF]"
                    />
                    <span className="truncate">{option}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
