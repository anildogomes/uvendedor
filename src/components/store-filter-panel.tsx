import { useMemo, useState } from "react";
import { ChevronRight, LayoutGrid, List, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  ConditionRow,
  SegmentedControl,
  SORT_OPTIONS,
  filterCardClass,
  filterTriggerClass,
} from "@/components/filter-panel-primitives";
import { cn } from "@/lib/utils";
import { storeCategoryChildLabel } from "@/lib/store-category-label";

export type StoreFacetMode = "brand" | "category";

export interface StoreFacetOption {
  id: string;
  label: string;
  parentId?: string | null;
}

/** Quantidade inicial de categorias visíveis antes de "Veja todas as categorias". */
const CATEGORY_PREVIEW_COUNT = 4;

/**
 * Coluna lateral de filtros da loja virtual, com o mesmo visual e layout
 * de designer da barra lateral do CRM dashboard (cards brancos compactos,
 * linhas com rótulo à esquerda e alternativas à direita, estados selecionados
 * em verde).
 * O card de Categorias/Marcas clona o padrão do card de categorias do CRM:
 * alternador Categorias | Marcas, categorias com seta vermelha que abre as
 * subcategorias num bloco cinza ("Ver tudo em <categoria>" + subcategorias),
 * prévia de poucas categorias e botão "Veja todas as categorias".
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
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [showAllBrands, setShowAllBrands] = useState(false);

  const toggleExpanded = (categoryId: string) => {
    setExpandedIds((previous) => {
      const next = new Set(previous);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      return next;
    });
  };

  const { roots, childrenByParent } = useMemo(() => {
    const children = new Map<string, StoreFacetOption[]>();
    for (const option of options) {
      if (!option.parentId) continue;
      children.set(option.parentId, [...(children.get(option.parentId) ?? []), option]);
    }
    const rootList = options
      .filter((option) => !option.parentId)
      .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
    for (const [parentId, list] of children) {
      children.set(
        parentId,
        [...list].sort((a, b) => a.label.localeCompare(b.label, "pt-BR")),
      );
    }
    return { roots: rootList, childrenByParent: children };
  }, [options]);

  const childLabel = (option: StoreFacetOption) => storeCategoryChildLabel(option.label);

  // Nome da categoria pai não seleciona quando há subcategorias: apenas abre/fecha.
  const handleRootClick = (root: StoreFacetOption, hasChildren: boolean) => {
    if (hasChildren) toggleExpanded(root.id);
    else onSelect(root.id);
  };

  const visibleRoots = showAllCategories ? roots : roots.slice(0, CATEGORY_PREVIEW_COUNT);

  const brandList = useMemo(
    () => [...options].sort((a, b) => a.label.localeCompare(b.label, "pt-BR")),
    [options],
  );
  const visibleBrands = showAllBrands ? brandList : brandList.slice(0, CATEGORY_PREVIEW_COUNT);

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

      {/* Filtro por categoria ou marca — padrão do card de categorias do CRM */}
      <div className={filterCardClass}>
        <div className="min-w-0 space-y-2">
          <div
            role="radiogroup"
            aria-label="Escolher entre categorias ou marcas"
            className="grid grid-cols-2 rounded-lg border border-black/[0.08] bg-white p-0.5"
          >
            {(["category", "brand"] as const).map((option) => {
              const active = mode === option;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onModeChange(option)}
                  className={cn(
                    "h-8 min-w-0 rounded-md px-3 text-[12px] font-semibold outline-none transition focus-visible:ring-2 focus-visible:ring-emerald-600/30",
                    active
                      ? "bg-emerald-700 text-white shadow-[0_2px_7px_rgba(4,120,87,0.20)]"
                      : "bg-white text-[#334155] hover:bg-[#F3F4F6]",
                  )}
                >
                  <span className="truncate">{option === "brand" ? "Marcas" : "Categorias"}</span>
                </button>
              );
            })}
          </div>

          <div className="overflow-hidden rounded-lg border border-black/[0.07] bg-white">
            <div className="max-h-[240px] min-h-0 overflow-y-auto overscroll-contain">
              {options.length === 0 ? (
                <p className="px-3 py-6 text-center text-[12px] text-[#64748B]">
                  {mode === "category" ? "Nenhuma categoria encontrada." : "Nenhuma marca encontrada."}
                </p>
              ) : mode === "category" ? (
                <div className="px-1 py-1.5">
                  <div className="space-y-0.5">
                    {visibleRoots.map((root) => {
                      const children = childrenByParent.get(root.id) ?? [];
                      const hasChildren = children.length > 0;
                      const expanded = expandedIds.has(root.id);
                      const rootSelected = selected === root.id;
                      return (
                        <div key={root.id}>
                          <div className="flex items-center">
                            <button
                              type="button"
                              onClick={() => handleRootClick(root, hasChildren)}
                              aria-expanded={hasChildren ? expanded : undefined}
                              aria-pressed={!hasChildren ? rootSelected : undefined}
                              className={cn(
                                "flex min-h-8 min-w-0 flex-1 items-center rounded-lg px-2.5 text-left text-[12px] font-normal outline-none transition hover:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-red-600/20",
                                rootSelected && !hasChildren ? "font-semibold text-[#C0221F]" : "text-[#3F3F46]",
                              )}
                            >
                              <span className="min-w-0 flex-1 truncate">{root.label}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleExpanded(root.id)}
                              aria-expanded={expanded}
                              aria-label={`${expanded ? "Recolher" : "Mostrar subcategorias de"} ${root.label}`}
                              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#C0221F] outline-none transition hover:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-red-600/20"
                            >
                              <ChevronRight
                                className={cn("h-4 w-4 transition-transform", expanded && "rotate-90")}
                                aria-hidden="true"
                              />
                            </button>
                          </div>

                          {expanded && (
                            <div className="my-0.5 rounded-md bg-[#F1F1F1] py-0.5">
                              <button
                                type="button"
                                onClick={() => onSelect(root.id)}
                                aria-pressed={rootSelected}
                                className={cn(
                                  "flex min-h-7 w-full items-center px-3 pl-6 text-left text-[12px] font-semibold outline-none transition hover:bg-[#E7E7E7] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-red-600/20",
                                  rootSelected ? "text-[#C0221F]" : "text-[#3F3F46]",
                                )}
                              >
                                <span className="min-w-0 flex-1 truncate">Ver tudo em {root.label}</span>
                              </button>
                              {children.map((child) => {
                                const childSelected = selected === child.id;
                                return (
                                  <button
                                    key={child.id}
                                    type="button"
                                    onClick={() => onSelect(child.id)}
                                    aria-pressed={childSelected}
                                    className={cn(
                                      "flex min-h-7 w-full items-center px-3 pl-6 text-left text-[12px] outline-none transition hover:bg-[#E7E7E7] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-red-600/20",
                                      childSelected ? "font-semibold text-[#C0221F]" : "font-normal text-[#3F3F46]",
                                    )}
                                  >
                                    <span className="min-w-0 flex-1 truncate">{childLabel(child)}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {roots.length > CATEGORY_PREVIEW_COUNT && (
                    <button
                      type="button"
                      onClick={() => setShowAllCategories((previous) => !previous)}
                      aria-expanded={showAllCategories}
                      className="mt-0.5 flex min-h-8 w-full items-center rounded-lg px-2.5 text-left text-[12px] font-bold text-[#3F3F46] outline-none transition hover:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-red-600/20"
                    >
                      {showAllCategories ? "Ver menos categorias" : "Veja todas as categorias"}
                    </button>
                  )}
                </div>
              ) : (
                <div className="px-1 py-1.5">
                  <div className="space-y-0.5">
                    {visibleBrands.map((brand) => {
                      const brandSelected = selected === brand.id;
                      return (
                        <div key={brand.id}>
                          <div className="flex items-center">
                            <button
                              type="button"
                              onClick={() => onSelect(brand.id)}
                              aria-pressed={brandSelected}
                              className={cn(
                                "flex min-h-8 min-w-0 flex-1 items-center rounded-lg px-2.5 text-left text-[12px] font-normal outline-none transition hover:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-red-600/20",
                                brandSelected ? "font-semibold text-[#C0221F]" : "text-[#3F3F46]",
                              )}
                            >
                              <span className="min-w-0 flex-1 truncate">{brand.label}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {brandList.length > CATEGORY_PREVIEW_COUNT && (
                    <button
                      type="button"
                      onClick={() => setShowAllBrands((previous) => !previous)}
                      aria-expanded={showAllBrands}
                      className="mt-0.5 flex min-h-8 w-full items-center rounded-lg px-2.5 text-left text-[12px] font-bold text-[#3F3F46] outline-none transition hover:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-red-600/20"
                    >
                      {showAllBrands ? "Ver menos marcas" : "Veja todas as marcas"}
                    </button>
                  )}
                </div>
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
                    className="inline-flex min-h-7 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B] outline-none transition hover:bg-[#F1F5F9] hover:text-[#1E293B] focus-visible:ring-2 focus-visible:ring-emerald-600/30"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    FECHAR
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
