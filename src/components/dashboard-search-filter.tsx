import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronsUpDown, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DashboardSearchSelector } from "@/components/dashboard-search-selector";
import type { ProductCategory } from "@/lib/product-categories";
import { cn } from "@/lib/utils";

type SelectionMode = "brands" | "categories";

export interface DashboardSearchFilterProps {
  mode: SelectionMode;
  categories: ProductCategory[];
  assignments: Array<{ product_id: string; category_id: string }>;
  brands: string[];
  selectedBrands: string[];
  selectedCategoryIds: string[];
  loading?: boolean;
  expanded?: boolean;
  compact?: boolean;
  /** Visual do gatilho compacto: pílula (padrão) ou item da barra de ferramentas. */
  triggerVariant?: "pill" | "toolbar";
  /** Ícone à esquerda do texto no gatilho compacto. */
  triggerIcon?: ReactNode;
  /** Oculta o alternador marcas/categorias dentro do seletor (gatilho dedicado). */
  hideModeToggle?: boolean;
  onModeChange: (mode: SelectionMode) => void;
  onBrandsChange: (brands: string[]) => void;
  onCategoriesChange: (categoryIds: string[]) => void;
  /** Fecha o container externo (ex.: o diálogo de filtros do mobile). */
  onClose?: () => void;
}

