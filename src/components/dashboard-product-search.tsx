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
      <div role="search" className="group flex h-[60px] min-w-0 flex-nowrap items-center gap-2 rounded-full border-[1.5px] border-black bg-white px-5 shadow-none transition-all focus-within:ring-1 focus-within:ring-black sm:gap-3">
        {filter && <div className="order-2 flex shrink-0 items-center">{filter}</div>}
        <div className="order-1 flex h-full min-w-0 flex-1 items-center gap-2">
          <input id="product-search" type="search" role="combobox" aria-label="Buscar produtos" aria-autocomplete="list" aria-expanded={open}
            aria-controls={open ? listId : undefined} aria-activedescendant={open && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
            autoComplete="off" style={{ border: 0, boxShadow: "none", outline: "none", background: "transparent", minHeight: 0, borderRadius: 0, fontFamily: "Quicksand, Nunito, ui-sans-serif, system-ui, sans-serif" }} value={query} placeholder="Busca..." autoFocus
            className="h-full min-w-0 flex-1 bg-transparent text-base font-normal text-black outline-none placeholder:text-black [&::-webkit-search-cancel-button]:hidden"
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
          {query && <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0 rounded-full text-black hover:opacity-70 [&_svg]:h-4 [&_svg]:w-4" aria-label="Limpar busca" title="Limpar busca" onClick={() => { setActive(-1); onClear(); }}><X /></Button>}
        </div>
        {tools && <div className="order-3 flex shrink-0 items-center gap-2 text-black sm:gap-3 [&_button]:h-9 [&_button]:w-9 [&_button]:rounded-full [&_button]:bg-transparent [&_button]:p-0 [&_button]:text-black [&_button]:transition-opacity [&_button:hover]:bg-transparent [&_button:hover]:opacity-70 [&_button:first-child]:border [&_button:first-child]:border-black [&_svg]:h-5 [&_svg]:w-5 [&_svg]:stroke-[1.5]">{tools}</div>}
      </div>
      {open && <div className="absolute top-full z-40 mt-3 w-full overflow-hidden rounded-3xl border border-neutral-200/80 bg-popover p-1.5 text-popover-foreground shadow-[0_20px_50px_rgba(0,0,0,0.12)]">
        {loading ? <div role="status" className="flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />Buscando produtos…</div>
          : suggestions.length ? <ul id={listId} role="listbox" aria-label="Sugestões de produtos" className="max-h-80 overflow-y-auto">
            {suggestions.map((suggestion, index) => <li key={suggestion} role="option" id={`${listId}-${index}`} aria-selected={index === activeIndex}>
              <Button type="button" variant="ghost" className={cn("h-auto min-h-11 w-full justify-start gap-3 rounded-2xl px-3 py-2 text-left", index === activeIndex && "bg-neutral-100 text-accent-foreground")}
                tabIndex={-1} onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => select(suggestion)}>
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-neutral-100"><Search className="h-4 w-4 text-neutral-500" aria-hidden /></span>
                <span className="min-w-0 flex-1 whitespace-normal break-words text-sm font-medium">{suggestion}</span>
              </Button>
            </li>)}
          </ul> : <div role="status" className="px-4 py-4 text-sm text-muted-foreground">Nenhum produto encontrado.</div>}
      </div>}
    </div>
  );
}
