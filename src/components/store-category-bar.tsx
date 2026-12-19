import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import type { StoreFacetOption } from "@/components/store-filter-panel";

const barItemClass =
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium text-[#334155] outline-none transition hover:bg-[#F1F5F9] focus-visible:ring-2 focus-visible:ring-emerald-600/30";
const dividerClass = "mx-0.5 h-4 w-px shrink-0 bg-black/[0.08]";
/** Quantidade inicial de categorias enquanto a barra ainda não foi medida. */
const DEFAULT_VISIBLE = 6;
/** Espaçamento horizontal entre os itens da barra (gap-x-0.5 = 2px). */
const BAR_GAP = 2;

export interface StoreCategoryBarProps {
  options: StoreFacetOption[];
  selected: string | null;
  onSelect: (optionId: string) => void;
}

/**
 * Caixa de ferramentas da loja virtual (pública e privada), exibida abaixo
 * da barra de busca com o mesmo padrão visual da barra do CRM dashboard.
 * Dedicada apenas a CATEGORIAS: cada categoria aparece com uma seta que abre,
 * ao lado, as subcategorias. A barra ocupa sempre UMA única linha: mostra
 * apenas a quantidade de categorias que cabe na largura disponível ao lado do
 * botão "Veja mais", que abre a mesma caixa de categorias do CRM dashboard
 * (lista com seta para expandir as subcategorias, "Ver tudo em <categoria>" e
 * rodapé com a contagem de selecionadas, "Limpar seleção" e "FECHAR").
 */
export function StoreCategoryBar({ options, selected, onSelect }: StoreCategoryBarProps) {
  const [expanded, setExpanded] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [fitCount, setFitCount] = useState(DEFAULT_VISIBLE);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const barRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const rootsCountRef = useRef(0);

  const roots = options.filter((option) => !option.parentId);
  const childrenByParent = new Map<string, StoreFacetOption[]>();
  for (const option of options) {
    if (!option.parentId) continue;
    childrenByParent.set(option.parentId, [
      ...(childrenByParent.get(option.parentId) ?? []),
      option,
    ]);
  }

  rootsCountRef.current = roots.length;
  const signature = roots.map((root) => `${root.id}:${root.label}`).join("|");

  // Fecha a caixa expandida com a tecla Escape.
  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [expanded]);

  // Mede os itens reais (linha oculta espelho) e calcula quantas categorias
  // cabem em uma única linha junto com o botão "Veja mais".
  useLayoutEffect(() => {
    const bar = barRef.current;
    const measure = measureRef.current;
    if (!bar || !measure) return;

    const compute = () => {
      const available = bar.clientWidth;
      const total = rootsCountRef.current;
      const nodes = Array.from(measure.children) as HTMLElement[];
      if (total === 0 || nodes.length === 0) {
        setFitCount(0);
        return;
      }

      const widths: number[] = [];
      for (let i = 0; i < total; i++) {
        const node = nodes[i * 2 + 1];
        widths.push(node ? node.getBoundingClientRect().width : 0);
      }
      const dividerNode = nodes[0];
      const dividerSlot =
        (dividerNode ? dividerNode.getBoundingClientRect().width : 0) + BAR_GAP;
      const moreNode = nodes[nodes.length - 1];
      const moreWidth = moreNode ? moreNode.getBoundingClientRect().width : 0;

      const all = widths.reduce((sum, width) => sum + width, 0) + dividerSlot * Math.max(0, total - 1);
      if (all <= available + 0.5) {
        setFitCount(total);
        return;
      }

      let accumulated = 0;
      let count = 0;
      for (let i = 0; i < total; i++) {
        const cost = widths[i] + (i === 0 ? 0 : dividerSlot);
        // Reserva espaço para a divisória + o botão "Veja mais" no fim da linha.
        if (accumulated + cost + dividerSlot + moreWidth > available) break;
        accumulated += cost;
        count = i + 1;
      }
      setFitCount(Math.max(1, count));
    };

    compute();
    const observer = new ResizeObserver(compute);
    observer.observe(bar);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  if (roots.length === 0) return null;

  const visibleRoots = roots.slice(0, Math.min(fitCount, roots.length));
  const hasMore = visibleRoots.length < roots.length;

  const childLabel = (option: StoreFacetOption) => option.label.replace(/^.*?\s*\/\s*/, "");

  const toggleExpandedId = (categoryId: string) => {
    setExpandedIds((previous) => {
      const next = new Set(previous);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      return next;
    });
  };

  const activeCount = selected ? 1 : 0;

  return (
    <div className="relative w-full">
      {/* Linha espelho invisível usada apenas para medir a largura real dos itens. */}
      <div
        ref={measureRef}
        aria-hidden="true"
        className="pointer-events-none invisible absolute left-0 top-0 flex items-center gap-x-0.5 whitespace-nowrap"
        style={{ width: "max-content" }}
      >
        {roots.map((category) => {
          const children = childrenByParent.get(category.id) ?? [];
          return (
            <Fragment key={category.id}>
              <span className={dividerClass} />
              <span className={barItemClass}>
                <span className="max-w-[170px] truncate">{category.label}</span>
                {children.length > 0 && (
                  <ChevronDown className="h-3 w-3 shrink-0" strokeWidth={2} />
                )}
              </span>
            </Fragment>
          );
        })}
        <span className={dividerClass} />
        <span className={cn(barItemClass, "font-semibold")}>
          Veja mais
          <ChevronDown className="h-3 w-3 shrink-0" strokeWidth={2} />
        </span>
      </div>

      <div
        ref={barRef}
        aria-label="Categorias"
        className="flex w-full min-w-0 flex-nowrap items-center gap-x-0.5 rounded-xl bg-white px-1.5 py-1"
      >
        {visibleRoots.map((category, index) => {
          const children = childrenByParent.get(category.id) ?? [];
          const isSelected = selected === category.id;
          const isOpen = openId === category.id;
          return (
            <Fragment key={category.id}>
              {index > 0 && <span className={dividerClass} aria-hidden="true" />}
              <div className="relative shrink-0">
                <button
                  type="button"
                  aria-expanded={children.length > 0 ? isOpen : undefined}
                  onClick={() => {
                    if (children.length === 0) {
                      onSelect(category.id);
                      return;
                    }
                    setOpenId(isOpen ? null : category.id);
                  }}
                  className={cn(barItemClass, isSelected && "bg-emerald-50 text-emerald-700")}
                >
                  <span className="max-w-[170px] truncate">{category.label}</span>
                  {children.length > 0 && (
                    <ChevronDown
                      className={cn(
                        "h-3 w-3 shrink-0 text-[#94A3B8] transition",
                        isOpen && "rotate-180",
                      )}
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  )}
                </button>

                {isOpen && children.length > 0 && (
                  <>
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-hidden="true"
                      onClick={() => setOpenId(null)}
                      className="fixed inset-0 z-20 cursor-default"
                    />
                    <div className="absolute left-0 top-full z-30 mt-1 max-h-[280px] min-w-[220px] max-w-[300px] overflow-y-auto overscroll-contain rounded-xl border border-black/[0.08] bg-white p-1.5 shadow-[0_8px_24px_rgba(15,23,42,0.12)]">
                      <button
                        type="button"
                        onClick={() => {
                          onSelect(category.id);
                          setOpenId(null);
                        }}
                        className={cn(
                          "flex w-full items-center rounded-lg px-2 py-1.5 text-left text-[12px] font-semibold outline-none transition hover:bg-[#F1F5F9] focus-visible:ring-2 focus-visible:ring-emerald-600/30",
                          isSelected ? "bg-emerald-50 text-emerald-700" : "text-[#334155]",
                        )}
                      >
                        <span className="truncate">Todas em {category.label}</span>
                      </button>
                      <div className="my-1 h-px bg-black/[0.06]" aria-hidden="true" />
                      {children.map((child) => {
                        const childSelected = selected === child.id;
                        return (
                          <button
                            key={child.id}
                            type="button"
                            onClick={() => {
                              onSelect(child.id);
                              setOpenId(null);
                            }}
                            className={cn(
                              "flex w-full items-center rounded-lg px-2 py-1.5 text-left text-[12px] font-medium outline-none transition hover:bg-[#F1F5F9] focus-visible:ring-2 focus-visible:ring-emerald-600/30",
                              childSelected ? "bg-emerald-50 text-emerald-700" : "text-[#334155]",
                            )}
                          >
                            <span className="truncate">{childLabel(child)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </Fragment>
          );
        })}

        {hasMore && (
          <>
            <span className={dividerClass} aria-hidden="true" />
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => {
                setExpanded((value) => !value);
                setOpenId(null);
              }}
              className={cn(barItemClass, "font-semibold text-emerald-700 hover:bg-emerald-50")}
            >
              {expanded ? "Veja menos" : "Veja mais"}
              <ChevronDown
                className={cn("h-3 w-3 shrink-0 transition", expanded && "rotate-180")}
                strokeWidth={2}
                aria-hidden="true"
              />
            </button>
          </>
        )}
      </div>

      {expanded && (
        <>
          {/* Camada que fecha a caixa ao clicar fora, como no popover do CRM. */}
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => setExpanded(false)}
            className="fixed inset-0 z-20 cursor-default"
          />
          <div
            role="dialog"
            aria-label="Categorias"
            className="absolute left-0 top-full z-30 mt-1 w-[min(24rem,calc(100vw-1rem))] rounded-2xl border border-[#E2E8F0] bg-white p-3 text-left shadow-[0_24px_60px_rgba(15,23,42,0.16)]"
          >
            <div className="min-w-0 space-y-2">
              <div className="overflow-hidden rounded-lg border border-black/[0.07] bg-white">
                <div className="max-h-[240px] min-h-0 overflow-y-auto overscroll-contain">
                  <div className="mt-1 pr-1">
                    <div className="space-y-0.5">
                      {roots.map((root) => {
                        const children = childrenByParent.get(root.id) ?? [];
                        const isSelected = selected === root.id;
                        const isExpanded = expandedIds.has(root.id);
                        return (
                          <div key={root.id}>
                            <div className="flex items-center">
                              <button
                                type="button"
                                onClick={() => {
                                  if (children.length > 0) toggleExpandedId(root.id);
                                  else onSelect(root.id);
                                }}
                                aria-expanded={children.length > 0 ? isExpanded : undefined}
                                className={cn(
                                  "flex min-h-8 min-w-0 flex-1 items-center rounded-lg px-2.5 text-left text-[12px] font-normal outline-none transition hover:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-red-600/20",
                                  isSelected ? "font-semibold text-[#C0221F]" : "text-[#3F3F46]",
                                )}
                              >
                                <span className="min-w-0 flex-1 truncate">{root.label}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleExpandedId(root.id)}
                                aria-expanded={isExpanded}
                                aria-label={`${isExpanded ? "Recolher" : "Mostrar subcategorias de"} ${root.label}`}
                                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#C0221F] outline-none transition hover:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-red-600/20"
                              >
                                <ChevronRight
                                  className={cn("h-4 w-4 transition-transform", isExpanded && "rotate-90")}
                                  aria-hidden="true"
                                />
                              </button>
                            </div>

                            {isExpanded && children.length > 0 && (
                              <div className="my-0.5 rounded-md bg-[#F1F1F1] py-0.5">
                                <button
                                  type="button"
                                  onClick={() => onSelect(root.id)}
                                  aria-pressed={isSelected}
                                  className={cn(
                                    "flex min-h-7 w-full items-center px-3 pl-6 text-left text-[12px] font-semibold outline-none transition hover:bg-[#E7E7E7] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-red-600/20",
                                    isSelected ? "text-[#C0221F]" : "text-[#3F3F46]",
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
                                        childSelected
                                          ? "font-semibold text-[#C0221F]"
                                          : "font-normal text-[#3F3F46]",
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
                  </div>
                </div>

                <footer className="flex min-h-9 items-center justify-between gap-2 border-t border-black/[0.06] bg-[#FAFAFA] px-2.5 py-1.5">
                  <span className="text-[11px] font-semibold text-emerald-700">
                    {activeCount} {activeCount === 1 ? "selecionada" : "selecionadas"}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        if (selected) onSelect(selected);
                      }}
                      disabled={activeCount === 0}
                      className="inline-flex min-h-7 items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold text-emerald-700 outline-none transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-emerald-600/30"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Limpar seleção
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpanded(false)}
                      className="inline-flex min-h-7 items-center rounded-lg px-2 py-1 text-[11px] font-semibold text-[#64748B] outline-none transition hover:bg-[#F1F5F9] hover:text-[#1E293B] focus-visible:ring-2 focus-visible:ring-emerald-600/30"
                      aria-label="Fechar seletor de categorias"
                    >
                      FECHAR
                    </button>
                  </div>
                </footer>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