export function DashboardSearchFilter({
  mode,
  categories,
  assignments,
  brands,
  selectedBrands,
  selectedCategoryIds,
  loading = false,
  expanded = false,
  compact = false,
  triggerVariant = "pill",
  triggerIcon,
  hideModeToggle = false,
  onModeChange,
  onBrandsChange,
  onCategoriesChange,
  onClose,
}: DashboardSearchFilterProps) {
  const [open, setOpen] = useState(false);
  const activeCount = mode === "brands" ? selectedBrands.length : selectedCategoryIds.length;

  const selectedCategory = selectedCategoryIds.length > 0
    ? categories.find((category) => category.id === selectedCategoryIds[0])
    : undefined;

  const compactLabel = mode === "brands"
    ? selectedBrands[0] ?? "Marcas"
    : selectedCategory?.name ?? "Categorias";

  const clearCurrentSelection = () => {
    if (mode === "brands") onBrandsChange([]);
    else onCategoriesChange([]);
  };

  const closeSelector = () => {
    if (onClose) onClose();
    else setOpen(false);
  };

  const showCloseAction = expanded ? Boolean(onClose) : true;

  const selector = (
    <div className="min-w-0 space-y-2">
      {!hideModeToggle && (
      <div className="grid grid-cols-2 rounded-lg border border-black/[0.08] bg-white p-0.5" role="radiogroup" aria-label="Navegar por marcas ou categorias">
        {(["brands", "categories"] as const).map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={mode === option}
            onClick={() => {
              if (option !== mode) {
                onBrandsChange([]);
                onCategoriesChange([]);
              }
              onModeChange(option);
            }}
            className={cn(
              "h-8 min-w-0 rounded-md px-3 text-[12px] font-semibold outline-none transition focus-visible:ring-2 focus-visible:ring-emerald-600/30",
              mode === option
                ? "bg-emerald-700 text-white shadow-[0_2px_7px_rgba(4,120,87,0.20)]"
                : "bg-white text-[#334155] hover:bg-[#F3F4F6]",
            )}
          >
            {option === "brands" ? "Marcas" : "Categorias"}
          </button>
        ))}
      </div>
      )}

      <div className="overflow-hidden rounded-lg border border-black/[0.07] bg-white">
        <div className="max-h-[200px] min-h-0 overflow-y-auto overscroll-contain">
          {loading ? (
            <p className="px-3 py-6 text-center text-[12px] text-[#64748B]">Carregando categorias...</p>
          ) : mode === "brands" ? (
            brands.length === 0 ? (
              <p className="px-3 py-6 text-center text-[12px] text-[#64748B]">Nenhuma marca encontrada.</p>
            ) : brands.map((brand) => (
              <label
                key={brand}
                className={cn(
                  "flex min-h-9 cursor-pointer items-center gap-2.5 border-b border-black/[0.04] px-2.5 py-1.5 last:border-0 hover:bg-[#F8FAFC]",
                  selectedBrands.includes(brand) && "bg-emerald-50",
                )}
              >
                <Checkbox
                  checked={selectedBrands.includes(brand)}
                  onCheckedChange={(checked) => onBrandsChange(checked ? [brand] : [])}
                  aria-label={`Selecionar marca ${brand}`}
                />
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate text-[12px] font-medium",
                    selectedBrands.includes(brand) ? "text-emerald-700" : "text-[#334155]",
                  )}
                >
                  {brand}
                </span>
              </label>
            ))
          ) : (
            <DashboardSearchSelector
              categories={categories}
              assignments={assignments}
              brands={brands}
              mode={mode}
              selectedBrands={selectedBrands}
              selectedCategoryIds={selectedCategoryIds}
              loading={loading}
              onModeChange={onModeChange}
              onBrandsChange={onBrandsChange}
              onCategoriesChange={onCategoriesChange}
            />
          )}
        </div>

        <footer className="flex min-h-9 items-center justify-between gap-2 border-t border-black/[0.06] bg-[#FAFAFA] px-2.5 py-1.5">
          <span className="text-[11px] font-semibold text-emerald-700">
            {activeCount} {activeCount === 1 ? "selecionada" : "selecionadas"}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={clearCurrentSelection}
              disabled={activeCount === 0}
              className="inline-flex min-h-7 items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold text-emerald-700 outline-none transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-emerald-600/30"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Limpar seleção
            </button>
            {showCloseAction && (
              <button
                type="button"
                onClick={closeSelector}
                className="inline-flex min-h-7 items-center rounded-lg px-2 py-1 text-[11px] font-semibold text-[#64748B] outline-none transition hover:bg-[#F1F5F9] hover:text-[#1E293B] focus-visible:ring-2 focus-visible:ring-emerald-600/30"
                aria-label="Fechar seletor de filtros"
              >
                FECHAR
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );

  if (compact) {
    const toolbarTrigger = triggerVariant === "toolbar";
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <div className="flex min-w-0 shrink-0 items-center gap-1">
          <PopoverTrigger asChild>
            <button
              type="button"
              className={cn(
                "flex shrink-0 items-center gap-1.5 outline-none transition focus-visible:ring-2 focus-visible:ring-emerald-600/30",
                toolbarTrigger
                  ? "h-8 rounded-lg px-2 text-[12px] font-medium text-[#334155] hover:bg-[#F1F5F9]"
                  : "h-8 min-w-0 max-w-[9.5rem] justify-center rounded-full border border-black/10 bg-[#F3F4F6] px-2.5 text-[10px] font-semibold text-[#334155] hover:bg-[#E5E7EB]",
              )}
              aria-label={`Selecionar ${compactLabel}`}
            >
              {toolbarTrigger && triggerIcon && (
                <span className="shrink-0 text-[#64748B]" aria-hidden="true">{triggerIcon}</span>
              )}
              <span className="truncate">{compactLabel}</span>
              {toolbarTrigger ? (
                <ChevronDown className="h-3 w-3 shrink-0 text-[#94A3B8]" aria-hidden="true" />
              ) : (
                <ChevronsUpDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              {!toolbarTrigger && activeCount > 0 && (
                <span className="grid h-4 min-w-4 place-items-center rounded-full bg-emerald-700 px-1 text-[9px] font-bold text-white">
                  {activeCount}
                </span>
              )}
            </button>
          </PopoverTrigger>
        </div>
        <PopoverContent align="start" side="bottom" className="w-[min(24rem,calc(100vw-1rem))] rounded-2xl border-[#E2E8F0] bg-white p-3 shadow-[0_24px_60px_rgba(15,23,42,0.16)]">
          {selector}
        </PopoverContent>
      </Popover>
    );
  }

  if (expanded) return selector;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" className="h-10 w-full shrink-0 justify-start gap-2 rounded-xl px-3 text-sm font-semibold text-black hover:bg-black/5" aria-label="Filtro de pesquisa por marcas ou categorias">
          Filtro de pesquisa
          <ChevronsUpDown className="h-4 w-4" />
          {activeCount > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-emerald-700 px-1.5 text-[10px] font-bold text-white">{activeCount}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="bottom" className="w-[min(24rem,calc(100vw-1rem))] rounded-2xl border-[#E2E8F0] bg-white p-3 shadow-[0_24px_60px_rgba(15,23,42,0.16)]">
        {selector}
      </PopoverContent>
    </Popover>
  );
}
