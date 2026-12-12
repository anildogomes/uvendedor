import { LayoutGrid, List, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import {
  ConditionRow,
  SegmentedControl,
  SORT_OPTIONS,
  filterCardClass,
  filterTriggerClass,
} from "@/components/filter-panel-primitives";
import { cn } from "@/lib/utils";

export type StoreFacetMode = "brand" | "category";

export interface StoreFacetOption {
  id: string;
  label: string;
  parentId?: string | null;
}

/**
 * Coluna lateral de filtros da loja virtual, com o mesmo visual e layout
 * de designer da barra lateral do CRM dashboard (cards brancos compactos,
 * linhas com rótulo à esquerda e alternativas à direita, estados selecionados
 * em verde).
 * O campo "Lista de preços" não existe na loja virtual.
 */
export interface StoreFilterPanelProps {
  mode: StoreFacetMode;
  onModeChange: (mode: StoreFacetMode) => void;
  options: StoreFacetOption[];
  selected: string | null;
  onSelect: (optionId: string) => void;
  availability: "available" | "all";
  onAvailabilityChange: (value: "available" | "all") => void;
  sortBy: string;
  onSortByChange: (value: string) => void;
  viewMode: "grid" | "list";
  onViewModeChange: (value: "grid" | "list") => void;
  onReset: () => void;
  /**
   * Quando informado, exibe o botão "FECHAR" no rodapé do card de
   * marcas/categorias (usado no painel em modo mobile, que fica dentro
   * de uma folha lateral e precisa de uma ação explícita para fechar).
   */
  onClose?: () => void;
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
  onClose,
}: StoreFilterPanelProps) {
  const rootOptions = options.filter((option) => !option.parentId);
  const childrenByParent = new Map<string, StoreFacetOption[]>();
  for (const option of options) {
    if (!option.parentId) continue;
    childrenByParent.set(option.parentId, [...(childrenByParent.get(option.parentId) ?? []), option]);
  }

  const renderOption = (option: StoreFacetOption, nested = false) => {
    const isSelected = selected === option.id;
    const label = nested ? option.label.replace(/^.*?\s*\/\s*/, "") : option.label;
    return (
      <label
        key={option.id}
        className={cn(
          "flex min-h-9 cursor-pointer items-center gap-2.5 border-b border-black/[0.04] px-2.5 py-1.5 last:border-0 transition hover:bg-[#F8FAFC]",
          nested && "pl-5",
          isSelected && "bg-emerald-50",
        )}
      >
        <Checkbox
          checked={isSelected}
          onCheckedChange={() => onSelect(option.id)}
          aria-label={`Selecionar ${label}`}
        />
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-[12px] font-medium",
            isSelected ? "text-emerald-700" : "text-[#334155]",
          )}
        >
          {label}
        </span>
      </label>
    );
  };

  return (
    <section aria-label="Filtros" className="flex w-full min-w-0 flex-col gap-2.5">
      {/* Condições: visualização, estoque e ordenação */}
      <div className={filterCardClass}>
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

        <div id="store-sidebar-conditions">
          <ConditionRow id="store-view-mode" label="Visualização">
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

          <ConditionRow id="store-availability" label="Estoque">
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

          <ConditionRow id="store-sort-by" label="Ordenar por">
            <Select value={sortBy} onValueChange={onSortByChange}>
              <SelectTrigger id="store-sort-by" className={filterTriggerClass}>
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

      {/* Filtro por marca ou categoria */}
      <div className={filterCardClass}>
        <div className="min-w-0 space-y-2">
          <div
            role="radiogroup"
            aria-label="Escolher entre marcas ou categorias"
            className="grid grid-cols-2 gap-0.5 rounded-lg bg-[#F1F5F9] p-px"
          >
            {(["brand", "category"] as const).map((option) => {
              const active = mode === option;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onModeChange(option)}
                  className={cn(
                    "inline-flex h-7 min-w-0 items-center justify-center rounded-md px-1.5 text-[11px] font-semibold outline-none transition focus-visible:ring-2 focus-visible:ring-emerald-600/30",
                    active
                      ? "bg-emerald-700 text-white shadow-[0_1px_3px_rgba(4,120,87,0.25)]"
                      : "text-[#64748B] hover:bg-white/70 hover:text-emerald-700",
                  )}
                >
                  <span className="truncate">{option === "brand" ? "Marcas" : "Categorias"}</span>
                </button>
              );
            })}
          </div>

          <div className="overflow-hidden rounded-lg border border-black/[0.07] bg-white">
            <div className="max-h-[220px] min-h-0 overflow-y-auto overscroll-contain">
              {options.length === 0 ? (
                <p className="px-3 py-6 text-center text-[12px] text-[#64748B]">Nenhuma opção disponível.</p>
              ) : mode === "category" ? (
                <div>
                  {rootOptions.map((option) => (
                    <div key={option.id}>
                      {renderOption(option)}
                      {(childrenByParent.get(option.id) ?? []).map((child) => renderOption(child, true))}
                    </div>
                  ))}
                </div>
              ) : (
                <div>{options.map((option) => renderOption(option))}</div>
              )}
            </div>

            <footer className="flex min-h-9 items-center justify-between gap-2 border-t border-black/[0.06] bg-[#FAFAFA] px-2.5 py-1.5">
              <span className="text-[11px] font-semibold text-emerald-700">
                {selected ? "1 selecionada" : "0 selecionadas"}
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => selected && onSelect(selected)}
                  disabled={!selected}
                  className="inline-flex min-h-7 items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold text-emerald-700 outline-none transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-emerald-600/30"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Limpar seleção
                </button>
                {onClose ? (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Fechar filtros"
                    className="inline-flex min-h-7 items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.04em] text-white shadow-[0_1px_3px_rgba(4,120,87,0.25)] outline-none transition hover:bg-emerald-800 focus-visible:ring-2 focus-visible:ring-emerald-600/30"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Fechar
                  </button>
                ) : null}
              </div>
            </footer>
          </div>
        </div>
      </div>
    </section>
  );
}
