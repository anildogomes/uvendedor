import { useState } from "react";
import { DashboardFilterPanel } from "@/components/dashboard-filter-panel";
import { DashboardSearchFilter } from "@/components/dashboard-search-filter";
import type { ProductCategory } from "@/lib/product-categories";

/**
 * Coluna lateral de filtros da loja virtual, no mesmo padrão do CRM:
 * filtro de pesquisa (marcas/categorias) + Visualização, Estoque e Ordenar por.
 * O campo "Lista de preços" não existe na loja virtual.
 */
export interface StoreFilterPanelProps {
  brands: string[];
  selectedBrands: string[];
  onBrandsChange: (brands: string[]) => void;
  categories: ProductCategory[];
  assignments: Array<{ product_id: string; category_id: string }>;
  selectedCategoryIds: string[];
  onCategoriesChange: (categoryIds: string[]) => void;
  availability: "available" | "all";
  onAvailabilityChange: (value: "available" | "all") => void;
  sortBy: string;
  onSortByChange: (value: string) => void;
  viewMode: "grid" | "list";
  onViewModeChange: (value: "grid" | "list") => void;
  loading?: boolean;
  onClose?: () => void;
}

export function StoreFilterPanel({
  brands,
  selectedBrands,
  onBrandsChange,
  categories,
  assignments,
  selectedCategoryIds,
  onCategoriesChange,
  availability,
  onAvailabilityChange,
  sortBy,
  onSortByChange,
  viewMode,
  onViewModeChange,
  loading = false,
}: StoreFilterPanelProps) {
  const [mode, setMode] = useState<"brands" | "categories">("brands");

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
        onReset={() => {
          onAvailabilityChange("available");
          onSortByChange("sku_asc");
        }}
      />
      <div className="border-t border-[#E2E8F0] pt-4">
        <DashboardSearchFilter
          expanded
          mode={mode}
          categories={categories}
          assignments={assignments}
          brands={brands}
          selectedBrands={selectedBrands}
          selectedCategoryIds={selectedCategoryIds}
          loading={loading}
          onModeChange={(next) => {
            if (next !== mode) {
              onBrandsChange([]);
              onCategoriesChange([]);
            }
            setMode(next);
          }}
          onBrandsChange={onBrandsChange}
          onCategoriesChange={onCategoriesChange}
        />
      </div>
    </div>
  );
}
