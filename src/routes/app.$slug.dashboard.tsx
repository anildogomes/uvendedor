import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Search, Eye, Loader2, X, ChevronRight, MessageCircle, Upload, Store, UserPlus, Sparkles, FileDown, LayoutGrid, List, EyeOff, CheckSquare, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { generateCatalogPdf, type CatalogFormat } from "@/lib/catalog-pdf";
import { Switch } from "@/components/ui/switch";

import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { ProductCard } from "@/components/product-card";
import { ProductDetailDialog } from "@/components/product-detail-dialog";
import { AddToQuoteDialog } from "@/components/add-to-quote-dialog";
import type { CartLine } from "@/lib/cart-storage";
import { useProductsRealtime } from "@/hooks/use-products-realtime";
import { usePermission, PERMISSIONS } from "@/hooks/use-permission";

const FILTERS_STORAGE_KEY = "uv:dashboard:filters";

export const Route = createFileRoute("/app/$slug/dashboard")({
  head: () => ({ meta: [{ title: "Painel — Uvendedor" }] }),
  component: SearchPage,
});

type Product = {
  id: string;
  name: string;
  sku: string;
  brand: string | null;
  category: string | null;
  price: number;
  stock: number | null;
  image_url: string | null;
};

function applySortToList(list: Product[], sortBy: string): Product[] {
  const sorted = [...list];
  switch (sortBy) {
    case "sku_asc": return sorted.sort((a, b) => (a.sku || "").localeCompare(b.sku || ""));
    case "sku_desc": return sorted.sort((a, b) => (b.sku || "").localeCompare(a.sku || ""));
    case "name_asc": return sorted.sort((a, b) => a.name.localeCompare(b.name));
    case "name_desc": return sorted.sort((a, b) => b.name.localeCompare(a.name));
    case "brand_asc": return sorted.sort((a, b) => (a.brand || "").localeCompare(b.brand || ""));
    case "brand_desc": return sorted.sort((a, b) => (b.brand || "").localeCompare(a.brand || ""));
    case "price_asc": return sorted.sort((a, b) => Number(a.price) - Number(b.price));
    case "price_desc": return sorted.sort((a, b) => Number(b.price) - Number(a.price));
    default: return sorted;
  }
}

