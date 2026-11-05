import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { type DashboardSearchFilter as SearchFilter } from "@/lib/dashboard-search-filter";

export interface DashboardSearchFilterProps {
  filter: SearchFilter;
  brands: string[];
  onChange: (filter: SearchFilter) => void;
}

export function DashboardSearchFilter({ filter, brands, onChange }: DashboardSearchFilterProps) {
  const brandOptions = Array.from(new Set([...brands, ...(filter.value ? [filter.value] : [])]));
  return (
    <div className="min-w-0 sm:w-56 sm:shrink-0">
      <Select value={filter.value ?? "__all"} onValueChange={(value) => onChange({ mode: "brands", value: value === "__all" ? null : value })}>
        <SelectTrigger aria-label="Escolher marca" className="h-10 min-w-0 border-0 bg-transparent text-foreground shadow-none [&>span]:truncate">
          <SelectValue placeholder="Todas as marcas" />
        </SelectTrigger>
        <SelectContent className="max-w-[calc(100vw-2rem)]">
          <SelectItem value="__all">Todas as marcas</SelectItem>
          {brandOptions.map((brand) => <SelectItem key={brand} value={brand}>{brand}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}