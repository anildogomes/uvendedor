import { useId, useState, type ReactNode, type ComponentProps } from "react";
import { Loader2, Package, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { productSuggestions, type SuggestedProduct } from "@/lib/product-suggestions";

export interface DashboardProductSearchProps extends Omit<ComponentProps<"div">, "onChange" | "onSelect"> {
  query: string;
  products: SuggestedProduct[];
  loading: boolean;
  onChange: (query: string) => void;
  onClear: () => void;
  onSelect: (id: string) => void;
  tools?: ReactNode;
  filter?: ReactNode;
}

export function DashboardProductSearch({ query, products, loading, onChange, onClear, onSelect, tools, filter, className, ...props }: DashboardProductSearchProps) {
  const listId = useId();
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(-1);
  const suggestions = loading ? [] : productSuggestions(products, query);
  const open = focused && Boolean(query.trim());
  const activeIndex = active < suggestions.length ? active : -1;
  const select = (id: string) => { setFocused(false); setActive(-1); onSelect(id); };

  return (
    <div {...props} className={cn("relative min-w-0", className)} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) { setFocused(false); setActive(-1); }
    }}>
      <div className="flex min-w-0 items-center gap-1 rounded-full border border-border bg-background px-2 shadow-sm transition-shadow focus-within:border-primary/40 focus-within:shadow-md sm:px-4">
        {filter && <div className="min-w-0 shrink-0 border-r border-border pr-1 sm:pr-3">{filter}</div>}
        <Search className="ml-1 hidden h-5 w-5 shrink-0 text-muted-foreground sm:block" aria-hidden />
        <input id="product-search" type="search" role="combobox" aria-label="Buscar produtos" aria-autocomplete="list" aria-expanded={open}
          aria-controls={open ? listId : undefined} aria-activedescendant={open && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
          autoComplete="off" value={query} placeholder="Buscar produtos..." autoFocus
          className="h-14 min-w-0 flex-1 bg-transparent px-1 text-sm text-foreground outline-none placeholder:text-muted-foreground sm:px-2 sm:text-base [&::-webkit-search-cancel-button]:hidden"
          onFocus={() => setFocused(true)} onChange={(event) => { setFocused(true); setActive(-1); onChange(event.target.value); }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") { event.preventDefault(); setFocused(false); setActive(-1); }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault(); setFocused(true);
              if (suggestions.length) setActive(event.key === "ArrowDown" ? (activeIndex + 1) % suggestions.length : (activeIndex <= 0 ? suggestions.length : activeIndex) - 1);
            }
            if (event.key === "Enter") {
              event.preventDefault();
              if (open && activeIndex >= 0 && suggestions[activeIndex]) select(suggestions[activeIndex].id);
              else { setFocused(false); event.currentTarget.blur(); }
            }
          }} />
        {query && <Button type="button" variant="ghost" size="icon" className="shrink-0 rounded-full text-muted-foreground" aria-label="Limpar busca" title="Limpar busca" onClick={() => { setActive(-1); onClear(); }}><X /></Button>}
        {tools}
      </div>
      {open && <div className="absolute top-full z-40 mt-2 w-full overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg">
        {loading ? <div role="status" className="flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />Buscando produtos…</div>
          : suggestions.length ? <ul id={listId} role="listbox" aria-label="Sugestões de produtos" className="max-h-80 overflow-y-auto py-1">
            {suggestions.map((product, index) => <li key={product.id} role="option" id={`${listId}-${index}`} aria-selected={index === activeIndex}>
              <Button type="button" variant="ghost" className={cn("h-auto min-h-16 w-full justify-start gap-3 rounded-none px-4 py-2 text-left", index === activeIndex && "bg-accent text-accent-foreground")}
                tabIndex={-1} onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => select(product.id)}>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground">
                  {product.image_url ? <img src={product.image_url} alt="" className="h-full w-full object-contain" loading="lazy" /> : <Package className="h-5 w-5" />}
                </span>
                <span className="min-w-0 flex-1 whitespace-normal"><span className="block truncate text-sm font-medium">{product.name}</span><span className="block truncate text-xs font-normal text-muted-foreground">{[product.sku, product.brand].filter(Boolean).join(" · ")}</span></span>
                <Search className="shrink-0 text-muted-foreground" />
              </Button>
            </li>)}
          </ul> : <div role="status" className="px-4 py-4 text-sm text-muted-foreground">Nenhum produto encontrado.</div>}
      </div>}
    </div>
  );
}