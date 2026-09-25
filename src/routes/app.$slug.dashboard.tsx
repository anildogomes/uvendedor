import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Search,
  SlidersHorizontal,
  Loader2,
  X,
  ChevronRight,
  MessageCircle,
  Upload,
  Store,
  UserPlus,
  Sparkles,
  FileDown,
  LayoutGrid,
  List,
  EyeOff,
  CheckSquare,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { generateCatalogPdf, type CatalogFormat } from "@/lib/catalog-pdf";

import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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

type SortField = "relevance" | "description" | "sku" | "supplier";
type SortDir = "asc" | "desc";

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
  const [availability, setAvailability] = useState<"available" | "all">(
    "available",
  );
  const [brandOptions, setBrandOptions] = useState<string[]>([]);

  const [categoryOptions, setCategoryOptions] = useState<string[]>([]);
  const [priceListOptions, setPriceListOptions] = useState<
    { id: string; name: string; adjustment_type: string; adjustment_percent: number }[]
  >([]);
  const [customers, setCustomers] = useState<
    { id: string; name: string; phone: string | null }[]
  >([]);
  const filterWrapRef = useRef<HTMLDivElement>(null);
  const [viewMode, setViewMode] = useState<"grid" | "list">(() => {
    if (typeof window === "undefined") return "grid";
    return (localStorage.getItem("uv:dashboard:viewMode") as "grid" | "list") || "grid";
  });
  useEffect(() => {
    try {
      localStorage.setItem("uv:dashboard:viewMode", viewMode);
    } catch {}
  }, [viewMode]);

  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hidingBulk, setHidingBulk] = useState(false);
  const toggleSel = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const clearSel = () => {
    setSelected(new Set());
    setSelectMode(false);
  };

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
    if (error) {
      setHidingBulk(false);
      return toast.error(error.message);
    }
    const skuRows = rows
      .filter((r) => r.sku)
      .map((r) => ({ company_id: currentCompanyId, sku: r.sku }));
    if (skuRows.length) {
      await (supabase
        .from("hidden_skus" as any) as any).upsert(skuRows, {
        onConflict: "company_id,sku",
      });
    }
    setResults((prev) =>
      (prev ?? []).filter((p) => !selected.has(p.id)),
    );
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
      localStorage.setItem(
        FILTERS_STORAGE_KEY,
        JSON.stringify({ brand, category, priceList }),
      );
    } catch {}
  }, [brand, category, priceList]);

  // close on click outside / ESC
  useEffect(() => {
    if (!isFilterOpen) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      // ignore clicks inside Radix popovers/selects rendered in a portal
      if (target.closest("[data-radix-popper-content-wrapper]")) return;
      if (filterWrapRef.current && !filterWrapRef.current.contains(target)) {
        setIsFilterOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsFilterOpen(false);
    };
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

  // load price list options (categorias/marcas viram contextuais ao resultado)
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
        setPriceListOptions(
          data.map((d) => ({
            id: d.id,
            name: d.name,
            adjustment_type: d.adjustment_type,
            adjustment_percent: Number(d.adjustment_percent),
          })),
        );
      });
    return () => {
      cancelled = true;
    };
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
        setCustomers(
          data.map((d) => ({ id: d.id, name: d.name, phone: d.phone })),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [currentCompanyId]);

  // Fallback: se a lista selecionada não existir mais, volta para Padrão
  useEffect(() => {
    if (
      priceList &&
      priceListOptions.length > 0 &&
      !priceListOptions.find((pl) => pl.id === priceList)
    ) {
      setPriceList(null);
    }
  }, [priceList, priceListOptions]);

  // Ordenação
  const [sortField, setSortField] = useState<SortField>("relevance");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  // Busca server-side via RPC fuzzy_product_search com ordenação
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
      let data: Product[] | null = null;
      let error: any = null;

      if (debounced.length > 0) {
        // Usa RPC com ordenação
        const rpcData = await supabase.rpc("fuzzy_product_search", {
          _company: currentCompanyId,
          _query: debounced,
          _limit_count: 200,
          _show_all: availability === "all",
          _order_by: sortField,
          _order_dir: sortDir,
        });
        data = rpcData.data as Product[] | null;
        error = rpcData.error;
      } else {
        // Busca sem texto: Supabase direto com ordenação
        let req = supabase
          .from("products")
          .select("id, name, sku, brand, category, price, stock, image_url")
          .eq("company_id", currentCompanyId)
          .eq("hidden" as any, false);
        if (category) req = req.eq("category", category);
        if (brand) req = req.eq("brand", brand);
        if (availability === "available") req = req.gt("stock", 0);
        const { data: d, error: e } = await req.limit(200);
        data = d as Product[] | null;
        error = e;
      }

      if (cancelled) return;
      if (error || !data) {
        setResults([]);
        setLoading(false);
        return;
      }

      const rows = data;
      // Ordenação client-side para busca sem RPC
      if (debounced.length === 0 && sortField !== "relevance") {
        rows.sort((a, b) => {
          let av = "";
          let bv = "";
          if (sortField === "description") {
            av = (a.name ?? "").toLowerCase();
            bv = (b.name ?? "").toLowerCase();
          } else if (sortField === "sku") {
            av = (a.sku ?? "").toLowerCase();
            bv = (b.sku ?? "").toLowerCase();
          }
          // supplier ordenação via brand (fornecedor é a marca)
          if (sortField === "supplier") {
            av = (a.brand ?? "").toLowerCase();
            bv = (b.brand ?? "").toLowerCase();
          }
          if (av < bv) return sortDir === "asc" ? -1 : 1;
          if (av > bv) return sortDir === "asc" ? 1 : -1;
          return 0;
        });
      }

      setResults(rows);
      setBrandOptions(
        Array.from(
          new Set(rows.map((p) => p.brand).filter((v): v is string => !!v)),
        ).sort(),
      );
      setCategoryOptions(
        Array.from(
          new Set(rows.map((p) => p.category).filter((v): v is string => !!v)),
        ).sort(),
      );
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [debounced, brand, category, availability, currentCompanyId, sortField, sortDir]);

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return "Bom dia";
    if (h < 18) return "Boa tarde";
    return "Boa noite";
  }, []);

  const sortLabel: Record<SortField, string> = {
    relevance: "Relevância",
    description: "Descrição",
    sku: "SKU",
    supplier: "Fornecedor",
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-2 pt-16 pb-16 sm:px-6">
      <div className="flex flex-col items-center">
        <div className="w-full text-center">
          <p className="text-sm text-muted-foreground">
            {greeting},{" "}
            <span className="font-medium text-foreground">
              {profile?.name?.split(" ")[0] ?? "vendedor"}
            </span>
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-[#0F172A] sm:text-4xl">
            O que você procura?
          </h1>
          <p className="mt-3 text-base text-[#64748B]">
            Busque por código, descrição, marca ou referência
          </p>
        </div>

        <div ref={filterWrapRef} className="mt-8 w-full max-w-2xl">
          <label htmlFor="product-search" className="sr-only">
            Buscar produtos
          </label>
          <div className="group relative flex items-center rounded-full border border-[#E5E7EB] bg-background shadow-sm transition focus-within:border-primary focus-within:shadow-md">
            <Search className="ml-5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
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
            <button
              type="button"
              aria-label="Filtros"
              aria-expanded={isFilterOpen}
              onClick={() => setIsFilterOpen((v) => !v)}
              className={cn(
                "relative mr-2 grid h-10 w-10 place-items-center rounded-full transition ease-in-out hover:bg-accent",
                isFilterOpen || brand || category || availability !== "available"
                  ? "text-primary"
                  : "text-muted-foreground",
              )}
            >
              <SlidersHorizontal className="h-[18px] w-[18px]" />
              {(brand || category || availability !== "available") && (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary" />
              )}
            </button>
          </div>

          {isFilterOpen && (
            <div className="mt-2 rounded-xl bg-[#F9FAFB] p-3 animate-in fade-in slide-in-from-top-1 duration-200">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <Select
                  value={availability}
                  onValueChange={(v) =>
                    setAvailability(v as "available" | "all")
                  }
                >
                  <SelectTrigger className="rounded-full bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="available">Disponíveis</SelectItem>
                    <SelectItem value="all">Todos</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  value={brand ?? "__all"}
                  onValueChange={(v) => setBrand(v === "__all" ? null : v)}
                  disabled={brandOptions.length === 0}
                >
                  <SelectTrigger className="rounded-full bg-background">
                    <SelectValue placeholder="Todas marcas" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__all">Todas marcas</SelectItem>
                    {brandOptions.map((b) => (
                      <SelectItem key={b} value={b}>
                        {b}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select
                  value={priceList ?? "__default"}
                  onValueChange={(v) =>
                    setPriceList(v === "__default" ? null : v)
                  }
                >
                  <SelectTrigger className="rounded-full bg-background">
                    <SelectValue placeholder="Lista de Preço" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__default">Lista: Padrão</SelectItem>
                    {priceListOptions
                      .filter((pl) => pl.name.toLowerCase() !== "padrão")
                      .map((pl) => (
                        <SelectItem key={pl.id} value={pl.id}>
                          Lista: {pl.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>

                {/* Ordenação */}
                <div className="flex gap-1">
                  <Select
                    value={sortField}
                    onValueChange={(v) => setSortField(v as SortField)}
                  >
                    <SelectTrigger className="flex-1 rounded-full bg-background">
                      <ArrowUpDown className="mr-1.5 h-3.5 w-3.5 text-muted-foreground" />
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="relevance">Relevância</SelectItem>
                      <SelectItem value="description">Descrição</SelectItem>
                      <SelectItem value="sku">SKU</SelectItem>
                      <SelectItem value="supplier">Fornecedor</SelectItem>
                    </SelectContent>
                  </Select>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-10 w-10 shrink-0 rounded-full"
                        aria-label={
                          sortDir === "asc"
                            ? "Ordem crescente — clique para decrescente"
                            : "Ordem decrescente — clique para crescente"
                        }
                      >
                        {sortDir === "asc" ? (
                          <ArrowUp className="h-4 w-4" />
                        ) : (
                          <ArrowDown className="h-4 w-4" />
                        )}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onClick={() => setSortDir("asc")}
                        className={cn(sortDir === "asc" && "bg-primary/10")}
                      >
                        <ArrowUp className="mr-2 h-3.5 w-3.5" />
                        Crescente (A → Z)
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => setSortDir("desc")}
                        className={cn(sortDir === "desc" && "bg-primary/10")}
                      >
                        <ArrowDown className="mr-2 h-3.5 w-3.5" />
                        Decrescente (Z → A)
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            </div>
          )}

          {(brand || category) && (
            <div className="mt-2 flex flex-wrap gap-2">
              {brand && (
                <button
                  onClick={() => setBrand(null)}
                  className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-xs text-primary transition hover:bg-primary/15"
                >
                  {brand}
                  <X className="h-3 w-3" />
                </button>
              )}
              {category && (
                <button
                  onClick={() => setCategory(null)}
                  className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-xs text-primary transition hover:bg-primary/15"
                >
                  {category}
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
        </div>

        <div className="mt-10 w-full max-w-3xl">
          {debounced.length === 0 && !brand && !category ? null : loading ? (
            <ResultsSkeleton />
          ) : results && results.length > 0 ? (
            (() => {
              const selectedList = priceList
                ? priceListOptions.find((pl) => pl.id === priceList)
                : null;
              const multiplier = selectedList
                ? selectedList.adjustment_type === "DECREASE"
                  ? 1 - selectedList.adjustment_percent / 100
                  : 1 + selectedList.adjustment_percent / 100
                : 1;
              const adjusted =
                multiplier === 1
                  ? results
                  : results.map((p) => ({
                      ...p,
                      price: Number(p.price) * multiplier,
                    }));
              return (
                <>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs text-muted-foreground">
                        {adjusted.length}{" "}
                        {adjusted.length === 1 ? "produto" : "produtos"}{" "}
                        {sortField !== "relevance" && (
                          <span className="text-muted-foreground/60">
                            · {sortLabel[sortField]} {sortDir === "asc" ? "↑" : "↓"}
                          </span>
                        )}
                      </p>
                      <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                        Lista: {selectedList?.name ?? "Padrão"}
                        {selectedList && selectedList.adjustment_percent > 0 && (
                          <>
                            {" · "}
                            {selectedList.adjustment_type === "DECREASE"
                              ? "−"
                              : "+"}
                            {selectedList.adjustment_percent}%
                          </>
                        )}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      {canHideProducts && (
                        <button
                          type="button"
                          onClick={() => {
                            if (selectMode) clearSel();
                            else setSelectMode(true);
                          }}
                          className={cn(
                            "inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs font-medium",
                            selectMode
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-border text-muted-foreground hover:bg-accent",
                          )}
                        >
                          <CheckSquare className="h-3.5 w-3.5" />
                          {selectMode ? "Cancelar" : "Selecionar"}
                        </button>
                      )}
                      <div className="flex items-center rounded-md border border-border p-0.5">
                        <button
                          type="button"
                          aria-label="Visualizar em grade"
                          onClick={() => setViewMode("grid")}
                          className={cn(
                            "grid h-7 w-7 place-items-center rounded",
                            viewMode === "grid"
                              ? "bg-primary/10 text-primary"
                              : "text-muted-foreground hover:bg-accent",
                          )}
                        >
                          <LayoutGrid className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          aria-label="Visualizar em lista"
                          onClick={() => setViewMode("list")}
                          className={cn(
                            "grid h-7 w-7 place-items-center rounded",
                            viewMode === "list"
                              ? "bg-primary/10 text-primary"
                              : "text-muted-foreground hover:bg-accent",
                          )}
                        >
                          <List className="h-4 w-4" />
                        </button>
                      </div>
                      <CatalogExportButton
                        products={adjusted}
                        companyId={currentCompanyId}
                      />
                    </div>
                  </div>
                  <div
                    className={cn(
                      viewMode === "list"
                        ? "flex flex-col gap-2"
                        : "grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4",
                    )}
                  >
                    {adjusted.map((p) => (
                      <div key={p.id} className="relative">
                        {selectMode && (
                          <button
                            type="button"
                            onClick={() => toggleSel(p.id)}
                            aria-label={
                              selected.has(p.id) ? "Desmarcar" : "Selecionar"
                            }
                            className={cn(
                              "absolute left-2 top-2 z-10 grid h-6 w-6 place-items-center rounded border-2 bg-background/90 backdrop-blur transition",
                              selected.has(p.id)
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border",
                            )}
                          >
                            {selected.has(p.id) ? "✓" : ""}
                          </button>
                        )}
                        <div
                          className={cn(selectMode && "cursor-pointer")}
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
                            canEdit
                            customers={customers}
                            notifyCompanyId={currentCompanyId ?? undefined}
                            onEdit={() => setDetailId(p.id)}
                            onAdd={(qty) => {
                              if (!currentCompanyId) return;
                              setPendingLine({
                                product_id: p.id,
                                name: p.name,
                                sku: p.sku,
                                price: Number(p.price),
                                image_url: p.image_url,
                                qty,
                              });
                            }}
                            onNotify={async (qty, contact) => {
                              if (!currentCompanyId) return;
                              if (!contact?.customer_id) {
                                toast.error("Selecione o cliente interessado.");
                                return;
                              }
                              const { error } = await supabase
                                .from("product_demands")
                                .insert({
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
                              else
                                toast.success(
                                  `Demanda registrada para ${contact.name}.`,
                                );
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              );
            })()
          ) : (
            <p className="text-center text-sm text-muted-foreground">
              Nenhum produto encontrado
              {debounced ? (
                <>
                  {" "}para "<span className="text-foreground">{debounced}</span>"
                </>
              ) : null}{" "}
            </p>
          )}
        </div>
      </div>
      {isOwner && debounced.length === 0 && (
        <div className="mt-12">
          <ActivationChecklist slug={slug} companyId={currentCompanyId} />
        </div>
      )}
      <ProductDetailDialog
        productId={detailId}
        open={detailId !== null}
        onOpenChange={(o) => {
          if (!o) setDetailId(null);
        }}
        onChanged={(changed) => {
          if (changed?.id)
            patchLoadedProduct(changed as Partial<Product> & { id: string });
        }}
      />
      <AddToQuoteDialog
        open={pendingLine !== null}
        onOpenChange={(o) => {
          if (!o) setPendingLine(null);
        }}
        companyId={currentCompanyId}
        slug={slug}
        line={pendingLine}
      />
      {selectMode && selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-40 mx-auto flex w-fit items-center gap-3 rounded-full border border-border bg-background px-4 py-2 shadow-lg">
          <span className="text-sm font-medium">
            {selected.size} selecionado(s)
          </span>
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

function ActivationChecklist({
  slug,
  companyId,
}: {
  slug: string;
  companyId: string | null;
}) {
  const [data, setData] = useState<
    | {
        whatsapp: boolean;
        products: boolean;
        logo: boolean;
        team: boolean;
      }
    | null
  >(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!companyId) return;
    let cancelled = false;
    (async () => {
      const [
        { data: c },
        { count: pCount },
        { count: mCount },
        { count: iCount },
      ] = await Promise.all([
        supabase
          .from("companies")
          .select("whatsapp_number, logo_url")
          .eq("id", companyId)
          .maybeSingle(),
        supabase
          .from("products")
          .select("id", { count: "exact", head: true })
          .eq("company_id", companyId),
        supabase
          .from("memberships")
          .select("id", { count: "exact", head: true })
          .eq("company_id", companyId)
          .eq("status", "ACTIVE"),
        supabase
          .from("invites")
          .select("id", { count: "exact", head: true })
          .eq("company_id", companyId),
      ]);
      if (cancelled) return;
      setData({
        whatsapp: !!c?.whatsapp_number,
        products: (pCount ?? 0) > 0,
        logo: !!c?.logo_url,
        team: (mCount ?? 0) > 1 || (iCount ?? 0) > 0,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [companyId]);

  if (!data || dismissed) return null;
  const items = [
    {
      key: "whatsapp",
      label: "Adicionar WhatsApp",
      icon: MessageCircle,
      done: data.whatsapp,
      to: "/app/$slug/settings" as const,
    },
    {
      key: "products",
      label: "Cadastrar Produtos",
      icon: Upload,
      done: data.products,
      to: "/app/$slug/produtos" as const,
    },
    {
      key: "logo",
      label: "Configurar loja pública",
      icon: Store,
      done: data.logo,
      to: "/app/$slug/settings" as const,
    },
    {
      key: "team",
      label: "Convidar vendedor",
      icon: UserPlus,
      done: data.team,
      to: "/app/$slug/team" as const,
    },
  ];
  const done = items.filter((i) => i.done).length;
  if (done === items.length) return null;
  const current = items.find((i) => !i.done)!;
  const stepNumber = done + 1;
  const Icon = current.icon;

  return (
    <section aria-label="Configuração inicial" className="mx-auto w-full max-w-md">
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
            <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
              Turbinha sua loja · {stepNumber}/{items.length}
            </span>
          </div>
          <p className="mt-0.5 truncate text-sm font-medium text-foreground">
            {current.label}
          </p>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition group-hover:text-primary" />
      </Link>
      <div className="mt-2 flex justify-end">
        <button
          onClick={() => setDismissed(true)}
          className="text-[11px] text-muted-foreground hover:text-foreground"
        >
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
        <div
          key={i}
          className="flex items-center gap-4 rounded-xl border border-border bg-background px-5 py-4"
        >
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

function CatalogExportButton({
  products,
  companyId,
}: {
  products: Product[];
  companyId: string | null;
}) {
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
        if (data)
          company = { name: data.name, logoUrl: data.logo_url };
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
        <Button
          size="sm"
          variant="outline"
          className="h-8 gap-1.5 text-xs"
          disabled={busy}
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <FileDown className="h-3.5 w-3.5" />
          )}
          Catálogo PDF
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => handle("list")}>
          Formato Lista
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => handle("grid")}>
          Grid com preços
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => handle("grid-no-price")}>
          Grid sem preços
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
