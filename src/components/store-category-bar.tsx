import { Fragment, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { StoreFacetOption } from "@/components/store-filter-panel";

const barItemClass =
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium text-[#334155] outline-none transition hover:bg-[#F1F5F9] focus-visible:ring-2 focus-visible:ring-emerald-600/30";
const dividerClass = "mx-0.5 h-4 w-px shrink-0 bg-black/[0.08]";
/** Quantidade máxima de categorias na barra antes do botão "Veja mais". */
const MAX_VISIBLE = 6;

export interface StoreCategoryBarProps {
  options: StoreFacetOption[];
  selected: string | null;
  onSelect: (optionId: string) => void;
}

/**
 * Caixa de ferramentas da loja virtual (pública e privada), exibida abaixo
 * da barra de busca com o mesmo padrão visual da barra do CRM dashboard.
 * Dedicada apenas a CATEGORIAS: cada categoria aparece com uma seta que abre,
 * ao lado, as subcategorias; quando há muitas categorias a barra mostra só as
 * primeiras e o botão "Veja mais" expande para baixo todas as categorias.
 */
export function StoreCategoryBar({ options, selected, onSelect }: StoreCategoryBarProps) {
  const [expanded, setExpanded] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const roots = options.filter((option) => !option.parentId);
  const childrenByParent = new Map<string, StoreFacetOption[]>();
  for (const option of options) {
    if (!option.parentId) continue;
    childrenByParent.set(option.parentId, [
      ...(childrenByParent.get(option.parentId) ?? []),
      option,
    ]);
  }

  if (roots.length === 0) return null;

  const visibleRoots = roots.slice(0, MAX_VISIBLE);
  const hasMore = roots.length > MAX_VISIBLE;

  const childLabel = (option: StoreFacetOption) => option.label.replace(/^.*?\s*\/\s*/, "");

  return (
    <div className="w-full">
      <div
        aria-label="Categorias"
        className="flex w-full min-w-0 items-center gap-0.5 overflow-x-auto rounded-xl border border-black/[0.06] bg-white px-1.5 py-1 shadow-[0_1px_2px_rgba(15,23,42,0.04)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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
