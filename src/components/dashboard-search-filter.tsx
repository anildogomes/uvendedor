import { Tag } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { categoryPath, type ProductCategory } from "@/lib/product-categories";
import { changeDashboardSearchMode, type DashboardSearchFilter as SearchFilter } from "@/lib/dashboard-search-filter";

export interface DashboardSearchFilterProps {
  filter: SearchFilter;
  brands: string[];
  categories: ProductCategory[];
  loadingCategories: boolean;
  onChange: (filter: SearchFilter) => void;
}

export function DashboardSearchFilter({ filter, brands, categories, loadingCategories, onChange }: DashboardSearchFilterProps) {
  const isBrands = filter.mode === "brands";
  const brandOptions = Array.from(new Set([...brands, ...(isBrands && filter.value ? [filter.value] : [])]));
  return (
    <div className="grid min-w-0 grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-2 sm:w-80 sm:shrink-0">
      <Select value={filter.mode} onValueChange={(value) => {
        if (value === "brands" || value === "categories") onChange(changeDashboardSearchMode(filter, value));
      }}>
        <SelectTrigger aria-label="Buscar por marcas ou categorias" className="h-10 border-0 bg-muted text-foreground shadow-none">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="brands">Marcas</SelectItem>
          <SelectItem value="categories">Categorias</SelectItem>
        </SelectContent>
      </Select>
      <Select value={filter.value ?? "__all"} onValueChange={(value) => onChange({ ...filter, value: value === "__all" ? null : value })} disabled={!isBrands && loadingCategories}>
        <SelectTrigger aria-label={isBrands ? "Escolher marca" : "Escolher categoria"} className="h-10 min-w-0 border-0 bg-transparent text-foreground shadow-none [&>span]:truncate">
          <SelectValue placeholder={isBrands ? "Todas as marcas" : "Todas as categorias"} />
        </SelectTrigger>
        <SelectContent className="max-w-[calc(100vw-2rem)]">
          <SelectItem value="__all">{isBrands ? "Todas as marcas" : "Todas as categorias"}</SelectItem>
          {isBrands ? brandOptions.map((brand) => <SelectItem key={brand} value={brand}>{brand}</SelectItem>)
            : categories.map((category) => <SelectItem key={category.id} value={category.id}><Tag className="mr-2 inline h-3 w-3" />{categoryPath(category, categories)}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}