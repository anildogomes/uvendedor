import { fetchAllRows } from "@/lib/fetch-all-rows";
import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Search, Eye, Loader2, X, ChevronRight, MessageCircle, Upload, Store, UserPlus, Sparkles, FileDown, LayoutGrid, List, EyeOff, CheckSquare, SlidersHorizontal, FileText, MoreHorizontal, Plus, Link as LinkIcon, Check, Tag, File, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { generateCatalogPdf, type CatalogFormat } from "@/lib/catalog-pdf";
import { Switch } from "@/components/ui/switch";

import { useNavigate } from "@tanstack/react-router";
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
import { ProductImageCoverage } from "@/components/product-image-coverage";
import { ImageUploadersPanel } from "@/components/image-uploaders-panel";
import { AddToQuoteDialog } from "@/components/add-to-quote-dialog";
import type { CartLine } from "@/lib/cart-storage";
import { useProductsRealtime } from "@/hooks/use-products-realtime";
import { usePermission, PERMISSIONS } from "@/hooks/use-permission";

const FILTERS_STORAGE_KEY = "uv:dashboard:filters";

export const Route = createFileRoute("/app/$slug/dashboard")({
  head: () => ({ meta: [
    { title: "Painel de produtos — Uvendedor" },
    { name: "description", content: "Pesquise produtos e acompanhe quantidades e porcentagens de imagens por marca no CRM Uvendedor." },
    { property: "og:title", content: "Painel de produtos — Uvendedor" },
    { property: "og:description", content: "Pesquisa de produtos e acompanhamento de imagens por marca." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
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
  const navigate = useNavigate();

  const { currentCompanyId, profile, isOwner } = useAuth();
  const { allowed: canHideProducts } = usePermission(PERMISSIONS.HIDE_PRODUCTS);

  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [results, setResults] = useState<Product[] | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [pendingLine, setPendingLine] = useState<CartLine | null>(null);
  const [loading, setLoading] = useState(false);
  const [brand, setBrand] = useState<string | null>(null);
  const [brandOptions, setBrandOptions] = useState<string[]>([]);
  const [allBrands, setAllBrands] = useState<string[]>([]);
  const [category, setCategory] = useState<string | null>(null);
  const [priceList, setPriceList] = useState<string | null>(null);
  const [hidePrice, setHidePrice] = useState(false);
  const [availability, setAvailability] = useState<"available" | "all">("available");
  const [sortBy, setSortBy] = useState<string>("sku_asc");
  const SORT_OPTIONS = [
    { value: "sku_asc", label: "Referência ↗" },
    { value: "sku_desc", label: "Referência ↘" },
    { value: "name_asc", label: "Descrição A-Z" },
    { value: "name_desc", label: "Descrição Z-A" },
    { value: "brand_asc", label: "Marca A-Z" },
    { value: "brand_desc", label: "Marca Z-A" },
    { value: "price_asc", label: "Menor preço" },
    { value: "price_desc", label: "Maior preço" },
  ];

  const [categoryOptions, setCategoryOptions] = useState<string[]>([]);
  const [priceListOptions, setPriceListOptions] = useState<{ id: string; name: string; adjustment_type: string; adjustment_percent: number }[]>([]);
  const [customers, setCustomers] = useState<{ id: string; name: string; phone: string | null }[]>([]);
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
  const [deletingBulk, setDeletingBulk] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  // Dialogs for submenu actions
  const [sectionDialogOpen, setSectionDialogOpen] = useState(false);
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
  const [sectionName, setSectionName] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [savingSection, setSavingSection] = useState(false);
  const [savingCategory, setSavingCategory] = useState(false);
  const [existingSections, setExistingSections] = useState<{id: string; title: string}[]>([]);
  const [existingCategories, setExistingCategories] = useState<string[]>([]);
  const openSectionDialog = async () => {
    if (!currentCompanyId) return;
    const { data } = await supabase
      .from("storefront_sections")
      .select("id, title")
      .eq("company_id", currentCompanyId)
      .order("position");
    setExistingSections((data ?? []) as {id: string; title: string}[]);
    setSectionName("");
    setSectionDialogOpen(true);
  };

  const openCategoryDialog = async () => {
    if (!currentCompanyId) return;
    const data = await fetchAllRows(() =>
      supabase
        .from("visible_products")
        .select("id, category")
        .eq("company_id", currentCompanyId)
        .not("category", "is", null)
        .not("category", "eq", ""),
    ).catch(() => []);
    const cats = Array.from(new Set((data ?? []).map((r: any) => r.category).filter(Boolean))).sort() as string[];
    setExistingCategories(cats);
    setCategoryName("");
    setCategoryDialogOpen(true);
  };

  const handleCreateSection = async () => {
    if (!currentCompanyId || !sectionName.trim()) return;
    setSavingSection(true);
    const rows = (results ?? []).filter((p) => selected.has(p.id));
    const productIds = rows.map((p) => p.id);
    const { data: maxPos } = await supabase
      .from("storefront_sections")
      .select("position")
      .eq("company_id", currentCompanyId)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();
    const nextPos = ((maxPos?.position) ?? 0) + 1;
    const { error } = await supabase.from("storefront_sections").insert({
      company_id: currentCompanyId,
      title: sectionName.trim(),
      product_ids: productIds,
      position: nextPos,
    });
    setSavingSection(false);
    if (error) toast.error(error.message);
    else { toast.success(`Seção "${sectionName}" criada com ${productIds.length} produto(s).`); setSectionDialogOpen(false); }
  };

  const handleAddToSection = async (sectionId: string) => {
    if (!currentCompanyId) return;
    const rows = (results ?? []).filter((p) => selected.has(p.id));
    const newIds = rows.map((p) => p.id);
    const { data: existing } = await supabase
      .from("storefront_sections")
      .select("product_ids")
      .eq("id", sectionId)
      .eq("company_id", currentCompanyId)
      .maybeSingle();
    const current = (existing?.product_ids ?? []) as string[];
    const merged = [...new Set([...current, ...newIds])];
    const { error } = await supabase
      .from("storefront_sections")
      .update({ product_ids: merged })
      .eq("id", sectionId)
      .eq("company_id", currentCompanyId);
    if (error) toast.error(error.message);
    else toast.success(`${newIds.length} produto(s) adicionado(s) à seção.`);
  };

  const handleCreateCategory = async () => {
    if (!currentCompanyId || !categoryName.trim()) return;
    setSavingCategory(true);
    const rows = (results ?? []).filter((p) => selected.has(p.id));
    const ids = rows.map((p) => p.id);
    const { error } = await supabase
      .from("products")
      .update({ category: categoryName.trim() } as any)
      .in("id", ids)
      .eq("company_id", currentCompanyId);
    setSavingCategory(false);
    if (error) toast.error(error.message);
    else { toast.success(`${ids.length} produto(s) categorizado(s) como "${categoryName}".`); setCategoryDialogOpen(false); }
  };

  const handleAssignExistingCategory = async (cat: string) => {
    if (!currentCompanyId) return;
    const rows = (results ?? []).filter((p) => selected.has(p.id));
    const ids = rows.map((p) => p.id);
    const { error } = await supabase
      .from("products")
      .update({ category: cat } as any)
      .in("id", ids)
      .eq("company_id", currentCompanyId);
    if (error) toast.error(error.message);
    else toast.success(`${ids.length} produto(s) movido(s) para "${cat}".`);
  };

  const handleDirectLink = async () => {
    const rows = (results ?? []).filter((p) => selected.has(p.id));
    if (!rows.length) return;
    const skus = rows.map((p) => p.sku).filter(Boolean);
    const base = window.location.origin.replace("/app/", "/");
    const storeUrl = `${base}/${slug}?skus=${encodeURIComponent(skus.join(","))}`;
    try {
      await navigator.clipboard.writeText(storeUrl);
      toast.success("Link copiado! Compartilhe com seus clientes.");
    } catch {
      toast.error("Não foi possível copiar o link.");
    }
  };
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

  const deleteSelected = async () => {
    if (!currentCompanyId || selected.size === 0) return;
    const ids = Array.from(selected);
    const rows = (results ?? []).filter((p) => selected.has(p.id));
    setDeletingBulk(true);

    // Desvincula referências históricas (orçamentos, pedidos, demandas)
    // para preservar o histórico sem bloquear a exclusão (FKs NO ACTION).
    for (const table of ["quote_items", "order_items", "product_demands"] as const) {
      const { error } = await (supabase.from(table) as any)
        .update({ product_id: null })
        .in("product_id", ids);
      if (error) {
        setDeletingBulk(false);
        return toast.error(`Não foi possível desvincular ${table}: ${error.message}`);
      }
    }

    const { error } = await supabase
      .from("products")
      .delete()
      .in("id", ids)
      .eq("company_id", currentCompanyId);
    if (error) {
      setDeletingBulk(false);
      return toast.error(error.message);
    }

    // Remove SKUs da lista de ocultos para não auto-ocultar um futuro produto com o mesmo SKU.
    const skus = rows.map((r) => r.sku).filter(Boolean);
    if (skus.length) {
      await (supabase.from("hidden_skus" as any) as any)
        .delete()
        .eq("company_id", currentCompanyId)
        .in("sku", skus);
    }

    // Remove as imagens do storage (best-effort).
    const MARK = "/storage/v1/object/public/product-images/";
    const paths = rows
      .map((r) => r.image_url)
      .filter((u): u is string => !!u && u.includes(MARK))
      .map((u) => u.split(MARK)[1]);
    if (paths.length) {
      await supabase.storage.from("product-images").remove(paths);
    }

    setResults((prev) => (prev ?? []).filter((p) => !selected.has(p.id)));
    toast.success(`${ids.length} produto(s) excluído(s) permanentemente.`);
    setDeletingBulk(false);
    setDeleteDialogOpen(false);
    clearSel();
  };

  const patchLoadedProduct = (row: Partial<Product> & { id: string }) => {
    setResults((prev) => {
      if (!prev?.some((p) => p.id === row.id)) return prev;
      return prev.map((p) => (p.id === row.id ? { ...p, ...row } : p));
    });
  };

  const productsRevision = useProductsRealtime(currentCompanyId, (payload) => {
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

  // debounce
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  // Carrega TODAS as marcas na inicialização (sem filtro de busca)
  useEffect(() => {
    if (!currentCompanyId) return;
    let cancelled = false;
    fetchAllRows(() =>
      supabase
        .from("visible_products")
        .select("id, brand")
        .eq("company_id", currentCompanyId)
        .eq("hidden", false)
        .not("brand", "is", null)
        .not("brand", "eq", ""),
    )
      .catch(() => null)
      .then((data) => {
        if (cancelled || !data) return;
        const brands = Array.from(new Set(data.map((r: any) => r.brand).filter(Boolean))).sort();
        setAllBrands(brands);
        setBrandOptions(brands);
      });
    return () => { cancelled = true; };
  }, [currentCompanyId]);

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

  // Limpa busca completamente — retorna ao estado padrão
  const clearSearch = () => {
    setQuery("");
    setDebounced("");
    setBrand(null);
    setResults(null);
  };

  // Ao digitar: filtra marcas pelos produtos que correspondem ao termo (mantém a marca selecionada)
  useEffect(() => {
    if (!currentCompanyId) return;
    const term = debounced;
    let cancelled = false;

    const build = () => {
      let req = supabase
        .from("visible_products")
        .select("id, brand")
        .eq("company_id", currentCompanyId)
        .eq("hidden", false)
        .not("brand", "is", null)
        .not("brand", "eq", "");

      // Filtra pelo termo de busca
      if (term) {
        const tokens = term.split(/\s+/).filter(Boolean);
        for (const t of tokens) {
          const safe = t.replace(/[,()]/g, " ");
          req = req.or(`name.ilike.%${safe}%,sku.ilike.%${safe}%,brand.ilike.%${safe}%,category.ilike.%${safe}%,description.ilike.%${safe}%`);
        }
      }
      return req;
    };

    fetchAllRows(build).catch(() => null).then((data) => {
      if (cancelled || !data) return;
      const filteredBrands = Array.from(new Set(data.map((r: any) => r.brand).filter(Boolean))).sort();
      setBrandOptions(filteredBrands);
    });

    return () => { cancelled = true; };
  }, [debounced, currentCompanyId]);

  // Busca principal: texto E marca selecionada
  useEffect(() => {
    if (!currentCompanyId) return;
    if (!debounced && !brand) {
      setResults(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    
    (async () => {
      try {
        let req = supabase
          .from("visible_products")
          .select("id, name, sku, brand, category, price, stock, image_url")
          .eq("company_id", currentCompanyId)
          .eq("hidden" as any, false);

        // Filtro por termo
        if (debounced) {
          const tokens = debounced.split(/\s+/).filter(Boolean);
          for (const t of tokens) {
            const safe = t.replace(/[,()]/g, " ");
            req = req.or(`name.ilike.%${safe}%,sku.ilike.%${safe}%,brand.ilike.%${safe}%,category.ilike.%${safe}%,description.ilike.%${safe}%`);
          }
        }

        // Filtro por marca
        if (brand) {
          req = req.eq("brand", brand);
        }

        // Filtro disponibilidade
        if (availability === "available") {
          req = req.gt("stock", 0);
        }

        req = req.order("sku");
        const { data, error } = await req;

        if (cancelled) return;
        if (error || !data) { setResults([]); setLoading(false); return; }
        setResults(data as Product[]);
        setLoading(false);
      } catch {
        if (!cancelled) { setResults([]); setLoading(false); }
      }
    })();
    
    return () => { cancelled = true; };
  }, [debounced, brand, availability, currentCompanyId]);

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

  // "Selecionar tudo" alterna: se todos os itens visíveis já estiverem marcados, limpa; senão marca todos.
  const allVisibleSelected = !!sortedProducts && sortedProducts.length > 0 && sortedProducts.every((p) => selected.has(p.id));
  const toggleSelectAll = () => {
    if (!sortedProducts || sortedProducts.length === 0) return;
    if (allVisibleSelected) setSelected(new Set());
    else setSelected(new Set(sortedProducts.map((p) => p.id)));
  };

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

        <div className="mt-8 w-full max-w-2xl space-y-3">
          <ImageUploadersPanel companyId={currentCompanyId ?? null} />
          <ProductImageCoverage companyId={currentCompanyId ?? null} selectedBrand={brand} revision={productsRevision} />
          {/* Barra de Busca Principal */}
          <div className="group relative flex items-center rounded-full border border-[#E2E8F0] bg-white shadow-sm transition-all focus-within:border-primary/50 focus-within:shadow-md">
            {/* Seleção de Marca */}
            <div className="flex items-center gap-1 rounded-l-full bg-[#EFF6FF] px-3 py-2">
              <Select
                value={brand ?? "__all"}
                onValueChange={(v) => setBrand(v === "__all" ? null : v)}
              >
                <SelectTrigger className="w-auto min-w-[130px] border-0 bg-transparent p-0 text-sm font-medium text-[#3B82F6] shadow-none hover:bg-[#DBEAFE] focus:outline-none focus:ring-0">
                  <SelectValue placeholder="Marcas" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all">Marcas</SelectItem>
                  {brandOptions.map((b) => (
                    <SelectItem key={b} value={b}>{b}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {brand && (
                <button
                  type="button"
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); setBrand(null); }}
                  className="flex h-5 w-5 items-center justify-center rounded-full bg-[#DBEAFE] text-[#3B82F6] transition hover:bg-[#BFDBFE]"
                  aria-label="Limpar marca"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Campo de Texto */}
            <Search className="ml-3 h-5 w-5 shrink-0 text-[#94A3B8]" aria-hidden />
            <input
              id="product-search"
              autoFocus
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={brand ? `Buscar em "${brand}"...` : "BUSCAR PRODUTOS..."}
              aria-label="Buscar produtos"
              className="h-14 w-full bg-transparent px-3 text-sm font-medium uppercase tracking-wide outline-none placeholder:text-[#94A3B8] placeholder:normal-case"
            />
            {/* Botão limpar texto */}
            {query && (
              <button
                type="button"
                onClick={() => clearSearch()}
                className="mr-2 flex h-6 w-6 items-center justify-center rounded-full bg-[#F1F5F9] text-[#64748B] transition hover:bg-[#E2E8F0] hover:text-[#1E293B]"
                aria-label="Limpar busca"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}

            {/* Ícone Olho com Popover */}
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label="Visualização"
                  className="mr-3 flex h-10 w-10 items-center justify-center rounded-full text-[#64748B] transition hover:bg-[#F1F5F9] hover:text-[#3B82F6]"
                >
                  <div className="relative">
                    <Eye className="h-5 w-5" />
                    {(hidePrice || priceList) && (
                      <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[#3B82F6]" />
                    )}
                  </div>
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-64 p-3">
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-[#64748B]">Visualização</p>
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-[#1E293B]">Ocultar preços</span>
                    <Switch checked={hidePrice} onCheckedChange={setHidePrice} />
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-[#64748B]">Lista de preços</p>
                    <Select value={priceList ?? "__none"} onValueChange={(v) => setPriceList(v === "__none" ? null : v)}>
                      <SelectTrigger className="h-8 w-full rounded-lg border-[#E2E8F0] bg-[#F8FAFC] text-xs">
                        <SelectValue placeholder="Padrão" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none">Padrão</SelectItem>
                        {priceListOptions.map((pl) => (
                          <SelectItem key={pl.id} value={pl.id}>{pl.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          </div>

          {/* Barra de Ações e Filtros */}
          {sortedProducts && (
            <div className="space-y-2 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-3 sm:px-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {/* Lado esquerdo: Disponíveis/Todos + Ordenar */}
                <div className="flex items-center gap-2">
                  <div className="inline-flex rounded-full border border-[#E2E8F0] bg-[#F1F5F9] p-0.5">
                    <button
                      type="button"
                      onClick={() => setAvailability("available")}
                      className={cn(
                        "rounded-full px-3 py-1.5 text-xs font-medium transition sm:px-4",
                        availability === "available"
                          ? "bg-white text-[#1E293B] shadow-sm"
                          : "text-[#64748B] hover:text-[#1E293B]",
                      )}
                    >
                      Disp.
                    </button>
                    <button
                      type="button"
                      onClick={() => setAvailability("all")}
                      className={cn(
                        "rounded-full px-3 py-1.5 text-xs font-medium transition sm:px-4",
                        availability === "all"
                          ? "bg-white text-[#1E293B] shadow-sm"
                          : "text-[#64748B] hover:text-[#1E293B]",
                      )}
                    >
                      Todos
                    </button>
                  </div>
                  <Select value={sortBy} onValueChange={setSortBy}>
                    <SelectTrigger className="h-8 w-[110px] rounded-full border-[#E2E8F0] bg-white text-xs font-medium sm:w-[140px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SORT_OPTIONS.map((o) => (
                        <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {/* Lado direito: Grade/Lista + PDF + Selecionar com menu */}
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <div className="flex items-center gap-1 rounded-full border border-[#E2E8F0] bg-white p-0.5">
                    <button
                      type="button"
                      aria-label="Grade"
                      onClick={() => setViewMode("grid")}
                      className={cn(
                        "grid h-7 w-7 place-items-center rounded-full transition-all",
                        viewMode === "grid"
                          ? "bg-[#3B82F6] text-white shadow-sm"
                          : "text-[#64748B] hover:bg-[#F1F5F9]",
                      )}
                    >
                      <LayoutGrid className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Lista"
                      onClick={() => setViewMode("list")}
                      className={cn(
                        "grid h-7 w-7 place-items-center rounded-full transition-all",
                        viewMode === "list"
                          ? "bg-[#3B82F6] text-white shadow-sm"
                          : "text-[#64748B] hover:bg-[#F1F5F9]",
                      )}
                    >
                      <List className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <ShareButton
                    products={results ?? []}
                    companyId={currentCompanyId}
                    hidePrice={hidePrice}
                    priceListId={priceList}
                    priceListOptions={priceListOptions}
                    slug={slug}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!selectMode) {
                        setSelectMode(true);
                      } else {
                        clearSel();
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-[#E2E8F0] bg-white px-2 py-1 text-xs font-medium transition sm:px-3 sm:py-1.5"
                  >
                    {selectMode && selected.size > 0 ? (
                      <>
                        <X className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-destructive" />
                        <span className="hidden sm:inline text-destructive">Desmarcar</span>
                      </>
                    ) : (
                      <>
                        <CheckSquare className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                        <span className="hidden sm:inline">Selecionar</span>
                      </>
                    )}
                  </button>
                  {selectMode && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 rounded-full border border-[#3B82F6] bg-[#3B82F6] px-2 py-1 text-xs font-medium text-white transition hover:bg-[#2563EB] sm:px-3 sm:py-1.5"
                          aria-label="Ações de seleção"
                        >
                          <MoreHorizontal className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="center" className="w-52">
                        <DropdownMenuItem onClick={() => void hideSelected()} disabled={hidingBulk || deletingBulk}>
                          <EyeOff className="mr-2 h-4 w-4" />
                          {hidingBulk ? "Ocultando..." : "Ocultar"}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() => setDeleteDialogOpen(true)}
                          disabled={hidingBulk || deletingBulk || selected.size === 0}
                          className="text-destructive focus:text-destructive"
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          Excluir
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
                              </div>
                {/* Linha inferior: contador de resultados */}
                <div className="flex items-center justify-end">
                  <span className="text-xs text-[#94A3B8]">
                    {sortedProducts.length} {sortedProducts.length === 1 ? "resultado" : "resultados"}
                  </span>
                </div>
              </div>
            )}
          </div>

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
        {!sortedProducts ? null : loading ? (
          <ResultsSkeleton />
        ) : sortedProducts.length > 0 ? (
          <>
            {canHideProducts && selectMode && (
              <div className="mb-4 flex items-center gap-3">
                <span className="text-sm font-medium text-muted-foreground">{selected.size} selecionado(s)</span>
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-white px-3 py-1 text-xs font-medium text-[#334155] transition hover:border-primary/40 hover:text-primary"
                >
                  {allVisibleSelected ? (
                    <>
                      <X className="h-3 w-3" />
                      Limpar seleção
                    </>
                  ) : (
                    <>
                      <CheckSquare className="h-3 w-3" />
                      Selecionar tudo ({sortedProducts.length})
                    </>
                  )}
                </button>
              </div>
            )}

            <div className={cn(
              viewMode === "list"
                ? "flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-card"
                : "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4",
            )}>
              {sortedProducts.map((p) => (
                <div key={p.id} className="relative group">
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
                      "transition-colors",
                      viewMode === "list"
                        ? cn("px-3 py-2", selectMode && "pl-11", selected.has(p.id) ? "bg-primary/5" : "hover:bg-muted/50", selectMode && "cursor-pointer")
                        : cn("rounded-xl border border-border bg-card p-3", selectMode ? "cursor-pointer hover:border-primary/30" : "hover:shadow-lg hover:border-primary/20"),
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
          <div className="rounded-2xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-12 text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#F1F5F9]">
              <Search className="h-8 w-8 text-[#94A3B8]" />
            </div>
            <p className="text-sm text-[#64748B]">
              Nenhum produto encontrado{debounced ? <> (para "<span className="text-[#1E293B]">{debounced}</span>")</> : null}.
            </p>
            <p className="mt-2 text-xs text-[#94A3B8]">Tente buscar por outro termo ou remova os filtros</p>
          </div>
        )}
      </div>

      {isOwner && debounced.length === 0 && (
        <div className="mt-12">
          <ActivationChecklist slug={slug} companyId={currentCompanyId} />
        </div>
      )}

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
      <AlertDialog open={deleteDialogOpen} onOpenChange={(o) => { if (!deletingBulk) setDeleteDialogOpen(o); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {selected.size} produto{selected.size !== 1 ? "s" : ""}?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação é permanente: os produtos e suas imagens serão removidos do sistema e do banco de dados.
              O histórico de orçamentos e pedidos será preservado. Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingBulk}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); void deleteSelected(); }}
              disabled={deletingBulk}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deletingBulk ? "Excluindo..." : "Excluir permanentemente"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* Barra flutuante de ações em seleção */}
      {selectMode && selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-40 mx-auto flex w-fit items-center gap-2 rounded-full border border-border bg-background px-3 py-2 shadow-lg sm:px-4">
          <span className="text-xs font-medium text-muted-foreground sm:text-sm">
            {selected.size} selecionado{selected.size !== 1 ? "s" : ""}
          </span>
          <button
            type="button"
            onClick={toggleSelectAll}
            className="hidden h-8 items-center rounded-full bg-[#F1F5F9] px-3 text-xs font-medium text-[#334155] transition hover:bg-[#E2E8F0] hover:text-primary sm:inline-flex"
          >
            {allVisibleSelected ? "Limpar" : `Selecionar tudo (${sortedProducts?.length ?? 0})`}
          </button>
          <button
            type="button"
            onClick={clearSel}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F1F5F9] text-[#64748B] transition hover:bg-[#E2E8F0] hover:text-destructive"
            aria-label="Cancelar seleção"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Dialog: criar seção da loja */}
      <Dialog open={sectionDialogOpen} onOpenChange={setSectionDialogOpen}>
        <DialogContent className="max-w-sm rounded-[20px]">
          <DialogHeader>
            <DialogTitle>Criar seção da loja</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium">Nome da seção</label>
              <Input
                value={sectionName}
                onChange={(e) => setSectionName(e.target.value)}
                placeholder="Ex.: Mais Vendidos"
                autoFocus
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {selected.size} produto{selected.size !== 1 ? "s" : ""} será{selected.size === 1 ? "á" : "ão"} adicionado(s) a esta seção na loja virtual.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSectionDialogOpen(false)}>Cancelar</Button>
            <Button onClick={() => void handleCreateSection()} disabled={savingSection || !sectionName.trim()}>
              {savingSection ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Criar seção
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: criar/atribuir categoria */}
      <Dialog open={categoryDialogOpen} onOpenChange={setCategoryDialogOpen}>
        <DialogContent className="max-w-sm rounded-[20px]">
          <DialogHeader>
            <DialogTitle>Atribuir categoria</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium">Nome da categoria</label>
              <Input
                value={categoryName}
                onChange={(e) => setCategoryName(e.target.value)}
                placeholder="Ex.: Bebidas"
                autoFocus
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {selected.size} produto{selected.size !== 1 ? "s" : ""} será{selected.size === 1 ? "á" : "ão"} atribuído(s) a esta categoria.
            </p>
            {existingCategories.length > 0 && (
              <div>
                <p className="mb-1.5 block text-sm font-medium">Ou atribuir existente:</p>
                <div className="flex flex-wrap gap-1.5">
                  {existingCategories.slice(0, 10).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => { setCategoryDialogOpen(false); void handleAssignExistingCategory(cat); }}
                      className="rounded-full border border-border px-2.5 py-1 text-xs transition hover:border-primary hover:bg-primary/5 hover:text-primary"
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCategoryDialogOpen(false)}>Cancelar</Button>
            <Button onClick={() => void handleCreateCategory()} disabled={savingCategory || !categoryName.trim()}>
              {savingCategory ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Criar e atribuir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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

function ShareButton({ products, companyId, hidePrice, priceListId, priceListOptions, slug }: {
  products: Product[];
  companyId: string | null;
  hidePrice: boolean;
  priceListId: string | null;
  priceListOptions: { id: string; name: string; adjustment_type: string; adjustment_percent: number }[];
  slug: string;
}) {
  const [busy, setBusy] = useState(false);

  const handlePdf = async () => {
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
      const selectedPriceList = priceListId ? priceListOptions.find((pl) => pl.id === priceListId) ?? null : null;
      const format: CatalogFormat = hidePrice ? "grid-no-price" : "grid";
      await generateCatalogPdf(products, format, { company, hidePrices: hidePrice, priceList: selectedPriceList });
    } catch (e) {
      toast.error("Falha ao gerar catálogo");
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handlePdf()}
      className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#64748B] transition hover:bg-[#F1F5F9] hover:text-[#1E293B]"
      disabled={busy}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <File className="h-3.5 w-3.5" />}
      PDF
    </button>
  );
}
