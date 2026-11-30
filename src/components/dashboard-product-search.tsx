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
      <div className="group flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-3xl border border-neutral-200/80 bg-neutral-100/80 px-3 py-2 shadow-[0_1px_2px_rgba(0,0,0,0.04)] backdrop-blur transition-all duration-200 hover:bg-neutral-100 focus-within:border-primary/60 focus-within:bg-white focus-within:shadow-[0_8px_30px_rgba(0,0,0,0.08)] focus-within:ring-4 focus-within:ring-primary/15 sm:h-[60px] sm:flex-nowrap sm:gap-3 sm:rounded-full sm:py-0">
        {filter && <div className="order-1 flex min-w-0 flex-1 items-center sm:flex-none sm:shrink-0 sm:px-3">{filter}</div>}
        <div className="order-3 flex h-11 w-full min-w-0 items-center gap-2 rounded-full bg-white/70 px-3 sm:order-2 sm:h-full sm:w-auto sm:flex-1 sm:bg-transparent sm:px-0">
          <Search className="h-5 w-5 shrink-0 text-neutral-400 transition-colors group-focus-within:text-primary" aria-hidden />
          <input id="product-search" type="search" role="combobox" aria-label="Buscar produtos" aria-autocomplete="list" aria-expanded={open}
            aria-controls={open ? listId : undefined} aria-activedescendant={open && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
            autoComplete="off" style={{ border: 0, boxShadow: "none", outline: "none", background: "transparent", minHeight: 0, borderRadius: 0 }} value={query} placeholder="Busque por descrição, referência ou marca" autoFocus
            className="h-full min-w-0 flex-1 bg-transparent px-1 text-sm text-neutral-900 outline-none placeholder:text-neutral-500 sm:text-base [&::-webkit-search-cancel-button]:hidden"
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
          {query && <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0 rounded-full bg-neutral-200/70 text-neutral-700 transition-colors hover:bg-neutral-300 hover:text-black [&_svg]:h-4 [&_svg]:w-4" aria-label="Limpar busca" title="Limpar busca" onClick={() => { setActive(-1); onClear(); }}><X /></Button>}
        </div>
        {tools && <div className="order-2 shrink-0 text-neutral-800 sm:order-3 [&_button]:h-10 [&_button]:w-10 [&_button]:rounded-full [&_button]:text-neutral-800 [&_button]:transition-colors [&_button:hover]:bg-neutral-200/60 [&_svg]:h-6 [&_svg]:w-6 [&_svg]:stroke-[1.75]">{tools}</div>}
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
