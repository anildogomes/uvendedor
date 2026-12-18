import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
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
 * botão "Veja mais", que expande para baixo todas as categorias.
 */
export function StoreCategoryBar({ options, selected, onSelect }: StoreCategoryBarProps) {
  const [expanded, setExpanded] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [fitCount, setFitCount] = useState(DEFAULT_VISIBLE);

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
        className="flex w-full min-w-0 flex-nowrap items-center gap-x-0.5 rounded-xl border border-black/[0.06] bg-white px-1.5 py-1 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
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
        <div className="mt-2 rounded-xl border border-black/[0.06] bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {roots.map((category) => {
              const children = childrenByParent.get(category.id) ?? [];
              const isSelected = selected === category.id;
              return (
                <div key={category.id} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onSelect(category.id)}
                    className={cn(
                      "block max-w-full truncate rounded-md px-1.5 py-0.5 text-left text-[12px] font-semibold outline-none transition hover:bg-[#F1F5F9] focus-visible:ring-2 focus-visible:ring-emerald-600/30",
                      isSelected ? "bg-emerald-50 text-emerald-700" : "text-[#334155]",
                    )}
                  >
                    {category.label}
                  </button>
                  {children.length > 0 && (
                    <ul className="mt-0.5 space-y-0.5 border-l border-black/[0.08] pl-2.5">
                      {children.map((child) => {
                        const childSelected = selected === child.id;
                        return (
                          <li key={child.id}>
                            <button
                              type="button"
                              onClick={() => onSelect(child.id)}
                              className={cn(
                                "block max-w-full truncate rounded-md px-1.5 py-0.5 text-left text-[12px] font-medium outline-none transition hover:bg-[#F1F5F9] focus-visible:ring-2 focus-visible:ring-emerald-600/30",
                                childSelected
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "text-[#64748B]",
                              )}
                            >
                              {childLabel(child)}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
