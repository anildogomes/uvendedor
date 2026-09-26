import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Search, Loader2, X, ChevronRight, MessageCircle, Upload, Store, UserPlus, Sparkles, FileDown, LayoutGrid, List, ArrowUp, ArrowDown, LayoutGridIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { generateCatalogPdf, type CatalogFormat } from "@/lib/catalog-pdf";

import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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

type OrderBy = "name" | "sku" | "brand";
type OrderDir = "asc" | "desc";

function SearchPage() {
  const { slug } = useParams({ from: "/app/$slug/dashboard" });

  const { currentCompanyId, profile, isOwner } = useAuth();

  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [searchTrigger, setSearchTrigger] = useState(0);
  const [results, setResults] = useState<Product[] | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [pendingLine, setPendingLine] = useState<CartLine | null>(null);
  const [loading, setLoading] = useState(false);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [brand, setBrand] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [priceList, setPriceList] = useState<string | null>(null);
  const [availability, setAvailability] = useState<"available" | "all">("available");
  const [brandOptions, setBrandOptions] = useState<string[]>([]);
  const [brandOptionsFiltered, setBrandOptionsFiltered] = useState<string[]>(() => []);
  const [categoryOptions, setCategoryOptions] = useState<string[]>([]);

  const [orderBy, setOrderBy] = useState<OrderBy>("name");
  const [orderDir, setOrderDir] = useState<OrderDir>("asc");
  const [priceListOptions, setPriceListOptions] = useState<{ id: string; name: string; adjustment_type: string; adjustment_percent: number }[]>([]);
  const [customers, setCustomers] = useState<{ id: string; name: string; phone: string | null }[]>([]);
  const filterWrapRef = useRef<HTMLDivElement>(null);
  const [viewMode, setViewMode] = useState<"grid" | "list">(() => {
    if (typeof window === "undefined") return "grid";
    return (localStorage.getItem("uv:dashboard:viewMode") as "grid" | "list") || "grid";
  });
  useEffect(() => {
    try { localStorage.setItem("uv:dashboard:viewMode", viewMode); } catch {}
  }, [viewMode]);

  const patchLoadedProduct = (row: Partial<Product> & { id: string }) => {
    setResults((prev) => {
      if (!prev?.some((p) => p.id === row.id)) return prev;
      return prev.map((p) => (p.id === row.id ? { ...p, ...row } : p));
    });
  };

  useProductsRealtime(currentCompanyId, (payload) => {
    if (payload.eventType === "DELETE") return;
    const newProd = payload.new as Partial<Product> & { id: string };
    if (results?.some((p) => p.id === newProd.id)) return;
    patchLoadedProduct(newProd);
  });

  // hydrate filters from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(FILTERS_STORAGE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (p.brand) setBrand(p.brand);
        if (p.priceList) setPriceList(p.priceList);
        if (p.orderBy) setOrderBy(p.orderBy as OrderBy);
        if (p.orderDir) setOrderDir(p.orderDir as OrderDir);
      }
    } catch {}
  }, []);

  // persist filters
  useEffect(() => {
    try {
      localStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify({ brand, priceList, orderBy, orderDir }));
    } catch {}
  }, [brand, priceList, orderBy, orderDir]);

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
    const t = setTimeout(() => setDebounced(query.trim()), 400);
    return () => clearTimeout(t);
  }, [query, searchTrigger]);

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

  // load customers (for "Avise-me" -> selecionar cliente interessado)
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

  // Carrega TODAS as marcas distintas na inicialização (sem filtro de busca)
  useEffect(() => {
    if (!currentCompanyId) return;
    let cancelled = false;
    supabase
      .from("products")
      .select("brand")
      .eq("company_id", currentCompanyId)
      .eq("hidden", false)
      .not("brand", "is", null)
      .then(({ data }) => {
        if (cancelled || !data) return;
        const brands = Array.from(new Set(data.map((p) => p.brand).filter(Boolean) as string[])).sort();
        setBrandOptions(brands);
      });
    return () => { cancelled = true; };
  }, [currentCompanyId]);

  // Mantém dropdown de marcas em sync com busca e seleção
  useEffect(() => {
    if (debounced.trim()) {
      // marcas filtradas pelo resultado da busca — calculado pelo effect de busca abaixo
    } else if (!brand) {
      // busca vazia E sem seleção: volta a mostrar todas
      setBrandOptionsFiltered(brandOptions);
    }
    // quando brand está selecionada, deixa o effect de busca atualizar
    // brandOptionsFiltered após os resultados chegarem (evita sobrescrever com outdated brandOptions)
  }, [debounced, brandOptions]);

  // Busca server-side com ordenação (limit 200 = todos carregados de uma vez)
  useEffect(() => {
    if (!currentCompanyId) return;
    if (debounced.length === 0 && !brand && !category) {
      setResults(null);
      setCategoryOptions([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    (async () => {
      let req = supabase
        .from("products")
        .select("id, name, sku, brand, category, description, price, stock, image_url")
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
      if (availability === "available") req = req.gt("stock", 0).or("stock.gte.0,stock.is.null");
      req = req.order(orderBy, { ascending: orderDir === "asc" }).limit(200);
      const { data, error } = await req;
      if (cancelled) return;
      if (error || !data) { setResults([]); setLoading(false); return; }
      const rows = data as Product[];
      setResults(rows);
      setCategoryOptions(Array.from(new Set(rows.map((p) => p.category).filter((v): v is string => !!v))).sort());
      // Atualiza dropdown de marcas: só do resultado quando há busca ou seleção; todas quando vazio
      const filteredBrands = Array.from(new Set(rows.map((p) => p.brand).filter((v): v is string => !!v))).sort();
      if (debounced.trim() || brand) {
        setBrandOptionsFiltered(filteredBrands);
      } else {
        setBrandOptionsFiltered(brandOptions);
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [debounced, brand, category, availability, currentCompanyId, orderBy, orderDir, searchTrigger, brandOptions]);

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return "Bom dia";
    if (h < 18) return "Boa tarde";
    return "Boa noite";
  }, []);

  const ORDER_LABELS: Record<OrderBy, string> = { name: "Descrição", sku: "SKU", brand: "Marca" };

  return (
    <div className="mx-auto w-full max-w-5xl px-2 pt-16 pb-16 sm:px-6">
      <div className="flex flex-col items-center">
        <div className="w-full text-center">
          <p className="text-sm text-muted-foreground">
            {greeting}, <span className="font-medium text-foreground">{profile?.name?.split(" ")[0] ?? "vendedor"}</span>
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-[#0F172A] sm:text-4xl">
            O que você procura?
          </h1>
          <p className="mt-3 text-base text-[#64748B]">
            Busque por código, descrição, marca ou referência
          </p>
        </div>

        <div ref={filterWrapRef} className="mt-8 w-full max-w-2xl">
          <label htmlFor="product-search" className="sr-only">Buscar produtos</label>
          <div className="group relative flex items-center gap-1 rounded-2xl border border-[#E5E7EB]/80 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.06),0_4px_12px_rgba(0,0,0,0.04)] backdrop-blur-sm transition-all duration-200 hover:shadow-[0_2px_8px_rgba(0,0,0,0.08),0_8px_24px_rgba(0,0,0,0.06)] focus-within:shadow-[0_0_0_2px_hsl(var(--primary)/0.15),0_2px_8px_rgba(0,0,0,0.08),0_8px_24px_rgba(0,0,0,0.06)] focus-within:border-primary/30 sm:gap-1.5">
            {/* Dropdown de marcas — fixo à esquerda, estilo Apple */}
            <Select value={brand ?? "__all"} onValueChange={(v) => { setBrand(v === "__all" ? null : v); setSearchTrigger((n) => n + 1); }}>
              <SelectTrigger className="relative h-12 w-0 min-w-0 flex-shrink-0 gap-1 rounded-l-2xl border-0 bg-transparent pl-4 pr-2 text-sm font-medium shadow-none hover:bg-[#F1F5F9] active:bg-[#E2E8F0] focus:ring-0 data-[placeholder]:text-[#94A3B8] [&>span]:truncate [&>span]:max-w-[100px] [&>svg]:hidden [&>svg:last-child]:block">
                <SelectValue placeholder="Todas" />
              </SelectTrigger>
              <SelectContent side="bottom" position="popper" className="z-50 rounded-xl border border-[#E5E7EB]/60 bg-white/95 shadow-[0_8px_30px_rgba(0,0,0,0.12),0_2px_8px_rgba(0,0,0,0.06)] backdrop-blur-md animate-in fade-in zoom-in-95 duration-150">
                <SelectItem value="__all" className="focus:bg-[#F1F5F9] focus:text-foreground">
                  <span className="flex items-center gap-2">
                    <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#94A3B8]" />
                    Todas as marcas
                  </span>
                </SelectItem>
                {brandOptionsFiltered.map((b) => (
                  <SelectItem key={b} value={b} className="focus:bg-[#F1F5F9] focus:text-foreground">{b}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="h-6 w-px bg-[#E5E7EB]/60" />
            <div className="relative flex flex-1 items-center">
              <Search className={cn("absolute left-3 h-4 w-4 shrink-0 transition-all duration-200", query.length > 0 ? "text-primary scale-110" : "text-[#94A3B8]")} />
              <input
                id="product-search"
                autoFocus
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") setSearchTrigger((n) => n + 1); }}
                placeholder="Buscar produtos..."
                aria-label="Buscar produtos"
                className="h-12 w-full bg-transparent pl-10 pr-3 text-[15px] text-[#1E293B] outline-none placeholder:text-[#94A3B8]"
              />
              {query.length > 0 && (
                <button
                  type="button"
                  aria-label="Limpar"
                  onClick={() => { setQuery(""); setSearchTrigger((n) => n + 1); }}
                  className="absolute right-3 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#E2E8F0] text-[#64748B] transition-all duration-150 hover:bg-[#CBD5E1] hover:text-[#475569] active:scale-90"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
            <button
              type="button"
              aria-label="Buscar"
              onClick={() => setSearchTrigger((n) => n + 1)}
              className={cn(
                "mr-1 grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white transition-all duration-200",
                query.length > 0
                  ? "bg-primary shadow-[0_2px_8px_rgba(0,0,0,0.15)]"
                  : "bg-[#1E293B] hover:bg-[#334155]"
              )}
            >
              <Search className="h-[16px] w-[16px]" />
            </button>
          </div>

          {isFilterOpen && (
            <div className="mt-2 rounded-2xl bg-[#F8FAFC] border border-[#E5E7EB]/50 p-3.5 animate-in fade-in slide-in-from-top-1 duration-200">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <Select value={availability} onValueChange={(v) => setAvailability(v as "available" | "all")}>
                  <SelectTrigger className="rounded-xl bg-white border-[#E5E7EB]/60 text-[13px] font-medium text-[#475569] shadow-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl shadow-lg">
                    <SelectItem value="available">Disponíveis</SelectItem>
                    <SelectItem value="all">Todos</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={priceList ?? "__default"} onValueChange={(v) => setPriceList(v === "__default" ? null : v)}>
                  <SelectTrigger className="rounded-xl bg-white border-[#E5E7EB]/60 text-[13px] font-medium text-[#475569] shadow-sm">
                    <SelectValue placeholder="Lista de Preço" />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl shadow-lg">
                    <SelectItem value="__default">Lista: Padrão</SelectItem>
                    {priceListOptions
                      .filter((pl) => pl.name.toLowerCase() !== "padrão")
                      .map((pl) => (
                        <SelectItem key={pl.id} value={pl.id}>Lista: {pl.name}</SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Controles de ordenação */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-[#94A3B8]">Ordenar:</span>
                <Select value={orderBy} onValueChange={(v) => setOrderBy(v as OrderBy)}>
                  <SelectTrigger className="h-8 w-auto min-w-[110px] rounded-xl bg-white border-[#E5E7EB]/60 text-[12px] font-medium text-[#475569] shadow-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl shadow-lg">
                    <SelectItem value="name">Descrição</SelectItem>
                    <SelectItem value="sku">SKU</SelectItem>
                    <SelectItem value="brand">Marca</SelectItem>
                  </SelectContent>
                </Select>

                <div className="flex items-center rounded-xl border border-[#E5E7EB]/60 bg-white shadow-sm">
                  <button
                    type="button"
                    aria-label="Ordem crescente"
                    aria-pressed={orderDir === "asc"}
                    onClick={() => setOrderDir("asc")}
                    className={cn(
                      "flex h-8 items-center gap-1 rounded-l-xl px-3 text-[12px] font-medium transition-all duration-150",
                      orderDir === "asc"
                        ? "bg-[#1E293B] text-white"
                        : "text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#1E293B]",
                    )}
                  >
                    <ArrowUp className="h-3 w-3" />
                    A-Z
                  </button>
                  <div className="h-4 w-px bg-[#E5E7EB]" />
                  <button
                    type="button"
                    aria-label="Ordem decrescente"
                    aria-pressed={orderDir === "desc"}
                    onClick={() => setOrderDir("desc")}
                    className={cn(
                      "flex h-8 items-center gap-1 rounded-r-xl px-3 text-[12px] font-medium transition-all duration-150",
                      orderDir === "desc"
                        ? "bg-[#1E293B] text-white"
                        : "text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#1E293B]",
                    )}
                  >
                    <ArrowDown className="h-3 w-3" />
                    Z-A
                  </button>
                </div>

                {(orderBy !== "name" || orderDir !== "asc") && (
                  <button
                    type="button"
                    onClick={() => { setOrderBy("name"); setOrderDir("asc"); }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-[#1E293B] px-3 text-[12px] font-medium text-white transition-all duration-150 hover:bg-[#334155] active:scale-95"
                  >
                    {ORDER_LABELS[orderBy]} {orderDir === "asc" ? "↑" : "↓"}
                    <X className="h-3 w-3 opacity-70" />
                  </button>
                )}
              </div>
            </div>
          )}

          {(brand || category) && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {brand && (
                <button
                  onClick={() => setBrand(null)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E293B] px-3 py-1 text-[12px] font-medium text-white transition-all duration-150 hover:bg-[#334155] active:scale-95"
                >
                  {brand}
                  <X className="h-3 w-3 opacity-70" />
                </button>
              )}
              {category && (
                <button
                  onClick={() => setCategory(null)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E293B] px-3 py-1 text-[12px] font-medium text-white transition-all duration-150 hover:bg-[#334155] active:scale-95"
                >
                  {category}
                  <X className="h-3 w-3 opacity-70" />
                </button>
              )}
            </div>
          )}
        </div>

        <div className="mt-10 w-full max-w-3xl">
          {debounced.length === 0 && !brand && !category ? (
            null
          ) : loading ? (
            <ResultsSkeleton />
          ) : results && results.length > 0 ? (
            (() => {
              const selectedList = priceList ? priceListOptions.find((pl) => pl.id === priceList) : null;
              const multiplier = selectedList
                ? selectedList.adjustment_type === "DECREASE"
                  ? 1 - selectedList.adjustment_percent / 100
                  : 1 + selectedList.adjustment_percent / 100
                : 1;
              const adjusted = multiplier === 1 ? results : results.map((p) => ({
                ...p,
                price: Number.isNaN(Number(p.price)) ? 0 : Number(p.price) * multiplier,
              }));
              return (
                <>
                  <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
                    <div className="flex items-center gap-1">
                      <div className="flex items-center rounded-md border border-border p-0.5">
                        <button
                          type="button"
                          aria-label="Visualizar em grade"
                          onClick={() => setViewMode("grid")}
                          className={cn("grid h-7 w-7 place-items-center rounded", viewMode === "grid" ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent")}
                        >
                          <LayoutGrid className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          aria-label="Visualizar em lista"
                          onClick={() => setViewMode("list")}
                          className={cn("grid h-7 w-7 place-items-center rounded", viewMode === "list" ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent")}
                        >
                          <List className="h-4 w-4" />
                        </button>
                      </div>
                      <CatalogExportButton products={adjusted} companyId={currentCompanyId} />
                    </div>
                  </div>
                  <div className={cn(
                    viewMode === "list"
                      ? "flex flex-col gap-2"
                      : "grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4",
                  )}>
                    {adjusted.map((p) => (
                      <ProductCard
                        key={p.id}
                        product={p}
                        mode="quote"
                        layout={viewMode}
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
                    ))}
                  </div>
                </>
              );
            })()
          ) : (
            <p className="text-center text-sm text-muted-foreground">
              Nenhum produto encontrado{debounced ? <> para "<span className="text-foreground">{debounced}</span>"</> : null}.
            </p>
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
