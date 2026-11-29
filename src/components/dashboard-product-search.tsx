import { useId, useState, type ReactNode, type ComponentProps } from "react";
import { Loader2, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { productSearchSuggestions, type SuggestedProduct } from "@/lib/product-suggestions";

export interface DashboardProductSearchProps extends Omit<ComponentProps<"div">, "onChange" | "onSelect"> {
  query: string;
  products: SuggestedProduct[];
  loading: boolean;
  onChange: (query: string) => void;
  onClear: () => void;
  onSelect: (search: string) => void;
  tools?: ReactNode;
  filter?: ReactNode;
}

export function DashboardProductSearch({ query, products, loading, onChange, onClear, onSelect, tools, filter, className, ...props }: DashboardProductSearchProps) {
  const listId = useId();
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(-1);
  const suggestions = loading ? [] : productSearchSuggestions(products, query);
  const open = focused && Boolean(query.trim());
  const activeIndex = active < suggestions.length ? active : -1;
  const select = (search: string) => { setFocused(false); setActive(-1); onSelect(search); };

  return (
    <div {...props} className={cn("relative min-w-0", className)} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) { setFocused(false); setActive(-1); }
    }}>
      <div className="flex h-[52px] min-w-0 items-center gap-2 rounded-full border-2 border-black bg-white px-3 shadow-sm transition-all duration-200 hover:shadow-md focus-within:shadow-[0_0_0_4px_rgba(0,0,0,0.10)] sm:h-[62px] sm:gap-3 sm:px-6">
        {filter && <div className="flex min-w-0 shrink-0 items-center self-stretch my-3 border-r border-neutral-300 pr-2 sm:pr-4">{filter}</div>}
        <input id="product-search" type="search" role="combobox" aria-label="Buscar produtos" aria-autocomplete="list" aria-expanded={open}
          aria-controls={open ? listId : undefined} aria-activedescendant={open && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
          autoComplete="off" value={query} placeholder="Busque por descrição, referência ou marca" autoFocus
          className="h-full min-w-0 flex-1 bg-transparent px-1 text-sm text-black outline-none placeholder:text-neutral-700 sm:text-base [&::-webkit-search-cancel-button]:hidden"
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
              const suggestion = suggestions[activeIndex];
              if (open && activeIndex >= 0 && suggestion) select(suggestion);
              else { setFocused(false); event.currentTarget.blur(); }
            }
          }} />
        {query && <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 rounded-full text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-black" aria-label="Limpar busca" title="Limpar busca" onClick={() => { setActive(-1); onClear(); }}><X /></Button>}
        {tools && <div className="shrink-0 text-black [&_button]:h-11 [&_button]:w-11 [&_button]:rounded-full [&_button]:text-black [&_button]:transition-colors [&_button:hover]:bg-neutral-100 [&_svg]:h-[30px] [&_svg]:w-[30px] [&_svg]:stroke-[1.75]">{tools}</div>}
      </div>
      {open && <div className="absolute top-full z-40 mt-2 w-full overflow-hidden rounded-2xl border border-neutral-200 bg-popover text-popover-foreground shadow-xl">
        {loading ? <div role="status" className="flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />Buscando produtos…</div>
          : suggestions.length ? <ul id={listId} role="listbox" aria-label="Sugestões de produtos" className="max-h-80 overflow-y-auto py-1">
            {suggestions.map((suggestion, index) => <li key={suggestion} role="option" id={`${listId}-${index}`} aria-selected={index === activeIndex}>
              <Button type="button" variant="ghost" className={cn("h-auto min-h-11 w-full justify-start gap-3 rounded-none px-4 py-2 text-left", index === activeIndex && "bg-accent text-accent-foreground")}
                tabIndex={-1} onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => select(suggestion)}>
                <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 whitespace-normal break-words text-sm font-medium">{suggestion}</span>
              </Button>
            </li>)}
          </ul> : <div role="status" className="px-4 py-4 text-sm text-muted-foreground">Nenhum produto encontrado.</div>}
      </div>}
    </div>
  );
}
