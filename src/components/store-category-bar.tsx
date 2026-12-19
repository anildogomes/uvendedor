import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { StoreFacetMode, StoreFacetOption } from "@/components/store-filter-panel";

const barItemClass =
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium text-[#334155] outline-none transition hover:bg-[#F1F5F9] focus-visible:ring-2 focus-visible:ring-emerald-600/30";
const dividerClass = "mx-0.5 h-4 w-px shrink-0 bg-black/[0.08]";
/** Quantidade inicial de itens enquanto a barra ainda não foi medida. */
const DEFAULT_VISIBLE = 6;
/** Espaçamento horizontal entre os itens da barra (gap-x-0.5 = 2px). */
const BAR_GAP = 2;

export interface StoreCategoryBarProps {
  /** Modo atual do seletor: categorias (com subcategorias) ou marcas. */
  mode?: StoreFacetMode;
  onModeChange?: (mode: StoreFacetMode) => void;
  options: StoreFacetOption[];
  selected: string | null;
  onSelect: (optionId: string) => void;
}

/**
 * Caixa de ferramentas da loja virtual (pública e privada), exibida abaixo
 * da barra de busca com o mesmo padrão do card de categorias do CRM.
 * À esquerda fica o alternador CATEGORIAS | MARCAS (padrão do CRM: pílula
 * verde no modo ativo); à direita, a barra em UMA única linha com os itens
 * (categorias com seta que abre as subcategorias, ou marcas) que cabem na
 * largura disponível e o botão "Veja mais"/"Veja menos" para expandir as
 * opções restantes logo abaixo, no mesmo layout das primeiras.
 */
export function StoreCategoryBar({
  mode = "category",
  onModeChange,
  options,
  selected,
  onSelect,
}: StoreCategoryBarProps) {
  const [expanded, setExpanded] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [fitCount, setFitCount] = useState(DEFAULT_VISIBLE);

  const barRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const itemsCountRef = useRef(0);

  const isCategoryMode = mode === "category";
  const roots = isCategoryMode ? options.filter((option) => !option.parentId) : options;
  const childrenByParent = new Map<string, StoreFacetOption[]>();
  for (const option of options) {
    if (!option.parentId) continue;
    childrenByParent.set(option.parentId, [
      ...(childrenByParent.get(option.parentId) ?? []),
      option,
    ]);
  }

  itemsCountRef.current = roots.length;
  const signature = `${mode}|${roots.map((root) => `${root.id}:${root.label}`).join("|")}`;

  // Mede os itens reais (linha oculta espelho) e calcula quantos cabem em uma
  // única linha junto com o botão "Veja mais".
  useLayoutEffect(() => {
    const bar = barRef.current;
    const measure = measureRef.current;
    if (!bar || !measure) return;

    const compute = () => {
      const available = bar.clientWidth;
      const total = itemsCountRef.current;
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

  if (roots.length === 0 && !onModeChange) return null;

  const visibleRoots = roots.slice(0, Math.min(fitCount, roots.length));
  const hasMore = visibleRoots.length < roots.length;
  const shownRoots = expanded ? roots : visibleRoots;

  const childLabel = (option: StoreFacetOption) => option.label.replace(/^.*?\s*\/\s*/, "");

  return (
    <div className="flex w-full min-w-0 items-start gap-1.5">
      {onModeChange ? (
        <div
          role="radiogroup"
          aria-label="Escolher entre categorias ou marcas"
          className="grid shrink-0 grid-cols-2 rounded-lg border border-black/[0.08] bg-white p-0.5"
        >
          {(["category", "brand"] as const).map((option) => {
            const active = mode === option;
            return (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  if (active) return;
                  setExpanded(false);
                  setOpenId(null);
                  onModeChange(option);
                }}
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
      ) : null}

      <div className="relative min-w-0 flex-1">
        {/* Linha espelho invisível usada apenas para medir a largura real dos itens. */}
        <div
          ref={measureRef}
          aria-hidden="true"
          className="pointer-events-none invisible absolute left-0 top-0 flex items-center gap-x-0.5 whitespace-nowrap"
          style={{ width: "max-content" }}
        >
          {roots.map((item) => {
            const children = childrenByParent.get(item.id) ?? [];
            return (
              <Fragment key={item.id}>
                <span className={dividerClass} />
                <span className={barItemClass}>
                  <span className="max-w-[170px] truncate">{item.label}</span>
                  {isCategoryMode && children.length > 0 && (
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
          aria-label={isCategoryMode ? "Categorias" : "Marcas"}
          className={cn(
            "flex w-full min-w-0 items-center gap-x-0.5 gap-y-0.5 rounded-xl bg-white px-1.5 py-1",
            expanded ? "flex-wrap" : "flex-nowrap",
          )}
        >
          {shownRoots.map((item, index) => {
            const children = childrenByParent.get(item.id) ?? [];
            const showChildren = isCategoryMode && children.length > 0;
            const isSelected = selected === item.id;
            const isOpen = openId === item.id;
            return (
              <Fragment key={item.id}>
                {index > 0 && <span className={dividerClass} aria-hidden="true" />}
                <div className="relative shrink-0">
                  <button
                    type="button"
                    aria-expanded={showChildren ? isOpen : undefined}
                    onClick={() => {
                      if (!showChildren) {
                        onSelect(item.id);
                        return;
                      }
                      setOpenId(isOpen ? null : item.id);
                    }}
                    className={cn(barItemClass, isSelected && "bg-emerald-50 text-emerald-700")}
                  >
                    <span className="max-w-[170px] truncate">{item.label}</span>
                    {showChildren && (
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

                  {showChildren && isOpen && (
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
                            onSelect(item.id);
                            setOpenId(null);
                          }}
                          className={cn(
                            "flex w-full items-center rounded-lg px-2 py-1.5 text-left text-[12px] font-semibold outline-none transition hover:bg-[#F1F5F9] focus-visible:ring-2 focus-visible:ring-emerald-600/30",
                            isSelected ? "bg-emerald-50 text-emerald-700" : "text-[#334155]",
                          )}
                        >
                          <span className="truncate">Ver tudo em {item.label}</span>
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
            <Fragment>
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
            </Fragment>
          )}
        </div>
      </div>
    </div>
  );
}
