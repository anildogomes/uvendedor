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
    <div className="w-auto min-w-0 max-w-[8rem] sm:max-w-[12rem]">
      <Select value={filter.value ?? "__all"} onValueChange={(value) => onChange({ mode: "brands", value: value === "__all" ? null : value })}>
        <SelectTrigger aria-label="Escolher marca" style={{ border: 0, outline: "none", boxShadow: "none" }} className="h-10 min-w-0 gap-1 border-0 bg-transparent px-1 text-sm font-normal text-black shadow-none outline-none ring-0 focus:ring-0 focus:ring-offset-0 focus-visible:outline-none focus-visible:ring-0 sm:px-2 sm:text-base [&>span]:truncate [&>svg]:h-4 [&>svg]:w-4 [&>svg]:text-black [&>svg]:opacity-100">
          <SelectValue placeholder="Marcas" />
        </SelectTrigger>
        <SelectContent className="max-w-[calc(100vw-2rem)]">
          <SelectItem value="__all">Marcas</SelectItem>
          {brandOptions.map((brand) => <SelectItem key={brand} value={brand}>{brand}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}
