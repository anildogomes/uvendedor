import { useMemo } from "react";
import { ChevronRight, Folder, Layers3, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ProductCategory } from "@/lib/product-categories";

interface ProductCategoryFilterProps {
  categories: ProductCategory[];
  loading?: boolean;
  value: string | null;
  onChange: (categoryId: string | null) => void;
}

export function ProductCategoryFilter({ categories, loading = false, value, onChange }: ProductCategoryFilterProps) {
  const { lines, childrenByParent } = useMemo(() => {
    const active = categories.filter((category) => category.is_active);
    const map = new Map<string, ProductCategory[]>();
    for (const category of active.filter((entry) => entry.parent_id !== null)) {
      const parentId = category.parent_id!;
      map.set(parentId, [...(map.get(parentId) ?? []), category]);
    }
    return {
      lines: active.filter((entry) => entry.parent_id === null).sort((a, b) => a.name.localeCompare(b.name)),
      childrenByParent: map,
    };
  }, [categories]);

  const selected = categories.find((category) => category.id === value) ?? null;
  const selectedParent = selected?.parent_id
    ? categories.find((category) => category.id === selected.parent_id)
    : null;
  const label = selected
    ? selectedParent
      ? `${selectedParent.name} / ${selected.name}`
      : selected.name
    : "Linhas e categorias";

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          role="combobox"
          aria-label="Filtrar por linha ou categoria"
          className="h-10 max-w-[13rem] justify-start gap-1.5 rounded-full border-0 bg-transparent px-2 text-sm font-normal text-black shadow-none hover:bg-transparent hover:opacity-70 sm:text-base"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers3 className="h-4 w-4 shrink-0" />}
          <span className="truncate">{label}</span>
          <ChevronRight className="h-3.5 w-3.5 shrink-0 rotate-90 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 max-w-[calc(100vw-2rem)] p-2">
        <div className="mb-2 flex items-center justify-between gap-2 px-2 py-1">
          <p className="text-sm font-semibold">Linhas e categorias</p>
          {value && <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>Limpar</Button>}
        </div>
        <div className="max-h-80 overflow-y-auto">
          {lines.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">Nenhuma linha cadastrada.</p>
          ) : lines.map((line) => {
            const children = childrenByParent.get(line.id) ?? [];
            return (
              <div key={line.id} className="mb-1">
                <button
                  type="button"
                  onClick={() => onChange(line.id)}
                  className={value === line.id ? "flex w-full items-center gap-2 rounded-lg bg-primary/10 px-3 py-2 text-left text-sm font-medium text-primary" : "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted"}
                >
                  <Layers3 className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{line.name}</span>
                </button>
                {children.length > 0 && (
                  <div className="ml-4 border-l pl-2">
                    {children.map((category) => (
                      <button
                        key={category.id}
                        type="button"
                        onClick={() => onChange(category.id)}
                        className={value === category.id ? "flex w-full items-center gap-2 rounded-lg bg-primary/10 px-3 py-2 text-left text-sm font-medium text-primary" : "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted"}
                      >
                        <Folder className="h-3.5 w-3.5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">{category.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
