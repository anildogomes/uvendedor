import { DashboardFilterSidebar } from "@/components/dashboard-filter-sidebar";
import { DashboardFilterBar } from "@/components/dashboard-filter-bar";
import { PortalSlot } from "@/components/portal-slot";
import { useIsMobile } from "@/hooks/use-mobile";
import { DashboardProductSearch } from "@/components/dashboard-product-search";
import { restoreDashboardSearchFilter, type DashboardSearchFilter as SearchFilter } from "@/lib/dashboard-search-filter";
import { ProductCategoryDialog } from "@/components/product-category-dialog";
import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Search, Eye, Loader2, X, ChevronRight, MessageCircle, Upload, Store, UserPlus, Sparkles, FileDown, EyeOff, CheckSquare, FileText, MoreHorizontal, Plus, Link as LinkIcon, Check, Tag, File, Trash2, Filter, DollarSign, BarChart3, Cake } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { generateCatalogPdf, type CatalogFormat } from "@/lib/catalog-pdf";
import { applyPriceListAdjustment, applySortToList } from "@/lib/dashboard-sort";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { useNavigate } from "@tanstack/react-router";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { ProductCard } from "@/components/product-card";
import { ProductDetailDialog } from "@/components/product-detail-dialog";
import { ImageUploadersPanel } from "@/components/image-uploaders-panel";
import { ProductImageCoverage } from "@/components/product-image-coverage";
import { ThumbnailManager } from "@/components/thumbnail-manager";
import { AddToQuoteDialog } from "@/components/add-to-quote-dialog";
import type { CartLine } from "@/lib/cart-storage";
import { useProductsRealtime } from "@/hooks/use-products-realtime";
import { usePermission, PERMISSIONS } from "@/hooks/use-permission";
import { useQuery } from "@tanstack/react-query";
import { categoriesQuery } from "@/lib/product-categories-query";
import { fetchAllRows } from "@/lib/fetch-all-rows";

const FILTERS_STORAGE_KEY = "uv:dashboard:filters";
// Paginação da busca do painel: nunca carrega todos os produtos de uma vez.
const DASHBOARD_PAGE_SIZE = 24;
const BRAND_CACHE_TTL_MS = 5 * 60 * 1000;
// Cache curto (5 min) da primeira página da busca do painel: ao trocar de
// tela e voltar, a mesma consulta não é refeita no banco.
const DASHBOARD_QUERY_TTL_MS = 5 * 60 * 1000;
const dashboardPageCache = new Map<string, { rows: Product[]; hasMore: boolean; expiresAt: number }>();

function clearDashboardPageCache() {
  dashboardPageCache.clear();
}

type BrandCacheEntry = {
  brands: string[];
  expiresAt: number;
};

const brandCache = new Map<string, BrandCacheEntry>();
const brandRequests = new Map<string, Promise<string[]>>();

function brandCacheKey(companyId: string, term: string) {
  return `${companyId}:${term.trim().toLocaleLowerCase()}`;
}

function invalidateBrandCache(companyId: string) {
  const prefix = `${companyId}:`;
  for (const key of brandCache.keys()) {
    if (key.startsWith(prefix)) brandCache.delete(key);
  }
  for (const key of brandRequests.keys()) {
    if (key.startsWith(prefix)) brandRequests.delete(key);
  }
}

async function getBrands(companyId: string, term = ""): Promise<string[]> {
  const key = brandCacheKey(companyId, term);
  const cached = brandCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.brands;

  const existingRequest = brandRequests.get(key);
  if (existingRequest) return existingRequest;

  const request = Promise.resolve().then(async () => {
    const { data, error } = await supabase.rpc("company_search_brands", {
      _company: companyId,
      _term: term.trim().replace(/[,()]/g, " "),
    });
    if (error) {
      if (brandRequests.get(key) === request) brandRequests.delete(key);
      throw error;
    }

    const brands = Array.from(
      new Set((Array.isArray(data) ? data : []).filter((value): value is string => typeof value === "string" && !!value.trim())),
    )
      .map((value) => value.trim())
      .sort((a, b) => a.localeCompare(b));

    if (brandRequests.get(key) === request) {
      brandCache.set(key, { brands, expiresAt: Date.now() + BRAND_CACHE_TTL_MS });
      brandRequests.delete(key);
    }
    return brands;
  });

  brandRequests.set(key, request);
  return request;
}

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
  description?: string | null;
  category_names?: string | null;
  image_thumbnail_url?: string | null;
};

// Atalhos exibidos no Kanban do painel (o usuário escolhe quais e em que formato).
// Os atalhos de quadro (`panel`) mostram o próprio card ali mesmo, num pop-up,
// sem sair do painel de busca; os demais navegam para a página correspondente.
type KanbanShortcut = {
  id: string;
  label: string;
  hint: string;
  icon: typeof Upload;
  panel?: "uploaders" | "coverage";
  to?: string;
  hash?: string;
};

const KANBAN_SHORTCUTS: KanbanShortcut[] = [
  { id: "uploaders", panel: "uploaders", label: "Quem está inserindo imagens", hint: "Uploads de imagens por usuário", icon: Upload },
  { id: "coverage", panel: "coverage", label: "Imagens dos produtos", hint: "Cobertura de imagens por marca", icon: BarChart3 },
  { id: "open-quotes", to: "/app/$slug/orders", label: "Orçamentos em aberto", hint: "Orçamentos e pedidos aguardando aprovação", icon: FileText },
  { id: "birthdays", to: "/app/$slug/customers", label: "Aniversariantes", hint: "Aniversariantes do dia nos cadastros", icon: Cake },
];