function SearchPage() {
  const { slug } = useParams({ from: "/app/$slug/dashboard" });
  
  const { currentCompanyId, profile, isOwner } = useAuth();
  const { allowed: canHideProducts } = usePermission(PERMISSIONS.HIDE_PRODUCTS);

  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [results, setResults] = useState<Product[] | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [pendingLine, setPendingLine] = useState<CartLine | null>(null);
  const [loading, setLoading] = useState(false);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [brand, setBrand] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [priceList, setPriceList] = useState<string | null>(null);
  const [hidePrice, setHidePrice] = useState(false);
  const [availability, setAvailability] = useState<"available" | "all">("available");
  const [sortBy, setSortBy] = useState<string>("sku_asc");
  const SORT_OPTIONS = [
    { value: "sku_asc", label: "Referência: menor para maior" },
    { value: "sku_desc", label: "Referência: maior para menor" },
    { value: "name_asc", label: "Descrição A-Z" },
    { value: "name_desc", label: "Descrição Z-A" },
    { value: "brand_asc", label: "Marca A-Z" },
    { value: "brand_desc", label: "Marca Z-A" },
    { value: "price_asc", label: "Preço: menor para maior" },
    { value: "price_desc", label: "Preço: maior para menor" },
  ];
  const [brandOptions, setBrandOptions] = useState<string[]>([]);

  const [categoryOptions, setCategoryOptions] = useState<string[]>([]);
  const [priceListOptions, setPriceListOptions] = useState<{ id: string; name: string; adjustment_type: string; adjustment_percent: number }[]>([]);
  const [customers, setCustomers] = useState<{ id: string; name: string; phone: string | null }[]>([]);
  const filterWrapRef = useRef<HTMLDivElement>(null);
  const filterPopoverRef = useRef<HTMLDivElement>(null);
  const [viewMode, setViewMode] = useState<"grid" | "list">(() => {
    if (typeof window === "undefined") return "grid";
    return (localStorage.getItem("uv:dashboard:viewMode") as "grid" | "list") || "grid";
  });
  useEffect(() => {
    try { localStorage.setItem("uv:dashboard:viewMode", viewMode); } catch {}
  }, [viewMode]);

  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hidingBulk, setHidingBulk] = useState(false);
  const toggleSel = (id: string) =>
    setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const clearSel = () => { setSelected(new Set()); setSelectMode(false); };

  const hideSelected = async () => {
    if (!currentCompanyId || selected.size === 0) return;
    const ids = Array.from(selected);
    const rows = (results ?? []).filter((p) => selected.has(p.id));
    setHidingBulk(true);
    const { error } = await supabase
      .from("products")
      .update({ hidden: true } as any)
      .in("id", ids)
      .eq("company_id", currentCompanyId);
    if (error) { setHidingBulk(false); return toast.error(error.message); }
    const skuRows = rows.filter((r) => r.sku).map((r) => ({ company_id: currentCompanyId, sku: r.sku }));
    if (skuRows.length) {
      await (supabase.from("hidden_skus" as any) as any)
        .upsert(skuRows, { onConflict: "company_id,sku" });
    }
    setResults((prev) => (prev ?? []).filter((p) => !selected.has(p.id)));
    toast.success(`${ids.length} produto(s) ocultado(s) das buscas.`);
    setHidingBulk(false);
    clearSel();
  };

  const patchLoadedProduct = (row: Partial<Product> & { id: string }) => {
    setResults((prev) => {
      if (!prev?.some((p) => p.id === row.id)) return prev;
      return prev.map((p) => (p.id === row.id ? { ...p, ...row } : p));
    });
  };

  useProductsRealtime(currentCompanyId, (payload) => {
    if (payload.eventType === "DELETE") return;
    patchLoadedProduct(payload.new as Partial<Product> & { id: string });
  });

  // hydrate filters from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(FILTERS_STORAGE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (p.brand) setBrand(p.brand);
        if (p.category) setCategory(p.category);
        if (p.priceList) setPriceList(p.priceList);
      }
    } catch {}
  }, []);

  // persist filters
  useEffect(() => {
    try {
      localStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify({ brand, category, priceList }));
    } catch {}
  }, [brand, category, priceList]);

  // close on click outside / ESC
  useEffect(() => {
    if (!isFilterOpen) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest("[data-radix-popper-content-wrapper]")) return;
      if (filterWrapRef.current && !filterWrapRef.current.contains(target)) {
        setIsFilterOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setIsFilterOpen(false); };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [isFilterOpen]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  // load price list options
  useEffect(() => {
    if (!currentCompanyId) return;
    let cancelled = false;
    supabase
      .from("price_lists")
      .select("id, name, is_default, adjustment_type, adjustment_percent")
      .eq("company_id", currentCompanyId)
      .order("is_default", { ascending: false })
      .order("name")
      .then(({ data }) => {
        if (cancelled || !data) return;
        setPriceListOptions(data.map((d) => ({ id: d.id, name: d.name, adjustment_type: d.adjustment_type, adjustment_percent: Number(d.adjustment_percent) })));
      });
    return () => { cancelled = true; };
  }, [currentCompanyId]);

  // load customers
  useEffect(() => {
    if (!currentCompanyId) return;
    let cancelled = false;
    supabase
      .from("customers")
      .select("id, name, phone")
      .eq("company_id", currentCompanyId)
      .order("name")
      .limit(1000)
      .then(({ data }) => {
        if (cancelled || !data) return;
        setCustomers(data.map((d) => ({ id: d.id, name: d.name, phone: d.phone })));
      });
    return () => { cancelled = true; };
  }, [currentCompanyId]);


  // Fallback: se a lista selecionada não existir mais, volta para Padrão
  useEffect(() => {
    if (priceList && priceListOptions.length > 0 && !priceListOptions.find((pl) => pl.id === priceList)) {
      setPriceList(null);
    }
  }, [priceList, priceListOptions]);


  // Busca server-side ilimitada
  useEffect(() => {
    if (!currentCompanyId) return;
    if (debounced.length === 0 && !brand && !category) {
      setResults(null);
      setBrandOptions([]);
      setCategoryOptions([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    (async () => {
      let req = supabase
        .from("products")
        .select("id, name, sku, brand, category, price, stock, image_url")
        .eq("company_id", currentCompanyId)
        .eq("hidden" as any, false);
      if (debounced.length > 0) {
        const tokens = debounced.split(/\s+/).filter(Boolean);
        for (const t of tokens) {
          const safe = t.replace(/[,()]/g, " ");
          req = req.or(`name.ilike.%${safe}%,sku.ilike.%${safe}%,brand.ilike.%${safe}%,category.ilike.%${safe}%,description.ilike.%${safe}%`);
        }
      }
      if (category) req = req.eq("category", category);
      if (brand) req = req.eq("brand", brand);
      if (availability === "available") req = req.gt("stock", 0);
      const { data, error } = await req.order("name").limit(200);
      if (cancelled) return;
      if (error || !data) { setResults([]); setLoading(false); return; }
      const rows = data as Product[];
      setResults(rows);
      setBrandOptions(Array.from(new Set(rows.map((p) => p.brand).filter((v): v is string => !!v))).sort());
      setCategoryOptions(Array.from(new Set(rows.map((p) => p.category).filter((v): v is string => !!v))).sort());
      setLoading(false);
    })();
    return () => { cancelled = true; };

  }, [debounced, brand, category, availability, currentCompanyId]);

  // Calcula produtos ordenados (derivado de results + sortBy + priceList)
  const sortedProducts = (() => {
    if (!results || results.length === 0) return null;
    const selectedList = priceList ? priceListOptions.find((pl) => pl.id === priceList) : null;
    const multiplier = selectedList
      ? selectedList.adjustment_type === "DECREASE"
        ? 1 - selectedList.adjustment_percent / 100
        : 1 + selectedList.adjustment_percent / 100
      : 1;
    const adjusted = multiplier === 1 ? results : results.map((p) => ({ ...p, price: Number(p.price) * multiplier }));
    return applySortToList(adjusted, sortBy);
  })();

  return (
    <div className="mx-auto w-full max-w-5xl px-2 pt-16 pb-16 sm:px-6">
      <div className="flex flex-col items-center">
        <div className="w-full text-center">
          <h1 className="text-3xl font-semibold tracking-tight text-[#0F172A] sm:text-4xl">
            O que você procura?
          </h1>
          <p className="mt-3 text-base text-[#64748B]">
            Busque por código, descrição, marca ou referência
          </p>
        </div>

      <div ref={filterWrapRef} className="mt-8 w-full max-w-2xl">
        <label htmlFor="product-search" className="sr-only">Buscar produtos</label>
        <div className="group relative flex items-center gap-2">
          <div className="relative flex flex-1 items-center rounded-full border border-[#E5E7EB] bg-background shadow-sm transition focus-within:border-primary focus-within:shadow-md">
            <Select value={brand ?? "__all"} onValueChange={(v) => setBrand(v === "__all" ? null : v)} disabled={brandOptions.length === 0}>
              <SelectTrigger className="w-auto min-w-[160px] rounded-full border-0 bg-transparent shadow-none hover:bg-accent">
                <SelectValue placeholder="Todas as marcas" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">Todas as marcas</SelectItem>
                {brandOptions.map((b) => (
                  <SelectItem key={b} value={b}>{b}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Search className="ml-2 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
            <input
              id="product-search"
              autoFocus
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar produtos..."
              aria-label="Buscar produtos"
              className="h-14 w-full bg-transparent px-3 text-base outline-none placeholder:text-muted-foreground"
            />
            <Popover open={isFilterOpen} onOpenChange={setIsFilterOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label="Filtros"
                  className={cn(
                    "relative mr-2 flex h-10 w-10 items-center justify-center rounded-full transition ease-in-out hover:bg-accent",
                    (isFilterOpen || category || priceList || hidePrice) ? "text-primary" : "text-muted-foreground",
                  )}
                >
                  <SlidersHorizontal className="h-[18px] w-[18px]" />
                  {(category || priceList || hidePrice) && (
                    <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary" />
                  )}
                </button>
              </PopoverTrigger>
              <PopoverContent ref={filterPopoverRef} className="w-80 p-0" align="end" sideOffset={8}>
                <div className="flex flex-col">
                  <div className="border-b border-border px-4 py-3">
                    <p className="text-sm font-semibold text-foreground">Filtros de Visualização</p>
                    <p className="text-xs text-muted-foreground">Configure como deseja visualizar os produtos</p>
                  </div>
                  <div className="p-4 space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className={cn("flex h-8 w-8 items-center justify-center rounded-lg", hidePrice ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>
                          <EyeOff className="h-4 w-4" />
                        </div>
                        <div>
                          <Label htmlFor="hide-price-toggle" className="cursor-pointer text-sm font-medium">
                            Ocultar preço
                          </Label>
                          <p className="text-xs text-muted-foreground">Esconde valores na listagem</p>
                        </div>
                      </div>
                      <Switch
                        id="hide-price-toggle"
                        checked={hidePrice}
                        onCheckedChange={setHidePrice}
                      />
                    </div>
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <div className={cn("flex h-8 w-8 items-center justify-center rounded-lg", priceList ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>
                          <FileDown className="h-4 w-4" />
                        </div>
                        <Label className="text-sm font-medium">Lista de Preço</Label>
                      </div>
                      <Select value={priceList ?? "__default"} onValueChange={(v) => setPriceList(v === "__default" ? null : v)}>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Selecione a lista" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__default">Padrão</SelectItem>
                          {priceListOptions
                            .filter((pl) => pl.name.toLowerCase() !== "padrão")
                            .map((pl) => (
                              <SelectItem key={pl.id} value={pl.id}>{pl.name}</SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </div>

        {debounced.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Exibir:</span>
            <div className="inline-flex rounded-full border border-[#E5E7EB] bg-background">
              <button
                type="button"
                onClick={() => setAvailability("available")}
                className={cn(
                  "rounded-l-full px-3 py-1 text-xs font-medium transition",
                  availability === "available"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-accent",
                )}
              >
                Disponíveis
              </button>
              <button
                type="button"
                onClick={() => setAvailability("all")}
                className={cn(
                  "rounded-r-full px-3 py-1 text-xs font-medium transition",
                  availability === "all"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-accent",
                )}
              >
                Todos
              </button>
            </div>
            <div className="flex items-center gap-2">
              <Select value={sortBy} onValueChange={setSortBy}>
                <SelectTrigger className="h-8 rounded-full border-[#E5E7EB] bg-background text-xs">
                  <SelectValue placeholder="Ordenar por" />
                </SelectTrigger>
                <SelectContent>
                  {SORT_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        )}

        

        {category && (
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              onClick={() => setCategory(null)}
              className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-xs text-primary transition hover:bg-primary/15"
            >
              {category}
              <X className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      <div className="mt-10 w-full max-w-4xl">
        {debounced.length === 0 && !brand && !category ? (
          null
        ) : loading ? (
          <ResultsSkeleton />
        ) : sortedProducts && sortedProducts.length > 0 ? (
          <>
          {/* Barra de resultados futurista */}
          <div className="relative mb-6 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-r from-slate-900/95 via-slate-800/95 to-slate-900/95 p-4 backdrop-blur-xl shadow-2xl shadow-black/20">
            {/* Linhas decorativas */}
            <div className="absolute inset-0 bg-gradient-to-r from-primary/5 via-transparent to-primary/5" />
            <div className="absolute left-0 top-0 h-full w-1 bg-gradient-to-b from-primary via-primary/50 to-transparent" />
            
            <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              {/* Info esquerda */}
              <div className="flex items-center gap-4">
                {/* Contador futurista */}
                <div className="flex items-center gap-3">
                  <div className="relative">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-primary/20 to-primary/5 border border-primary/20">
                      <span className="text-xl font-bold text-primary">{sortedProducts.length}</span>
                    </div>
                    <div className="absolute -right-1 -top-1 h-3 w-3 rounded-full bg-primary/60 animate-pulse" />
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-widest text-white/40">Encontrados</p>
                    <p className="text-sm font-semibold text-white">{sortedProducts.length === 1 ? "produto" : "produtos"}</p>
                  </div>
                </div>
                
                {/* Tag de ordenação */}
                <div className="hidden sm:block h-8 w-px bg-white/10" />
                
                {/* Ordenação atual */}
                <div className="hidden md:flex items-center gap-2">
                  <div className="flex h-7 items-center gap-1.5 rounded-full bg-white/5 px-3 border border-white/10">
                    <div className="h-1.5 w-1.5 rounded-full bg-primary" />
                    <span className="text-xs text-white/70">{SORT_OPTIONS.find((o) => o.value === sortBy)?.label ?? "Ordenar por"}</span>
                  </div>
                </div>
              </div>
              
              {/* Controles direita */}
              <div className="flex flex-wrap items-center gap-2">
                {canHideProducts && (
                  <button
                    type="button"
                    onClick={() => { if (selectMode) clearSel(); else setSelectMode(true); }}
                    className={cn(
                      "inline-flex h-9 items-center gap-2 rounded-xl border px-3 text-xs font-medium transition-all",
                      selectMode 
                        ? "border-primary/50 bg-primary/15 text-primary shadow-lg shadow-primary/10" 
                        : "border-white/10 bg-white/5 text-white/70 hover:bg-white/10 hover:text-white",
                    )}
                  >
                    <CheckSquare className="h-4 w-4" />
                    <span className="hidden sm:inline">{selectMode ? "Cancelar" : "Selecionar"}</span>
                  </button>
                )}
                
                {/* View mode */}
                <div className="flex items-center rounded-xl border border-white/10 bg-white/5 p-1">
                  <button
                    type="button"
                    aria-label="Visualizar em grade"
                    onClick={() => setViewMode("grid")}
                    className={cn(
                      "grid h-8 w-8 place-items-center rounded-lg transition-all",
                      viewMode === "grid" 
                        ? "bg-primary text-primary-foreground shadow-lg shadow-primary/20" 
                        : "text-white/50 hover:text-white",
                    )}
                  >
                    <LayoutGrid className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Visualizar em lista"
                    onClick={() => setViewMode("list")}
                    className={cn(
                      "grid h-8 w-8 place-items-center rounded-lg transition-all",
                      viewMode === "list" 
                        ? "bg-primary text-primary-foreground shadow-lg shadow-primary/20" 
                        : "text-white/50 hover:text-white",
                    )}
                  >
                    <List className="h-4 w-4" />
                  </button>
                </div>
                
                <CatalogExportButton products={sortedProducts} companyId={currentCompanyId} />
              </div>
            </div>
          </div>
          
          {/* Grid de produtos */}
          <div className={cn(
            viewMode === "list"
              ? "flex flex-col gap-3"
              : "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4",
          )}>
            {sortedProducts.map((p) => (
              <div key={p.id} className="relative group">
                {/* Glow effect on hover */}
                <div className="absolute -inset-0.5 rounded-2xl bg-gradient-to-r from-primary/0 via-primary/20 to-primary/0 opacity-0 group-hover:opacity-100 blur-sm transition duration-500" />
                
                {selectMode && (
                  <button
                    type="button"
                    onClick={() => toggleSel(p.id)}
                    aria-label={selected.has(p.id) ? "Desmarcar" : "Selecionar"}
                    className={cn(
                      "absolute left-2 top-2 z-20 grid h-7 w-7 place-items-center rounded-xl border-2 bg-background/95 backdrop-blur transition-all",
                      selected.has(p.id) 
                        ? "border-primary bg-primary text-primary-foreground shadow-lg shadow-primary/30" 
                        : "border-white/20 hover:border-primary/50",
                    )}
                  >
                    {selected.has(p.id) && <CheckSquare className="h-4 w-4" />}
                  </button>
                )}
                <div
                  className={cn(
                    "relative rounded-2xl border border-white/5 bg-gradient-to-b from-white/[0.07] to-white/[0.02] p-3 backdrop-blur-sm transition-all duration-300",
                    selectMode ? "cursor-pointer hover:border-primary/30" : "hover:border-white/10 hover:shadow-xl hover:shadow-black/10",
                  )}
                  onClickCapture={(e) => {
                    if (!selectMode) return;
                    e.preventDefault();
                    e.stopPropagation();
                    toggleSel(p.id);
                  }}
                >
                  <ProductCard
                    product={p}
                    mode="quote"
                    layout={viewMode}
                    showPrice={!hidePrice}
                    canEdit
                    customers={customers}
                    notifyCompanyId={currentCompanyId ?? undefined}
                    onEdit={() => setDetailId(p.id)}
                    onAdd={(qty) => {
                      if (!currentCompanyId) return;
                      setPendingLine({
                        product_id: p.id, name: p.name, sku: p.sku, price: Number(p.price), image_url: p.image_url, qty,
                      });
                    }}
                onNotify={async (qty, contact) => {
                  if (!currentCompanyId) return;
                  if (!contact?.customer_id) {
                    toast.error("Selecione o cliente interessado.");
                    return;
                  }
                  const { error } = await supabase.from("product_demands").insert({
                    company_id: currentCompanyId,
                    product_id: p.id,
                    product_name: p.name,
                    requested_qty: qty,
                    source: "crm",
                    requester_name: contact.name,
                    requester_whatsapp: contact.whatsapp || null,
                    requester_contact: contact.customer_id,
                  });
                  if (error) toast.error(error.message);
                  else toast.success(`Demanda registrada para ${contact.name}.`);
                }}
              />
                </div>
              </div>
            ))}
          </div>
          </>
        ) : (
          <div className="rounded-2xl border border-dashed border-white/10 bg-gradient-to-b from-white/[0.03] to-transparent p-12 text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-white/5">
              <Search className="h-8 w-8 text-white/20" />
            </div>
            <p className="text-sm text-white/50">
              Nenhum produto encontrado{debounced ? <>( para "<span className="text-white/80">{debounced}</span>")</> : null}.
            </p>
            <p className="mt-2 text-xs text-white/30">Tente buscar por outro termo ou remova os filtros</p>
          </div>
        )}
      </div>

      {isOwner && debounced.length === 0 && (
        <div className="mt-12">
          <ActivationChecklist slug={slug} companyId={currentCompanyId} />
        </div>
      )}
      </div>
      <ProductDetailDialog
        productId={detailId}
        open={detailId !== null}
        onOpenChange={(o) => { if (!o) setDetailId(null); }}
        onChanged={(changed) => {
          if (changed?.id) patchLoadedProduct(changed as Partial<Product> & { id: string });
        }}
      />
      <AddToQuoteDialog
        open={pendingLine !== null}
        onOpenChange={(o) => { if (!o) setPendingLine(null); }}
        companyId={currentCompanyId}
        slug={slug}
        line={pendingLine}
      />
      {selectMode && selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-40 mx-auto flex w-fit items-center gap-3 rounded-full border border-border bg-background px-4 py-2 shadow-lg">
          <span className="text-sm font-medium">{selected.size} selecionado(s)</span>
          <button
            type="button"
            onClick={hideSelected}
            disabled={hidingBulk}
            className="inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60"
          >
            <EyeOff className="h-3.5 w-3.5" />
            {hidingBulk ? "Ocultando…" : "Ocultar das buscas"}
          </button>
          <button
            type="button"
            onClick={clearSel}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            Cancelar
          </button>
        </div>
      )}
    </div>
  );
}

function ActivationChecklist({ slug, companyId }: { slug: string; companyId: string | null }) {
  const [data, setData] = useState<{ whatsapp: boolean; products: boolean; logo: boolean; team: boolean } | null>(null);
  const [dismissed, setDismissed] = useState(false);
  

  useEffect(() => {
    if (!companyId) return;
    let cancelled = false;
    (async () => {
      const [{ data: c }, { count: pCount }, { count: mCount }, { count: iCount }] = await Promise.all([
        supabase.from("companies").select("whatsapp_number, logo_url").eq("id", companyId).maybeSingle(),
        supabase.from("products").select("id", { count: "exact", head: true }).eq("company_id", companyId),
        supabase.from("memberships").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "ACTIVE"),
        supabase.from("invites").select("id", { count: "exact", head: true }).eq("company_id", companyId),
      ]);
      if (cancelled) return;
      setData({
        whatsapp: !!c?.whatsapp_number,
        products: (pCount ?? 0) > 0,
        logo: !!c?.logo_url,
        team: (mCount ?? 0) > 1 || (iCount ?? 0) > 0,
      });
    })();
    return () => { cancelled = true; };
  }, [companyId]);

  if (!data || dismissed) return null;
  const items = [
    { key: "whatsapp", label: "Adicionar WhatsApp", icon: MessageCircle, done: data.whatsapp, to: "/app/$slug/settings" as const },
    { key: "products", label: "Cadastrar Produtos", icon: Upload, done: data.products, to: "/app/$slug/produtos" as const },
    { key: "logo", label: "Configurar loja pública", icon: Store, done: data.logo, to: "/app/$slug/settings" as const },
    { key: "team", label: "Convidar vendedor", icon: UserPlus, done: data.team, to: "/app/$slug/team" as const },
  ];
  const done = items.filter((i) => i.done).length;
  if (done === items.length) return null;
  const current = items.find((i) => !i.done)!;
  const stepNumber = done + 1;
  const Icon = current.icon;

  return (
    <section
      aria-label="Configuração inicial"
      className="mx-auto w-full max-w-md"
    >
      <Link
        to={current.to}
        params={{ slug }}
        className="group flex items-center gap-3 rounded-xl border border-border/70 bg-background/60 px-4 py-3 transition hover:border-primary/40 hover:bg-muted/40"
      >
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Sparkles className="h-3 w-3 text-muted-foreground" />
            <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Turbine sua loja · {stepNumber}/{items.length}</span>
          </div>
          <p className="mt-0.5 truncate text-sm font-medium text-foreground">{current.label}</p>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition group-hover:text-primary" />
      </Link>
      <div className="mt-2 flex justify-end">
        <button onClick={() => setDismissed(true)} className="text-[11px] text-muted-foreground hover:text-foreground">
          Não mostrar
        </button>
      </div>
    </section>
  );
}


function EmptyHint() {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-background/60 px-6 py-8 text-center">
      <p className="text-sm text-muted-foreground">
        Comece digitando para buscar no catálogo da sua empresa.
      </p>
    </div>
  );
}

function ResultsSkeleton() {
  return (
    <div className="space-y-2">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 rounded-xl border border-border bg-background px-5 py-4">
          <Skeleton className="h-10 w-10 rounded-lg" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
      <p className="flex items-center justify-center gap-2 pt-2 text-xs text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" /> Buscando...
      </p>
    </div>
  );
}

function CatalogExportButton({ products, companyId }: { products: Product[]; companyId: string | null }) {
  const [busy, setBusy] = useState(false);
  const handle = async (format: CatalogFormat) => {
    setBusy(true);
    try {
      let company: { name?: string | null; logoUrl?: string | null } | undefined;
      if (companyId) {
        const { data } = await supabase
          .from("companies")
          .select("name, logo_url")
          .eq("id", companyId)
          .maybeSingle();
        if (data) company = { name: data.name, logoUrl: data.logo_url };
      }
      await generateCatalogPdf(products, format, { company });
    } catch (e) {
      toast.error("Falha ao gerar catálogo");
    } finally {
      setBusy(false);
    }
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" disabled={busy}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}
          Catálogo PDF
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => handle("list")}>Formato Lista</DropdownMenuItem>
        <DropdownMenuItem onClick={() => handle("grid")}>Grid com preços</DropdownMenuItem>
        <DropdownMenuItem onClick={() => handle("grid-no-price")}>Grid sem preços</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
