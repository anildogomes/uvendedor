import { useMemo, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DashboardSearchSelector } from "@/components/dashboard-search-selector";
import type { ProductCategory } from "@/lib/product-categories";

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
  onModeChange: (mode: SelectionMode) => void;
  onBrandsChange: (brands: string[]) => void;
  onCategoriesChange: (categoryIds: string[]) => void;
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
  onModeChange,
  onBrandsChange,
  onCategoriesChange,
}: DashboardSearchFilterProps) {
  const [open, setOpen] = useState(false);
  const [brandQuery, setBrandQuery] = useState("");

  const visibleBrands = useMemo(() => {
    const term = brandQuery.trim().toLocaleLowerCase();
    if (!term) return brands;
    return brands.filter((brand) => brand.toLocaleLowerCase().includes(term));
  }, [brandQuery, brands]);

  const activeCount = mode === "brands" ? selectedBrands.length : selectedCategoryIds.length;

  const selector = (
    <>
      {mode === "brands" && (
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <input
            type="search"
            value={brandQuery}
            onChange={(event) => setBrandQuery(event.target.value)}
            placeholder="Buscar marca..."
            aria-label="Buscar marca"
            className="h-10 w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] pl-9 pr-3 text-sm outline-none transition focus:border-[#0A84FF] focus:ring-1 focus:ring-[#0A84FF]"
          />
        </div>
      )}
      <DashboardSearchSelector
        categories={categories}
        assignments={assignments}
        brands={visibleBrands}
        mode={mode}
        selectedBrands={selectedBrands}
        selectedCategoryIds={selectedCategoryIds}
        loading={loading}
        onModeChange={onModeChange}
        onBrandsChange={onBrandsChange}
        onCategoriesChange={onCategoriesChange}
      />
    </>
  );

  if (expanded) {
    return <div className="w-full text-left">{selector}</div>;
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="h-10 w-full shrink-0 justify-start gap-2 rounded-lg px-3 text-sm font-semibold text-black hover:bg-transparent hover:bg-black/5"
          aria-label="Filtro de pesquisa por marcas ou categorias"
        >
          Filtro de pesquisa
          <ChevronDown className="h-4 w-4" />
          {activeCount > 0 && (
            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#0A84FF] px-1.5 text-[10px] font-bold text-white">
              {activeCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="bottom"
        className="w-[min(24rem,calc(100vw-1rem))] rounded-2xl border-[#E2E8F0] bg-white p-2 shadow-[0_24px_60px_rgba(15,23,42,0.16)]"
      >
        {selector}
      </PopoverContent>
    </Popover>
  );
}