// Kanban padrão: apenas os dois cards iniciais. Os demais são opcionais e o
// usuário escolhe quais atalhos ligar (trocando ou acrescentando), com mínimo de 2.
const KANBAN_DEFAULT_IDS = ["uploaders", "coverage"];
const KANBAN_MIN_SHORTCUTS = 2;

function SearchPage() {
  const { slug } = useParams({ from: "/app/$slug/dashboard" });
  const navigate = useNavigate();

  const { currentCompanyId, profile, isOwner } = useAuth();
  const { allowed: canHideProducts } = usePermission(PERMISSIONS.HIDE_PRODUCTS);

  // Interruptor "Kanban" acima dos atalhos do painel. Ligado, mostra os atalhos
  // para as páginas do CRM; a preferência fica guardada no navegador.
  const [kanbanEnabled, setKanbanEnabled] = useState<boolean>(() => {
    // Ligado por padrão: os atalhos continuam visíveis como antes; só
    // deixam de aparecer quando o usuário desliga explicitamente o Kanban.
    try { return localStorage.getItem("uv:dashboard:kanban") !== "0"; } catch { return true; }
  });
  useEffect(() => {
    try { localStorage.setItem("uv:dashboard:kanban", kanbanEnabled ? "1" : "0"); } catch { /* preferência não persistida */ }
  }, [kanbanEnabled]);

  // Preferências do Kanban: modo (acrescentar os atalhos ao painel ou
  // substituir o título por eles), formato (compacto ou cartões) e quantidade
  // de atalhos (mínimo 2). Tudo fica guardado no navegador.
  const [kanbanMode, setKanbanMode] = useState<"add" | "replace">(() => {
    try { return localStorage.getItem("uv:dashboard:kanban:mode") === "replace" ? "replace" : "add"; } catch { return "add"; }
  });
  const [kanbanStyle, setKanbanStyle] = useState<"compact" | "cards">(() => {
    try { return localStorage.getItem("uv:dashboard:kanban:style") === "compact" ? "compact" : "cards"; } catch { return "cards"; }
  });
  // Atalhos escolhidos pelo usuário (por id). Sem preferência salva, vale o
  // Kanban padrão: "Quem está inserindo imagens" e "Imagens dos produtos".
  const [kanbanSelected, setKanbanSelected] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem("uv:dashboard:kanban:selected");
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter((id): id is string => typeof id === "string" && KANBAN_SHORTCUTS.some((s) => s.id === id));
          const ordered = KANBAN_SHORTCUTS.map((s) => s.id).filter((id) => valid.includes(id));
          if (ordered.length >= KANBAN_MIN_SHORTCUTS) return ordered;
        }
      }
    } catch { /* preferência não persistida */ }
    return [...KANBAN_DEFAULT_IDS];
  });
  const toggleShortcut = (id: string) => {
    setKanbanSelected((current) => {
      const allIds = KANBAN_SHORTCUTS.map((s) => s.id);
      if (current.includes(id)) {
        // Não deixa cair abaixo do mínimo de atalhos.
        if (current.length <= KANBAN_MIN_SHORTCUTS) return current;
        return current.filter((item) => item !== id);
      }
      return allIds.filter((item) => item === id || current.includes(item));
    });
  };
  useEffect(() => {
    try {
      localStorage.setItem("uv:dashboard:kanban:mode", kanbanMode);
      localStorage.setItem("uv:dashboard:kanban:style", kanbanStyle);
      localStorage.setItem("uv:dashboard:kanban:selected", JSON.stringify(kanbanSelected));
    } catch { /* preferência não persistida */ }
  }, [kanbanMode, kanbanStyle, kanbanSelected]);
  const visibleShortcuts = KANBAN_SHORTCUTS.filter((shortcut) => kanbanSelected.includes(shortcut.id));

  // Quadro do Kanban aberto em pop-up ("Quem está inserindo imagens" ou
  // "Imagens dos produtos"). Mostra o card sem sair do painel de busca.
  const [kanbanPanel, setKanbanPanel] = useState<"uploaders" | "coverage" | null>(null);
  const openShortcut = (shortcut: KanbanShortcut) => {
    if (shortcut.panel) {
      setKanbanPanel(shortcut.panel);
      return;
    }
    if (shortcut.to) navigate({ to: shortcut.to as never, params: { slug }, hash: shortcut.hash } as never);
  };

  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [results, setResults] = useState<Product[] | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [pendingLine, setPendingLine] = useState<CartLine | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [searchMode, setSearchMode] = useState<"brands" | "categories">("brands");
  const [searchFilter, setSearchFilter] = useState<SearchFilter>({ mode: "brands", value: null });
  const [brand, setBrand] = useState<string | null>(null);
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [brandOptions, setBrandOptions] = useState<string[]>([]);
  const [allBrands, setAllBrands] = useState<string[]>([]);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [categoryViewMode, setCategoryViewMode] = useState<"all" | "category">("all");
  const categories = useQuery(categoriesQuery(currentCompanyId ?? ""));

  // Descrição da escolha atual (marca ou categoria) exibida ao lado do ícone de filtro no mobile.
  const mobileSelectionLabel = useMemo(() => {
    if (searchMode === "brands") return selectedBrands[0] ?? null;
    const id = selectedCategoryIds[0];
    if (!id) return null;
    return (categories.data ?? []).find((category) => category.id === id)?.name ?? null;
  }, [categories.data, searchMode, selectedBrands, selectedCategoryIds]);

  const clearMobileSelection = () => {
    if (searchMode === "brands") {
      setSelectedBrands([]);
      setBrand(null);
      setSearchFilter({ mode: "brands", value: null });
    } else {
      setSelectedCategoryIds([]);
    }
  };

  const categoryAssignments = useQuery({
    queryKey: ["category-assignments", currentCompanyId],
    staleTime: DASHBOARD_QUERY_TTL_MS,
    queryFn: () => fetchAllRows<{ id: string; product_id: string; category_id: string }>(() =>
      supabase.from("product_category_assignments").select("id, product_id, category_id").eq("company_id", currentCompanyId ?? ""),
    ),
  });
  const categoryById = useMemo(() => new Map((categories.data ?? []).map((category) => [category.id, category])), [categories.data]);
  const effectiveCategoryIds = useMemo(() => {
    if (selectedCategoryIds.length === 0) return new Set<string>();
    const ids = new Set<string>(selectedCategoryIds);
    let changed = true;
    while (changed) {
      changed = false;
      for (const category of categories.data ?? []) {
        if (category.parent_id && ids.has(category.parent_id) && !ids.has(category.id)) {
          ids.add(category.id);
          changed = true;
        }
      }
    }
    return ids;
  }, [categories.data, searchMode, selectedCategoryIds]);
  const selectedProductIds = useMemo(() => {
    if (effectiveCategoryIds.size === 0) return [];
    return Array.from(new Set((categoryAssignments.data ?? [])
      .filter((assignment) => effectiveCategoryIds.has(assignment.category_id))
      .map((assignment) => assignment.product_id)));
  }, [categoryAssignments.data, effectiveCategoryIds]);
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

  const [categoryProducts, setCategoryProducts] = useState<string[]>([]);
  const [categoryRevision, setCategoryRevision] = useState(0);
  const [priceListOptions, setPriceListOptions] = useState<{ id: string; name: string; adjustment_type: string; adjustment_percent: number }[]>([]);
  const [customers, setCustomers] = useState<{ id: string; name: string; phone: string | null }[]>([]);
  const [storedViewMode, setViewMode] = useState<"grid" | "list">(() => {
    if (typeof window === "undefined") return "grid";
    return (localStorage.getItem("uv:dashboard:viewMode") as "grid" | "list") || "grid";
  });
  useEffect(() => {
    // O modo de visualização é apenas preferência local: se o navegador bloquear
    // o `localStorage` (modo privado, cota cheia), a escolha atual continua válida.
    try { localStorage.setItem("uv:dashboard:viewMode", storedViewMode); } catch { /* preferência não persistida */ }
  }, [storedViewMode]);
  const isMobile = useIsMobile();
  // A visualização escolhida pelo usuário é sempre respeitada, inclusive
  // em telas estreitas: o padrão de lista não deve voltar para a grade.
  const viewMode: "grid" | "list" = storedViewMode;

  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hidingBulk, setHidingBulk] = useState(false);
  const [deletingBulk, setDeletingBulk] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  // Dialogs for submenu actions
  const [sectionDialogOpen, setSectionDialogOpen] = useState(false);

  const [sectionName, setSectionName] = useState("");

  const [savingSection, setSavingSection] = useState(false);

  const [existingSections, setExistingSections] = useState<{id: string; title: string}[]>([]);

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

  const handleDirectLink = async () => {
    const rows = (results ?? []).filter((p) => selected.has(p.id));
    if (!rows.length) return;
    const skus = rows.map((p) => p.sku).filter(Boolean);
    const base = window.location.origin;
    const storeUrl = `${base}/store/${slug}?skus=${encodeURIComponent(skus.join(","))}`;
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
    // apenas da empresa autenticada para preservar o histórico sem bloquear
    // a exclusão (FKs NO ACTION) e evitar alterações entre tenants.
    for (const table of ["quote_items", "order_items", "product_demands"] as const) {
      const { error } = await (supabase.from(table) as any)
        .update({ product_id: null })
        .in("product_id", ids)
        .eq("company_id", currentCompanyId);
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

  const patchLoadedProducts = (rows: Array<Partial<Product> & { id: string }>) => {
    if (!rows.length) return;
    const changes = new Map(rows.map((row) => [row.id, row]));
    setResults((prev) => {
      if (!prev?.length) return prev;
      let changed = false;
      const next = prev.map((product) => {
        const change = changes.get(product.id);
        if (!change) return product;
        changed = true;
        return { ...product, ...change };
      });
      return changed ? next : prev;
    });
  };

  const productsRevision = useProductsRealtime(currentCompanyId, (payloads) => {
    if (payloads.length) clearDashboardPageCache();
    if (currentCompanyId) {
      const brandChanged = payloads.some((payload) => {
        const oldBrand = payload.old?.brand;
        const newBrand = payload.new?.brand;
        return typeof oldBrand === "string" || typeof newBrand === "string"
          ? oldBrand !== newBrand
          : false;
      });
      if (brandChanged) invalidateBrandCache(currentCompanyId);
    }

    const updates = payloads
      .filter((payload) => payload.eventType !== "DELETE" && payload.new?.id)
      .map((payload) => payload.new as Partial<Product> & { id: string });
    patchLoadedProducts(updates);
  });

  // hydrate filters from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(FILTERS_STORAGE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        setSearchFilter(restoreDashboardSearchFilter(p));
        if (p.priceList) setPriceList(p.priceList);
      }
    } catch { /* filtros locais indisponíveis: manter o padrão */ }
  }, []);

  // persist filters
  useEffect(() => {
    try {
      localStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify({ searchMode: searchFilter.mode, brand, priceList }));
    } catch { /* filtros locais indisponíveis */ }
  }, [searchFilter.mode, brand, priceList]);

  // debounce
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 500);
    return () => clearTimeout(t);
  }, [query]);

  // Carrega somente as marcas distintas da empresa atual.
  useEffect(() => {
    if (!currentCompanyId) return;
    let cancelled = false;
    getBrands(currentCompanyId)
      .then((brands) => {
        if (cancelled) return;
        setAllBrands(brands);
        setBrandOptions(brands);
      })
      .catch(() => {
        if (!cancelled) toast.error("Não foi possível carregar as marcas.");
      });
    return () => { cancelled = true; };
  }, [currentCompanyId]);

  // Somente o proprietário pode ler os parâmetros das listas de preços.
  useEffect(() => {
    if (!currentCompanyId || !isOwner) {
      setPriceListOptions([]);
      return;
    }
    let cancelled = false;
    supabase
      .from("price_lists")
      .select("id, name, is_default, adjustment_type, adjustment_percent")
      .eq("company_id", currentCompanyId)
      .order("is_default", { ascending: false })
      .order("name")
      .then(({ data, error }) => {
        if (error) {
          console.error("[dashboard] falha ao carregar as listas de preços:", error.message);
          return;
        }
        if (cancelled || !data) return;
        setPriceListOptions(data.map((d) => ({ id: d.id, name: d.name, adjustment_type: d.adjustment_type, adjustment_percent: Number(d.adjustment_percent) })));
      });
    return () => { cancelled = true; };
  }, [currentCompanyId, isOwner]);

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
      .then(({ data, error }) => {
        if (error) {
          console.error("[dashboard] falha ao carregar os clientes:", error.message);
          return;
        }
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
    setSearchFilter({ mode: "brands", value: null });
    setBrand(null);
    setSelectedBrands([]);
    setSelectedCategoryIds([]);
    setSelectedCategoryId(null);
    setSelectedLineId(null);
    setCategoryViewMode("all");
    setResults(null);
    setHasMore(false);
  };

  // "Limpar tudo": zera a busca digitada e todos os filtros escolhidos na barra
  // de ferramentas (lista de preços, estoque, ordenação, marcas e categorias).
  const resetFilters = () => {
    setQuery("");
    setDebounced("");
    setResults(null);
    setPriceList(null);
    setAvailability("available");
    setSortBy("sku_asc");
    setViewMode("grid");
    setSelectedBrands([]);
    setSelectedCategoryIds([]);
    setSelectedCategoryId(null);
    setBrand(null);
    setSearchMode("brands");
    setSearchFilter({ mode: "brands", value: null });
    setHasMore(false);
  };

  // Ao digitar: busca somente marcas distintas entre os produtos que correspondem ao termo.
  useEffect(() => {
    if (!currentCompanyId) return;
    const term = debounced;
    let cancelled = false;

    getBrands(currentCompanyId, term)
      .then((brands) => {
        if (cancelled) return;
        setBrandOptions(brands);
      })
      .catch(() => {
        if (!cancelled) setBrandOptions([]);
      });

    return () => { cancelled = true; };
  }, [debounced, currentCompanyId]);

  // Monta a consulta paginada (24 itens) usada pela busca e pelo "Carregar mais".
  const buildProductsQuery = (offset: number) => {
    let req = supabase
      .from("crm_categorized_products")
      .select("id, name, sku, brand, category, category_names, description, price, stock, image_url, image_thumbnail_url")
      .eq("company_id", currentCompanyId ?? "")
      .eq("hidden" as any, false);

    if (debounced) {
      const tokens = debounced.split(/\s+/).filter(Boolean);
      for (const t of tokens) {
        const safe = t.replace(/[,()]/g, " ");
        req = req.or(`name.ilike.%${safe}%,sku.ilike.%${safe}%,brand.ilike.%${safe}%,category.ilike.%${safe}%,category_names.ilike.%${safe}%,description.ilike.%${safe}%`);
      }
    }

    if (selectedBrands.length > 0) {
      const values = selectedBrands.map((value) => `"${value.replace(/"/g, "")}"`).join(",");
      req = req.or(`brand.in.(${values})`);
    }
    if (selectedProductIds.length > 0) {
      req = req.in("id", selectedProductIds);
    }
    if (availability === "available") {
      req = req.gt("stock", 0);
    }

    return req.order("sku").range(offset, offset + DASHBOARD_PAGE_SIZE - 1);
  };

  // Carrega a próxima página de resultados (24 itens) sem refazer a busca do zero.
  const loadMoreProducts = async () => {
    if (!currentCompanyId || loadingMore || !results) return;
    setLoadingMore(true);
    try {
      const { data, error } = await buildProductsQuery(results.length);
      if (error || !data) {
        setLoadingMore(false);
        return;
      }
      const more = data as Product[];
      setResults((prev) => [...(prev ?? []), ...more]);
      setHasMore(more.length === DASHBOARD_PAGE_SIZE);
    } catch {
      toast.error("Não foi possível carregar mais produtos.");
    } finally {
      setLoadingMore(false);
    }
  };

  // Busca principal: texto E marca selecionada
  useEffect(() => {
    if (!currentCompanyId) return;
    if (!debounced && selectedBrands.length === 0 && selectedCategoryIds.length === 0) {
      setResults(null);
      return;
    }
    let cancelled = false;

    // Cache de 5 min apenas para a busca sem filtro de categoria (que depende
    // de uma lista grande de ids e não cabe numa chave leve).
    const cacheKey = selectedCategoryIds.length === 0
      ? [currentCompanyId, debounced, [...selectedBrands].sort().join("|"), availability].join("\u0001")
      : null;
    if (cacheKey) {
      const cached = dashboardPageCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        setResults(cached.rows);
        setHasMore(cached.hasMore);
        setLoading(false);
        return;
      }
    }

    setLoading(true);
    
    (async () => {
      try {
        const { data, error } = await buildProductsQuery(0);

        if (cancelled) return;
        if (error || !data) { setResults([]); setHasMore(false); setLoading(false); return; }
        const rows = data as Product[];
        const more = rows.length === DASHBOARD_PAGE_SIZE;
        if (cacheKey) {
          dashboardPageCache.set(cacheKey, { rows, hasMore: more, expiresAt: Date.now() + DASHBOARD_QUERY_TTL_MS });
        }
        setResults(rows);
        setHasMore(more);
        setLoading(false);
      } catch {
        if (!cancelled) { setResults([]); setLoading(false); }
      }
    })();
    
    return () => { cancelled = true; };
  }, [debounced, selectedBrands, selectedCategoryIds, selectedProductIds, categoryRevision, availability, currentCompanyId, searchMode]);

  // Calcula produtos ordenados (derivado de results + sortBy + priceList)
  const sortedProducts = (() => {
    if (!results || results.length === 0) return null;
    const filteredResults = selectedCategoryIds.length === 0
      ? results
      : results.filter((product) => (categoryAssignments.data ?? []).some((assignment) => assignment.product_id === product.id && selectedCategoryIds.includes(assignment.category_id)));
    if (filteredResults.length === 0) return [];
    const selectedList = priceList ? priceListOptions.find((pl) => pl.id === priceList) : null;
    const adjusted = applyPriceListAdjustment(filteredResults, selectedList);
    return applySortToList(adjusted, sortBy);
  })();

  const hasActiveSearchOrFilters = Boolean(
    query.trim()
    || selectedBrands.length > 0
    || selectedCategoryIds.length > 0
    || priceList !== null
    || availability !== "available"
    || sortBy !== "sku_asc"
  );

  // "Selecionar tudo" alterna: se todos os itens visíveis já estiverem marcados, limpa; senão marca todos.
  const allVisibleSelected = !!sortedProducts && sortedProducts.length > 0 && sortedProducts.every((p) => selected.has(p.id));
  const toggleSelectAll = () => {
    if (!sortedProducts || sortedProducts.length === 0) return;
    if (allVisibleSelected) setSelected(new Set());
    else setSelected(new Set(sortedProducts.map((p) => p.id)));
  };

  return (
<div className="w-full min-w-0 px-2 pb-16 pt-14 sm:px-4">
      <div className="mx-auto grid w-full max-w-[1680px] grid-cols-1 items-start gap-4">
        {/* Barra de Busca Principal */}
        <div className="contents">
        <main className="min-w-0">
          <div className="mb-2 flex items-center justify-end gap-2 px-1 sm:px-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Kanban</span>
            <button
              type="button"
              role="switch"
              aria-checked={kanbanEnabled}
              aria-label={kanbanEnabled ? "Desativar Kanban" : "Ativar Kanban"}
              title={kanbanEnabled ? "Desativar Kanban" : "Ativar Kanban"}
              onClick={() => setKanbanEnabled((value) => !value)}
              className={cn(
                "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                kanbanEnabled ? "border-primary bg-primary" : "border-border bg-muted",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform",
                  kanbanEnabled ? "translate-x-6" : "translate-x-1",
                )}
              />
            </button>
            {kanbanEnabled && (
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-8 items-center gap-1 rounded-full border border-border bg-card px-2.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary focus-visible:ring-2 focus-visible:ring-primary/30"
                    aria-label="Configurar Kanban"
                    title="Configurar Kanban"
                  >
                    <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                    {kanbanStyle === "compact" ? "Compacto" : "Cartões"} · {visibleShortcuts.length}
                  </button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-64 rounded-2xl p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Kanban</p>
                  <div className="mt-2 space-y-3">
                    <div>
                      <p className="mb-1 text-xs font-medium text-foreground">Modo</p>
                      <div className="grid grid-cols-2 gap-1">
                        {[{ id: "add", label: "Acrescentar" }, { id: "replace", label: "Substituir" }].map((option) => (
                          <button
                            key={option.id}
                            type="button"
                            onClick={() => setKanbanMode(option.id as "add" | "replace")}
                            className={cn(
                              "rounded-lg border px-2 py-1.5 text-xs transition-colors",
                              kanbanMode === option.id
                                ? "border-primary bg-primary/10 font-semibold text-primary"
                                : "border-border text-muted-foreground hover:bg-muted/60",
                            )}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                      <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
                        {kanbanMode === "add"
                          ? "Atalhos acima do título e da busca."
                          : "Atalhos no lugar do título, sem tirar a busca da primeira tela."}
                      </p>
                    </div>
                    <div>
                      <p className="mb-1 text-xs font-medium text-foreground">Formato</p>
                      <div className="grid grid-cols-2 gap-1">
                        {[{ id: "compact", label: "Compacto" }, { id: "cards", label: "Cartões" }].map((option) => (
                          <button
                            key={option.id}
                            type="button"
                            onClick={() => setKanbanStyle(option.id as "compact" | "cards")}
                            className={cn(
                              "rounded-lg border px-2 py-1.5 text-xs transition-colors",
                              kanbanStyle === option.id
                                ? "border-primary bg-primary/10 font-semibold text-primary"
                                : "border-border text-muted-foreground hover:bg-muted/60",
                            )}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                      <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
                        {kanbanStyle === "compact"
                          ? "Uma linha de chips com rolagem lateral."
                          : "Cartões; no celular e tablet fica em uma linha com rolagem lateral."}
                      </p>
                    </div>
                    <div>
                      <p className="mb-1 text-xs font-medium text-foreground">Atalhos (mínimo {KANBAN_MIN_SHORTCUTS})</p>
                      <div className="space-y-1">
                        {KANBAN_SHORTCUTS.map((shortcut) => {
                          const active = kanbanSelected.includes(shortcut.id);
                          const Icon = shortcut.icon;
                          const lockedOn = active && kanbanSelected.length <= KANBAN_MIN_SHORTCUTS;
                          return (
                            <button
                              key={shortcut.id}
                              type="button"
                              aria-pressed={active}
                              disabled={lockedOn}
                              title={lockedOn ? `Mínimo de ${KANBAN_MIN_SHORTCUTS} atalhos` : undefined}
                              onClick={() => toggleShortcut(shortcut.id)}
                              className={cn(
                                "flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-xs transition-colors",
                                active
                                  ? "border-primary bg-primary/10 font-semibold text-primary"
                                  : "border-border text-muted-foreground hover:bg-muted/60",
                                lockedOn && "cursor-default opacity-80",
                              )}
                            >
                              <span
                                className={cn(
                                  "grid h-4 w-4 shrink-0 place-items-center rounded border",
                                  active ? "border-primary bg-primary text-primary-foreground" : "border-border",
                                )}
                              >
                                {active && <Check className="h-3 w-3" aria-hidden="true" />}
                              </span>
                              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span className="min-w-0 truncate">{shortcut.label}</span>
                            </button>
                          );
                        })}
                      </div>
                      <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
                        Desligue um atalho e ligue outro para trocar; ligue mais para acrescentar. Mínimo de {KANBAN_MIN_SHORTCUTS}.
                      </p>
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
            )}
          </div>
          {kanbanEnabled && (
            <nav
              aria-label="Atalhos do Kanban"
              className={cn(
                "mb-3 md:mb-6",
                kanbanStyle === "cards"
                  ? "flex gap-2 overflow-x-auto pb-1 md:grid md:grid-cols-3 md:overflow-visible md:pb-0"
                  : "flex gap-2 overflow-x-auto pb-1",
              )}
            >
              {visibleShortcuts.map((shortcut) => {
                const Icon = shortcut.icon;
                if (kanbanStyle === "compact") {
                  return (
                    <button
                      key={shortcut.id}
                      type="button"
                      onClick={() => openShortcut(shortcut)}
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-border/60 bg-card/70 pl-2 pr-3 text-xs font-semibold text-foreground shadow-sm backdrop-blur transition-colors hover:border-primary/40 hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-primary/30"
                    >
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      {shortcut.label}
                    </button>
                  );
                }
                return (
                  <button
                    key={shortcut.id}
                    type="button"
                    onClick={() => openShortcut(shortcut)}
                    className="flex min-w-[10.5rem] shrink-0 items-center gap-3 rounded-2xl border border-border/60 bg-card/70 p-3 text-left shadow-sm backdrop-blur transition-colors hover:border-primary/40 hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-primary/30 md:min-w-0"
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-foreground">{shortcut.label}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">{shortcut.hint}</span>
                    </span>
                  </button>
                );
              })}
            </nav>
          )}
          {!(kanbanEnabled && kanbanMode === "replace") && (
            <h1 className="mb-8 w-full text-center text-lg font-bold text-foreground sm:text-2xl">
              O que vamos procurar{profile?.name?.split(" ")[0] ? `, ${profile.name.split(" ")[0]}` : ""}?
            </h1>
          )}
        <div className="grid items-start gap-3">
        <div className="min-w-0 space-y-2">
            <DashboardProductSearch query={query} products={results ?? []} loading={loading || query.trim() !== debounced} onChange={setQuery} onClear={clearSearch} onSelect={setQuery}             filter={
              <div className="flex shrink-0 items-center gap-1 xl:hidden">
                {mobileSelectionLabel && (
                  <span className="flex max-w-[9rem] items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 py-1 pl-2 pr-1 text-[10px] font-semibold text-emerald-700">
                    <span className="truncate">{mobileSelectionLabel}</span>
                    <button
                      type="button"
                      onClick={clearMobileSelection}
                      aria-label="Apagar escolha de filtro"
                      title="Apagar escolha"
                      className="grid h-4 w-4 shrink-0 place-items-center rounded-full text-[#64748B] outline-none transition hover:bg-[#E5E7EB] hover:text-destructive focus-visible:ring-2 focus-visible:ring-emerald-600/30"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </span>
                )}
                <Dialog open={mobileFilterOpen} onOpenChange={setMobileFilterOpen}>
                <DialogTrigger asChild>
                  <button
                    type="button"
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#F3F4F6] text-[#334155] outline-none transition hover:bg-[#E5E7EB] focus-visible:ring-2 focus-visible:ring-emerald-600/30"
                    aria-label="Abrir filtros"
                    title="Filtros"
                  >
                    <Filter className="h-4 w-4" aria-hidden="true" />
                  </button>
                </DialogTrigger>
                <DialogContent
                  className="max-h-[min(42rem,calc(100dvh-1rem))] w-[min(24rem,calc(100vw-1rem))] overflow-y-auto rounded-2xl border-[#E2E8F0] bg-white p-3 shadow-[0_24px_60px_rgba(15,23,42,0.16)] [&>button]:hidden"
                >
                  <div className="space-y-3">
                    <DashboardFilterSidebar
                      priceList={priceList}
                      onPriceListChange={setPriceList}
                      priceListOptions={priceListOptions}
                      availability={availability}
                      onAvailabilityChange={setAvailability}
                      sortBy={sortBy}
                      onSortByChange={setSortBy}
                      viewMode={viewMode}
                      onViewModeChange={setViewMode}
                      onReset={resetFilters}
                      searchMode={searchMode}
                      categories={categories.data ?? []}
                      assignments={categoryAssignments.data ?? []}
                      brands={brandOptions}
                      selectedBrands={selectedBrands}
                      selectedCategoryIds={selectedCategoryIds}
                      loading={categories.isPending || categoryAssignments.isPending}
                      onSearchModeChange={(mode) => { setSelected(new Set()); setSearchMode(mode); setSearchFilter({ mode: "brands", value: null }); setBrand(null); }}
                      onBrandsChange={(brands) => { setSelected(new Set()); setSelectedBrands(brands); setBrand(brands.length === 1 ? brands[0] : null); setSearchFilter({ mode: "brands", value: brands.length === 1 ? brands[0] : null }); }}
                      onCategoriesChange={(categoryIds) => { setSelected(new Set()); setSelectedCategoryIds(categoryIds); }}
                      onClose={() => setMobileFilterOpen(false)}
                    />
                  </div>
                  <DialogClose asChild>
                    <Button type="button" className="mt-3 w-full" variant="outline">
                      Concluir
                    </Button>
                  </DialogClose>
                </DialogContent>
                </Dialog>
              </div>
            }             tools={
            <>
              {/* Lista de preços: no mobile/tablet fica dentro do ícone de filtros,
                  acima do campo Visualização. Aqui só no desktop (>= xl). */}
              <div className="hidden xl:inline-flex">
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className={cn(
                      "relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-transparent p-0 transition-colors hover:bg-transparent hover:opacity-70 focus-visible:ring-2 focus-visible:ring-primary/30",
                      priceList ? "text-primary" : "text-muted-foreground",
                    )}
                    aria-label="Lista de preços"
                    title={priceList
                      ? `Lista de preços: ${priceListOptions.find((option) => option.id === priceList)?.name ?? "Padrão"}`
                      : "Lista de preços"}
                  >
                    <DollarSign className="h-5 w-5" aria-hidden="true" />
                    {priceList && (
                      <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
                    )}
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-60 rounded-2xl p-1.5">
                  <p className="px-2 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Lista de preços
                  </p>
                  {[{ id: "__none", name: "Padrão" }, ...priceListOptions].map((option) => {
                    const active = (priceList ?? "__none") === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => setPriceList(option.id === "__none" ? null : option.id)}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-sm transition",
                          active
                            ? "bg-primary/10 font-semibold text-primary"
                            : "text-[#334155] hover:bg-[#F1F5F9]",
                        )}
                      >
                        <span className="min-w-0 truncate">{option.name}</span>
                        {active && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </PopoverContent>
              </Popover>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setHidePrice((value) => !value)}
                className={cn(
                  "grid h-9 w-9 shrink-0 place-items-center rounded-full bg-transparent p-0 transition-colors hover:bg-transparent hover:opacity-70 focus-visible:ring-2 focus-visible:ring-primary/30",
                  hidePrice ? "text-primary" : "text-muted-foreground",
                )}
                aria-label={hidePrice ? "Mostrar preços" : "Ocultar preços"}
                title={hidePrice ? "Mostrar preços" : "Ocultar preços"}
              >
                {hidePrice ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
              </Button>
            </>
} />

          </div>
        </div>

        <div className="mb-3 flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 px-1 sm:px-2">
          {/* Barra de ferramentas apenas no desktop (>= xl). No mobile/tablet os
              mesmos filtros ficam no ícone de filtro dentro da barra de busca. */}
          <div className="hidden w-full min-w-0 xl:block">
          <DashboardFilterBar
            priceList={priceList}
            onPriceListChange={setPriceList}
            priceListOptions={priceListOptions}
            availability={availability}
            onAvailabilityChange={setAvailability}
            sortBy={sortBy}
            onSortByChange={setSortBy}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            resultCount={sortedProducts?.length ?? 0}
            canReset={Boolean(query.trim() || priceList || availability !== "available" || sortBy !== "sku_asc" || viewMode !== "grid" || selectedBrands.length > 0 || selectedCategoryIds.length > 0)}
            searchMode={searchMode}
            categories={categories.data ?? []}
            assignments={categoryAssignments.data ?? []}
            brands={brandOptions}
            selectedBrands={selectedBrands}
            selectedCategoryIds={selectedCategoryIds}
            loading={categories.isPending || categoryAssignments.isPending}
            onSearchModeChange={(mode) => { setSelected(new Set()); setSearchMode(mode); setSearchFilter({ mode: "brands", value: null }); setBrand(null); }}
            onBrandsChange={(brands) => { setSelected(new Set()); setSelectedBrands(brands); setBrand(brands.length === 1 ? brands[0] : null); setSearchFilter({ mode: "brands", value: brands.length === 1 ? brands[0] : null }); }}
            onCategoriesChange={(categoryIds) => { setSelected(new Set()); setSelectedCategoryIds(categoryIds); }}
          />
          </div>
          {hasActiveSearchOrFilters && (
          <div className="ml-auto flex flex-wrap items-center justify-end gap-x-2 gap-y-1.5">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <ShareButton
                products={sortedProducts ?? []}
                companyId={currentCompanyId}
                hidePrice={hidePrice}
                priceListId={priceList}
                priceListOptions={priceListOptions}
                slug={slug}
                viewMode={viewMode}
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
                className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium transition hover:bg-black/5 sm:px-3 sm:py-1.5"
              >
                {selectMode && selected.size > 0 ? (
                  <>
                    <X className="h-3 w-3 text-destructive sm:h-3.5 sm:w-3.5" />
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
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E2E8F0] bg-white px-3 py-1 text-xs font-medium text-[#334155] transition hover:border-primary/40 hover:text-primary"
                >
                  {allVisibleSelected ? (
                    <>
                      <X className="h-3 w-3" />
                      Limpar seleção
                    </>
                  ) : (
                    <>
                      <CheckSquare className="h-3 w-3" />
                      Selecionar tudo ({sortedProducts?.length ?? 0})
                    </>
                  )}
                </button>
              )}
              {selectMode && (
                <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
                  {selected.size} selecionado(s)
                </span>
              )}
              {selectMode && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-700 bg-emerald-700 px-2 py-1 text-xs font-medium text-white transition hover:bg-emerald-800 sm:px-3 sm:py-1.5"
                      aria-label="Ações de seleção"
                    >
                      <MoreHorizontal className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="center" className="w-52">
                    {isOwner && <DropdownMenuItem disabled={selected.size === 0} onClick={() => setCategoryProducts(Array.from(selected))}><Tag className="mr-2 h-4 w-4" />Organizar categorias</DropdownMenuItem>}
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
          )}
        </div>
        </main>
        </div>

      <div className="mt-2 w-full min-w-0">
        {!sortedProducts ? null : loading ? (
          <ResultsSkeleton />
        ) : sortedProducts.length > 0 ? (
          <>
            <div className={cn(
              viewMode === "list"
                ? "flex flex-col divide-y divide-black/[0.07] sm:divide-border sm:overflow-hidden sm:rounded-xl sm:border sm:border-border sm:bg-card sm:shadow-none"
                : "dashboard-results-grid grid gap-2.5 sm:gap-3",
            )}>
              {sortedProducts.map((p) => (
                <div
                  key={p.id}
                  className={cn(
                    "relative group min-w-0",
                    /* Na grade o card é limitado à mesma largura do card da
                       vitrine (268px), para ficar idêntico ao da shoppe. */
                    viewMode === "grid" && "mx-auto w-full max-w-[268px]",
                  )}
                >
                  {selectMode && (
                    <button
                      type="button"
                      onClick={() => toggleSel(p.id)}
                      aria-label={selected.has(p.id) ? "Desmarcar" : "Selecionar"}
                      className={cn(
                        "absolute left-1.5 top-1.5 z-20 grid h-8 w-8 place-items-center rounded-xl border-2 bg-background/95 backdrop-blur transition-all sm:left-2 sm:top-2 sm:h-7 sm:w-7",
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
                        ? cn("relative overflow-hidden py-0 pl-0 pr-0 transition sm:px-3 sm:py-2 sm:overflow-visible", selectMode && "pl-11 sm:pl-11", isOwner && !selectMode && "sm:pr-11", selected.has(p.id) ? cn("bg-primary/5") : cn("hover:bg-black/[0.02] sm:hover:bg-muted/50"), selectMode && "cursor-pointer")
                        : cn("min-w-0", selectMode && "cursor-pointer", selected.has(p.id) && "rounded-2xl ring-2 ring-primary"),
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
            {hasMore && (
              <div className="mt-6 flex justify-center">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void loadMoreProducts()}
                  disabled={loadingMore}
                >
                  {loadingMore ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Carregando...
                    </>
                  ) : (
                    "Carregar mais"
                  )}
                </Button>
              </div>
            )}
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
          if (changed?.id) patchLoadedProducts([changed as Partial<Product> & { id: string }]);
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
          {isOwner && <Button size="sm" variant="outline" onClick={() => setCategoryProducts(Array.from(selected))}><Tag className="h-4 w-4" /><span className="hidden sm:inline">Categorias</span></Button>}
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

      {/* Kanban: card do atalho aberto em pop-up, sem sair do painel */}
      <Dialog open={kanbanPanel !== null} onOpenChange={(open) => { if (!open) setKanbanPanel(null); }}>
        <DialogContent className="max-h-[min(42rem,calc(100dvh-1rem))] w-[min(34rem,calc(100vw-1rem))] overflow-y-auto rounded-2xl p-3 sm:p-4">
          <DialogHeader className="sr-only">
            <DialogTitle>
              {kanbanPanel === "uploaders" ? "Quem está inserindo imagens" : "Imagens dos produtos"}
            </DialogTitle>
          </DialogHeader>
          {kanbanPanel === "uploaders" && <ImageUploadersPanel companyId={currentCompanyId ?? null} />}
          {kanbanPanel === "coverage" && (
            <ProductImageCoverage companyId={currentCompanyId ?? null} selectedBrand={null} revision={productsRevision} />
          )}
        </DialogContent>
      </Dialog>

      {currentCompanyId && categoryProducts.length > 0 && <ProductCategoryDialog companyId={currentCompanyId} productIds={categoryProducts} onClose={() => setCategoryProducts([])} onSaved={() => setCategoryRevision((revision) => revision + 1)} />}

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

function ShareButton({ products, companyId, hidePrice, priceListId, priceListOptions, slug, viewMode }: {
  products: Product[];
  companyId: string | null;
  hidePrice: boolean;
  priceListId: string | null;
  priceListOptions: { id: string; name: string; adjustment_type: string; adjustment_percent: number }[];
  slug: string;
  viewMode: "grid" | "list";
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
      /* O catálogo impresso segue a tela: mesma lista filtrada e na mesma
         ordem escolhida (Referência/Descrição/Marca/Preço) e, quando o
         usuário está no modo "Lista", a impressão usa o formato em lista
         (Ref/Produto/Marca/Qtd/Preço). Os preços já chegam ajustados pela
         lista de preços selecionada (é o que a grade exibe), por isso o
         PDF não aplica o percentual uma segunda vez. */
      const format: CatalogFormat = hidePrice ? "grid-no-price" : viewMode === "list" ? "list" : "grid";
      await generateCatalogPdf(products, format, {
        company,
        hidePrices: hidePrice,
        priceList: selectedPriceList,
        pricesAlreadyAdjusted: true,
      });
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
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-1.5 text-xs font-medium text-[#64748B] transition hover:bg-[#F1F5F9] hover:text-[#1E293B]"
      disabled={busy}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <File className="h-3.5 w-3.5" />}
      Catálogo
    </button>
  );
}
