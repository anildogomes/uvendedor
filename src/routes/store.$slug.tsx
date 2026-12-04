import { createFileRoute, notFound } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Search, Loader2, ShoppingCart, Trash2, Minus, Plus, ChevronLeft, ChevronRight, EyeOff, Eye, X, SlidersHorizontal, LayoutGrid, List, Wrench } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useProductsRealtime } from "@/hooks/use-products-realtime";
import { ProductCard } from "@/components/product-card";
import { ImageLightbox } from "@/components/image-lightbox";
import { storeCart, type CartLine } from "@/lib/cart-storage";
import { submitStoreOrder } from "@/lib/store-order.functions";
import { StoreFilterPanel } from "@/components/store-filter-panel";
import { buildSearchOrFilter } from "@/lib/store-search-query";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger, SheetFooter } from "@/components/ui/sheet";
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import type { StoreProduct } from "@/lib/store-pagination";
import { cn } from "@/lib/utils";



const BRL = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function normalizeBrandName(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}

export const Route = createFileRoute("/store/$slug")({
  loader: async ({ params, location }) => {
    const search = (location?.search ?? {}) as Record<string, unknown>;
    const shareQuery = typeof search?.q === "string" ? search.q.trim() : "";
    const shareBrand = typeof search?.brand === "string" ? search.brand : "__all";
    const shareStock = search?.stock === "available" ? "available" : "all";
    const { data: companyRow } = await supabase
      .from("companies")
      .select("id, name, slug, logo_url, whatsapp_number, primary_color, accent_color, store_display_name, show_prices, store_default_stock_filter, store_enabled, store_maintenance_message, store_show_stock, store_show_brand_showcase, store_search_filter, og_image_url, og_title, og_description" as any)
      .eq("slug", params.slug)
      .maybeSingle();
    const company = companyRow as unknown as {
      id: string; name: string; slug: string;
      logo_url: string | null; whatsapp_number: string | null;
      primary_color: string | null; accent_color: string | null; store_display_name: string | null;
      show_prices: boolean | null;
      store_default_stock_filter: "all" | "available" | null; store_enabled?: boolean | null; store_maintenance_message?: string | null; store_show_stock?: boolean | null; store_show_brand_showcase?: boolean | null; store_search_filter?: string | null;
      og_image_url: string | null;
      og_title: string | null;
      og_description: string | null;
    } | null;
    if (!company) throw notFound();

    const { data: sectionRows } = await supabase
      .from("storefront_sections" as any)
      .select("id, title, product_ids, position")
      .eq("company_id", company.id)
      .order("position");
    const sections = ((sectionRows ?? []) as any[]) as { id: string; title: string; product_ids: string[]; position: number }[];

    // Carrega apenas os produtos referenciados nas seções (catálogo pode ter centenas de milhares)
    const ids = Array.from(new Set(sections.flatMap((s) => s.product_ids ?? [])));
    const featured: StoreProduct[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const slice = ids.slice(i, i + 200);
      const { data } = await supabase
        .from("visible_products")
        .select("id, name, brand, category, description, price, stock, image_url, image_thumbnail_url, sku")
        .eq("company_id", company.id)
        .eq("hidden" as any, false)
        .in("id", slice);
      if (data) featured.push(...(data as StoreProduct[]));
    }

    // Carrega as marcas e as categorias (hierárquicas) cadastradas no CRM.
    const { data: facets, error: facetsError } = await supabase.rpc("company_catalog_facets", { _company: company.id });
    if (facetsError) console.error("[store] company_catalog_facets:", facetsError);
    const facetData = facets as { brands?: string[]; categories?: string[] } | null;
    const allBrands = (facetData?.brands ?? []).sort((a, b) => a.localeCompare(b));

    type CategoryFacetRow = { category_id: string; name: string; parent_id: string | null; path: string; position: number; product_count: number };
    let categoryRows: CategoryFacetRow[] = [];
    const { data: facetRows, error: categoriesError } = await supabase.rpc("store_category_facets", { _company: company.id });
    if (categoriesError) console.error("[store] store_category_facets:", categoriesError);
    categoryRows = (facetRows ?? []) as CategoryFacetRow[];

    // Fallback 1: lê a tabela de categorias direto (quando a função ainda não
    // está aplicada no banco).
    if (!categoryRows.length) {
      const { data: directRows, error: directError } = await supabase
        .from("product_categories" as any)
        .select("id, name, parent_id, position")
        .eq("company_id", company.id)
        .eq("is_active", true)
        .order("position");
      if (directError) console.error("[store] product_categories:", directError);
      categoryRows = ((directRows ?? []) as any[]).map((row) => ({
        category_id: row.id,
        name: row.name,
        parent_id: row.parent_id ?? null,
        path: row.name,
        position: row.position ?? 0,
        product_count: 0,
      }));
    }

    // Fallback 2: usa a categoria que o próprio produto tem gravada.
    const legacyCategories: string[] = [];
    if (!categoryRows.length) {
      const { data: legacyRows } = await supabase
        .from("visible_products")
        .select("category")
        .eq("company_id", company.id)
        .eq("hidden" as any, false)
        .not("category", "is", null)
        .limit(5000);
      for (const row of legacyRows ?? []) {
        const value = String((row as any).category ?? "").trim();
        if (value) legacyCategories.push(value);
      }
    }
    const legacyUnique = Array.from(new Set(legacyCategories)).sort((a, b) => a.localeCompare(b, "pt-BR"));

    const allCategories = [
      ...categoryRows.map((category) => ({
        id: category.category_id,
        label: category.path,
        parentId: category.parent_id,
      })),
      ...legacyUnique.map((name) => ({ id: `legacy:${name}`, label: name, parentId: null as string | null })),
    ];

    // Categorias/subcategorias do CRM com os produtos agrupados, para exibição na loja.
    type CategoryGroup = { id: string; title: string; path: string; parentId: string | null; products: StoreProduct[] };
    let categoryGroups: CategoryGroup[] = [];
    {
      const { data: assignmentRows, error: assignmentError } = await supabase
        .from("product_category_assignments" as any)
        .select("category_id, product_id")
        .eq("company_id", company.id);
      if (assignmentError) console.error("[store] product_category_assignments:", assignmentError);
      const assignments = (assignmentRows ?? []) as { category_id: string; product_id: string }[];

      const productIds = Array.from(new Set(assignments.map((a) => a.product_id)));
      const productsById = new Map<string, StoreProduct>();
      for (let i = 0; i < productIds.length; i += 200) {
        const slice = productIds.slice(i, i + 200);
        const { data } = await supabase
          .from("visible_products")
          .select("id, name, brand, category, description, price, stock, image_url, image_thumbnail_url, sku")
          .eq("company_id", company.id)
          .eq("hidden" as any, false)
          .in("id", slice);
        for (const row of (data ?? []) as StoreProduct[]) productsById.set(row.id, row);
      }

      const directByCategory = new Map<string, string[]>();
      for (const assignment of assignments) {
        directByCategory.set(assignment.category_id, [...(directByCategory.get(assignment.category_id) ?? []), assignment.product_id]);
      }

      const childrenByParent = new Map<string, string[]>();
      for (const category of categoryRows) {
        if (!category.parent_id) continue;
        childrenByParent.set(category.parent_id, [...(childrenByParent.get(category.parent_id) ?? []), category.category_id]);
      }

      const collect = (categoryId: string): string[] => {
        const ids = [...(directByCategory.get(categoryId) ?? [])];
        for (const child of childrenByParent.get(categoryId) ?? []) ids.push(...collect(child));
        return ids;
      };

      categoryGroups = categoryRows
        .map((category) => ({
          id: category.category_id,
          title: category.name,
          path: category.path,
          parentId: category.parent_id,
          products: Array.from(new Set(collect(category.category_id)))
            .map((productId) => productsById.get(productId))
            .filter((product): product is StoreProduct => !!product),
        }))
        .filter((group) => group.products.length > 0)
        .sort((a, b) => {
          if (!a.parentId && b.parentId) return -1;
          if (a.parentId && !b.parentId) return 1;
          return a.title.localeCompare(b.title, "pt-BR");
        });
    }

    // Carrega as marcas administradas no CRM e as logos associadas.
    const { data: logoRows } = await supabase
      .from("brand_logos")
      .select("brand_name, hidden_from_store")
      .eq("company_id", company.id)
      .order("brand_name");
    const hiddenBrandKeys: string[] = [];
    (logoRows as any ?? []).forEach((l: any) => {
      if (typeof l.brand_name !== "string") return;
      const key = normalizeBrandName(l.brand_name.trim().replace(/\s+/g, " "));
      if (!key) return;
      if (l.hidden_from_store === true) {
        hiddenBrandKeys.push(key);
      }
    });

    // Busca por texto se vier por parâmetro de URL (link compartilhado)
    let shareResults: StoreProduct[] | null = null;
    if (shareQuery || shareBrand !== "__all") {
      let req = supabase
        .from("visible_products")
        .select("id, name, brand, category, description, price, stock, image_url, image_thumbnail_url, sku")
        .eq("company_id", company.id)
        .eq("hidden" as any, false);
      if (shareQuery) {
        const tokens = shareQuery.split(/\s+/).filter(Boolean);
        // Tokens sanitizados: impede que o visitante injete cláusulas no filtro do banco.
        const orFilter = buildSearchOrFilter(tokens);
        if (orFilter) req = req.or(orFilter);
      }
      if (shareBrand !== "__all") req = req.eq("brand", shareBrand);
      if (shareStock === "available") req = req.gt("stock", 0);
      const { data } = await req;
      shareResults = (data as StoreProduct[]) ?? [];
    }

    return { company, featured, sections, allBrands, allCategories, categoryGroups, hiddenBrandKeys, shareQuery, shareBrand, shareStock, shareResults };
  },
  validateSearch: (search: Record<string, unknown>) => ({
    q: typeof search.q === "string" ? search.q : "",
    brand: typeof search.brand === "string" ? search.brand : "__all",
    stock: typeof search.stock === "string" ? search.stock : "all",
  }),
  head: ({ loaderData }) => {
    const ogImage = loaderData?.company.og_image_url || loaderData?.company.logo_url || undefined;
    const ogTitle = loaderData?.company.og_title || loaderData?.company.name || "Loja";
    const ogDesc = loaderData?.company.og_description || `Catálogo público de ${loaderData?.company.name}.`;
    const storeUrl = loaderData ? `https://uvendedor.com/${loaderData.company.slug}` : undefined;
    return {
      meta: [
        { title: `${ogTitle} — Uvendedor` },
        { name: "description", content: ogDesc },
        { property: "og:type", content: "website" },
        { property: "og:title", content: ogTitle },
        { property: "og:description", content: ogDesc },
        ...(ogImage ? [{ property: "og:image", content: ogImage }] : []),
        ...(ogImage ? [{ property: "og:image:secure_url", content: ogImage }] : []),
        ...(storeUrl ? [{ property: "og:url", content: storeUrl }] : []),
        { property: "og:site_name", content: "Uvendedor" },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: ogTitle },
        { name: "twitter:description", content: ogDesc },
        ...(ogImage ? [{ name: "twitter:image", content: ogImage }] : []),
      ],
    };
  },
  errorComponent: ({ error }) => (
    <div className="flex min-h-screen items-center justify-center text-muted-foreground">{error instanceof Error ? error.message : "Erro ao carregar a loja."}</div>
  ),
  notFoundComponent: () => (
    <div className="flex min-h-screen items-center justify-center text-muted-foreground">Loja não encontrada.</div>
  ),
  component: StoreGate,
});

function StoreGate() {
  const { company } = Route.useLoaderData() as { company: { name: string; store_display_name: string | null; logo_url: string | null; primary_color: string | null; store_enabled?: boolean | null; store_maintenance_message?: string | null } };
  if (company.store_enabled === false) {
    const name = company.store_display_name || company.name;
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-6 text-center">
        {company.logo_url && <img src={company.logo_url} alt={name} className="mb-6 h-16 w-16 rounded-xl object-cover" />}
        <Wrench className="mb-4 h-10 w-10 text-muted-foreground" aria-hidden />
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl" style={company.primary_color ? { color: company.primary_color } : undefined}>
          {name} está em manutenção
        </h1>
        <p className="mt-3 max-w-md text-muted-foreground">
          {company.store_maintenance_message?.trim() || "Estamos atualizando nossa loja para melhor atendê-lo. Voltamos em breve!"}
        </p>
      </div>
    );
  }
  return <StorePage />;
}

function StorePage() {
  const search = Route.useSearch();
  const loaderData = Route.useLoaderData() as {
    company: { id: string; name: string; slug: string; logo_url: string | null; whatsapp_number: string | null; primary_color: string | null; accent_color: string | null; store_display_name: string | null; show_prices: boolean | null; store_default_stock_filter: "all" | "available" | null; store_enabled?: boolean | null; store_maintenance_message?: string | null; store_show_stock?: boolean | null; store_show_brand_showcase?: boolean | null; store_search_filter?: string | null; og_image_url: string | null; og_title: string | null; og_description: string | null };
    featured: StoreProduct[];
    sections: { id: string; title: string; product_ids: string[]; position: number }[];
    allBrands: string[];
    allCategories: Array<{ id: string; label: string; parentId: string | null }>;
    categoryGroups: Array<{ id: string; title: string; path: string; parentId: string | null; products: StoreProduct[] }>;
    hiddenBrandKeys: string[];
    shareQuery: string;
    shareBrand: string;
    shareStock: string;
    shareResults: StoreProduct[] | null;
  };
  const { company, featured: initialFeatured, sections, allBrands, allCategories, categoryGroups, hiddenBrandKeys, shareQuery, shareBrand, shareStock, shareResults } = loaderData;
  const configuredFilterField: "brand" | "category" = company.store_search_filter === "category" ? "category" : "brand";
  const [filterField, setFilterField] = useState<"brand" | "category">(configuredFilterField);
  const filterLabel = filterField === "category" ? "Categorias" : "Marcas";
  const showStock = company.store_show_stock === true;
  const showPrice = company.show_prices !== false;
  const [featured, setFeatured] = useState<StoreProduct[]>(initialFeatured);
  useEffect(() => setFeatured(initialFeatured), [initialFeatured]);
  const [query, setQuery] = useState(shareQuery);
  const [debounced, setDebounced] = useState(shareQuery);
  const [results, setResults] = useState<StoreProduct[] | null>(shareResults ?? null);
  const [stockFilter, setStockFilter] = useState<"available" | "all">(
    shareStock === "available"
      ? "available"
      : company.store_default_stock_filter === "available"
        ? "available"
        : "all",
  );
  const [brand, setBrand] = useState<string>(shareBrand || "__all");
  const [hidePrice, setHidePrice] = useState(false);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [lightboxProduct, setLightboxProduct] = useState<StoreProduct | null>(null);
  const [sortBy, setSortBy] = useState<string>("sku_asc");
  const [isNarrow, setIsNarrow] = useState<boolean>(() => typeof window !== "undefined" && window.matchMedia("(max-width: 639px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const onChange = () => setIsNarrow(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const applyOrder = (req: any) => {
    switch (sortBy) {
      case "sku_asc": return req.order("sku", { ascending: true });
      case "sku_desc": return req.order("sku", { ascending: false });
      case "name_asc": return req.order("name", { ascending: true });
      case "name_desc": return req.order("name", { ascending: false });
      case "brand_asc": return req.order("brand", { ascending: true, nullsFirst: false });
      case "brand_desc": return req.order("brand", { ascending: false, nullsFirst: false });
      case "price_asc": return req.order("price", { ascending: true });
      case "price_desc": return req.order("price", { ascending: false });
      default: return req.order("sku", { ascending: true });
    }
  };

  const SORT_OPTIONS = [
    { value: "sku_asc", label: "Referência ↗" },
    { value: "sku_desc", label: "Referência ↘" },
    { value: "name_asc", label: "Descrição A-Z" },
    { value: "name_desc", label: "Descrição Z-A" },
    { value: "brand_asc", label: "Marca A-Z" },
    { value: "brand_desc", label: "Marca Z-A" },
    { value: "price_asc", label: "Menor valor" },
    { value: "price_desc", label: "Maior valor" },
  ];
  const brandLogosRequestRef = useRef(0);
  const [loading, setLoading] = useState(false);
  // brandOptions reflete apenas as marcas dos produtos que batem com a busca (ou todas se sem busca)
  const [brandOptions, setBrandOptions] = useState<string[]>(() => {
    const seed = new Set<string>(allBrands);
    initialFeatured.forEach((p) => { if (p.brand) seed.add(p.brand); });
    return Array.from(seed).sort((a, b) => a.localeCompare(b));
  });
  const [categoryOptions, setCategoryOptions] = useState<{ id: string; label: string; parentId: string | null }[]>(allCategories);
  const [hiddenFromStore, setHiddenFromStore] = useState<Set<string>>(() => new Set(hiddenBrandKeys ?? []));

  // Opções exibidas na coluna lateral de filtros da loja virtual.
  const filterOptions = filterField === "category"
    ? categoryOptions
    : brandOptions.map((name) => ({ id: name, label: name, parentId: null }));
  const selectOptions = filterField === "category"
    ? categoryOptions.map((c) => ({ id: c.id, label: c.label }))
    : brandOptions.map((name) => ({ id: name, label: name }));
  const selectedFacetLabel =
    brand === "__all" ? filterLabel : selectOptions.find((option) => option.id === brand)?.label ?? brand;

  const toggleFacet = (option: string) => {
    if (brand === option) {
      setBrand("__all");
      setQuery("");
      setDebounced("");
      setResults(null);
    } else {
      setBrand(option);
      setQuery("");
      setDebounced("");
    }
  };

  const resetFilters = () => {
    setBrand("__all");
    setQuery("");
    setDebounced("");
    setResults(null);
    setStockFilter("all");
    setSortBy("sku_asc");
    setViewMode("grid");
  };

  // Realtime multi-tenant: o filter company_id=eq.X garante que cada loja só
  // recebe eventos dos próprios produtos; RLS no Postgres reforça do lado do servidor.
  const productsTick = useProductsRealtime(company.id, (payloads) => {
    const updates = new Map(payloads.flatMap((payload) =>
      payload.eventType !== "DELETE" && payload.new?.id ? [[payload.new.id, payload.new] as const] : []));
    if (!updates.size) return;
    const patch = (list: StoreProduct[] | null) => list?.map((product) => {
      const row = updates.get(product.id);
      return row ? { ...product, ...row } as StoreProduct : product;
    }) ?? null;
    setFeatured((prev) => patch(prev) ?? prev);
    setResults((prev) => patch(prev));
  });

  useEffect(() => {
    const channel = supabase
      .channel(`store-brand-logos:${company.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "brand_logos",
          filter: `company_id=eq.${company.id}`,
        },
        () => {
          const requestId = ++brandLogosRequestRef.current;
          void supabase
            .from("brand_logos")
            .select("brand_name, hidden_from_store")
            .eq("company_id", company.id)
            .order("brand_name")
            .then(({ data, error }) => {
              if (requestId !== brandLogosRequestRef.current) return;
              if (error) {
                console.error("[StorePage] Erro ao sincronizar marcas ocultas:", error);
                return;
              }

              const nextHidden = new Set<string>();
              for (const row of data ?? []) {
                const r = row as any;
                if (typeof r.brand_name !== "string") continue;
                const key = normalizeBrandName(r.brand_name.trim().replace(/\s+/g, " "));
                if (!key) continue;
                if (r.hidden_from_store === true) {
                  nextHidden.add(key);
                }
              }
              setHiddenFromStore(nextHidden);
            });
        },
      )
      .subscribe();

    return () => {
      brandLogosRequestRef.current += 1;
      void supabase.removeChannel(channel);
    };
  }, [company.id]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const hasQuery = debounced.length > 0;
  const hasBrandFilter = brand !== "__all";

  // EFEITO 1: Filtra as opções de MARCA conforme o termo digitado
  useEffect(() => {
    if (!company.id) return;
    let cancelled = false;

    if (!debounced) {
      setBrandOptions(Array.from(new Set([...allBrands, ...(initialFeatured.map((p) => p.brand).filter((v): v is string => !!v))])).filter((name) => !hiddenFromStore.has(normalizeBrandName(name))).sort((a, b) => a.localeCompare(b)));
      setCategoryOptions(allCategories);
      return;
    }

    if (filterField === "category") {
      const needle = debounced.toLocaleLowerCase("pt-BR");
      setCategoryOptions(allCategories.filter((category) => category.label.toLocaleLowerCase("pt-BR").includes(needle)));
      return;
    }

    const tokens = debounced.split(/\s+/).filter(Boolean);
    let req = supabase
      .from("visible_products")
      .select(filterField)
      .eq("company_id", company.id)
      .eq("hidden" as any, false)
      .not(filterField, "is", null)
      .not(filterField, "eq", "");

    const orFilter = buildSearchOrFilter(tokens);
    if (orFilter) req = req.or(orFilter);

    void req.then(({ data }) => {
      if (cancelled) return;
      const brands = Array.from(new Set((data ?? []).map((r: any) => r[filterField]).filter((v): v is string => !!v))).sort((a, b) => a.localeCompare(b));
      setBrandOptions(brands);
    });

    return () => { cancelled = true; };
  }, [debounced, company.id, filterField, hiddenFromStore]);

  // EFEITO 2: Busca por texto E aplica filtro de marca
  useEffect(() => {
    if (!hasQuery) { setResults(null); return; }
    let cancelled = false;
    setLoading(true);
    const tokens = debounced.split(/\s+/).filter(Boolean);
    (async () => {
      let req = supabase
        .from("visible_products")
        .select("id, name, brand, category, description, price, stock, image_url, image_thumbnail_url, sku")
        .eq("company_id", company.id)
        .eq("hidden" as any, false);
      const orFilter = buildSearchOrFilter(tokens);
      if (orFilter) req = req.or(orFilter);
      if (stockFilter === "available") req = req.gt("stock", 0);
      if (brand !== "__all") {
        if (filterField === "category") {
          if (brand.startsWith("legacy:")) {
            req = req.eq("category", brand.slice("legacy:".length));
          } else {
            const { data: categoryProductIds, error: categoryIdsError } = await supabase.rpc("store_product_ids_by_category", {
              _company: company.id,
              _category: brand,
            });
            if (categoryIdsError) console.error("[store] store_product_ids_by_category:", categoryIdsError);
            const ids = (categoryProductIds ?? []).map((row: { product_id: string }) => row.product_id);
            if (!ids.length) {
              if (!cancelled) {
                setResults([]);
                setLoading(false);
              }
              return;
            }
            req = req.in("id", ids);
          }
        } else {
          req = req.eq("brand", brand);
        }
      }
      applyOrder(req);
      const { data } = await req;
      if (cancelled) return;
      const rows = (data as StoreProduct[]) ?? [];
      setResults(rows);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [debounced, stockFilter, brand, company.id, hasQuery, productsTick, sortBy]);

  // EFEITO 3: Busca por MARCA (so quando NAO ha busca por texto)
  useEffect(() => {
    if (brand === "__all") { setResults(null); return; }
    if (hasQuery) return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      let req = supabase
        .from("visible_products")
        .select("id, name, brand, category, description, price, stock, image_url, image_thumbnail_url, sku")
        .eq("company_id", company.id)
        .eq("hidden" as any, false);
      if (filterField !== "category") req = req.eq("brand", brand);
      if (stockFilter === "available") req = req.gt("stock", 0);
      if (filterField === "category") {
        if (brand.startsWith("legacy:")) {
          req = req.eq("category", brand.slice("legacy:".length));
        } else {
          const { data: categoryProductIds, error: categoryIdsError } = await supabase.rpc("store_product_ids_by_category", {
            _company: company.id,
            _category: brand,
          });
          if (categoryIdsError) console.error("[store] store_product_ids_by_category:", categoryIdsError);
          const ids = (categoryProductIds ?? []).map((row: { product_id: string }) => row.product_id);
          if (!ids.length) {
            if (!cancelled) {
              setResults([]);
              setLoading(false);
            }
            return;
          }
          req = req.in("id", ids);
        }
      } else {
        req = req.eq("brand", brand);
      }
      applyOrder(req);
      const { data } = await req;
      if (cancelled) return;
      const rows = (data as StoreProduct[]) ?? [];
      setResults(rows);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [hasQuery, stockFilter, brand, company.id, productsTick, sortBy, filterField]);

  const matchesFilters = (p: StoreProduct) => {
    if (stockFilter === "available" && Number(p.stock ?? 0) <= 0) return false;
    if (p.brand && hiddenFromStore.has(normalizeBrandName(p.brand))) return false;
    return true;
  };

  const effectiveShowPrice = showPrice && !hidePrice;

  const productById = useMemo(() => new Map(featured.map((p) => [p.id, p])), [featured]);

  const displayName = company.store_display_name || company.name;
  const primary = company.primary_color || undefined;
  const accent = company.accent_color || undefined;

  const handleClearBrand = () => {
    setBrand("__all");
    // results será limpo pelo efeito de busca por marca (brand="__all")
  };

  const renderCard = (p: StoreProduct) => (
    <ProductCard
      key={p.id}
      product={p}
      mode="cart"
      showStock={showStock}
      showPrice={effectiveShowPrice}
      onAdd={(qty) => {
        storeCart.add(company.slug, {
          product_id: p.id, name: p.name, sku: p.sku, price: Number(p.price), image_url: p.image_url, qty,
        });
        toast.success(`${qty}x ${p.name} adicionado ao carrinho`);
      }}
      onNotify={async (qty, contact) => {
        if (!contact) return;
        // Dedupe: mesma loja+produto+WhatsApp nos últimos 7 dias
        const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
        const { data: existing } = await supabase
          .from("product_demands")
          .select("id, status")
          .eq("company_id", company.id)
          .eq("product_id", p.id)
          .eq("requester_whatsapp", contact.whatsapp)
          .gte("created_at", since)
          .in("status", ["open", "in_progress"])
          .limit(1);
        if (existing && existing.length > 0) {
          toast.info("Você já solicitou aviso para este produto recentemente. Vamos te avisar assim que chegar!");
          return;
        }
        const { error } = await supabase.from("product_demands").insert({
          company_id: company.id,
          product_id: p.id,
          product_name: p.name,
          requested_qty: qty,
          source: "store",
          requester_name: contact.name,
          requester_whatsapp: contact.whatsapp,
          requester_contact: `${contact.name} — ${contact.whatsapp}`,
        });
        if (error) toast.error(error.message);
        else toast.success("Tudo certo! Avisaremos no seu WhatsApp assim que o produto estiver disponível.");
      }}
      onEdit={() => { if (p.image_url) setLightboxProduct(p); }}
    />
  );

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b" style={primary ? { backgroundColor: primary, color: "#fff" } : undefined}>
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:px-6 sm:py-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            {company.logo_url && <img src={company.logo_url} alt={displayName} className="h-12 w-12 shrink-0 rounded object-contain sm:h-16 sm:w-16" />}
            <h1 className="truncate text-lg font-bold sm:text-2xl">{displayName}</h1>
          </div>
          <CartButton slug={company.slug} accent={accent} />
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-2 pt-8 pb-16 sm:px-6">
        <div className="flex items-start gap-6">
          {/* Coluna lateral de filtros da loja virtual — mesmo layout/padrão do CRM */}
          <aside className="hidden w-64 shrink-0 lg:block">
            <div className="sticky top-6 space-y-4">
              <StoreFilterPanel
                mode={filterField}
                onModeChange={(next) => {
                  if (next === filterField) return;
                  setFilterField(next);
                  setBrand("__all");
                  setQuery("");
                  setDebounced("");
                  setResults(null);
                }}
                options={filterOptions}
                selected={brand === "__all" ? null : brand}
                onSelect={(option) => toggleFacet(option)}
                availability={stockFilter}
                onAvailabilityChange={(value) => setStockFilter(value)}
                sortBy={sortBy}
                onSortByChange={setSortBy}
                viewMode={viewMode}
                onViewModeChange={setViewMode}
                onReset={resetFilters}
              />
            </div>
          </aside>
          <div className="min-w-0 flex-1">
            <div className="flex flex-col items-center">
          <div className="w-full text-center">
            <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl" style={primary ? { color: primary } : undefined}>
              O que você procura?
            </h2>
            <p className="mt-3 text-base text-[#64748B]">
              Busque por descrição, referencia ou marca
            </p>
          </div>

          <div className="mt-6 w-full max-w-2xl px-2 sm:mt-8 sm:px-0">
            <label htmlFor="store-search" className="sr-only">Buscar produtos</label>
            <div className="space-y-2">
              <div role="search" className="group flex h-[60px] w-full min-w-0 flex-nowrap items-center gap-2 rounded-full border-[1.5px] border-black bg-white px-5 shadow-none transition-all focus-within:ring-1 focus-within:ring-black sm:gap-3">
                <div className="relative order-2 flex h-10 min-w-0 max-w-[8rem] shrink-0 items-center gap-1 text-sm text-black sm:max-w-[12rem] sm:text-base">
                <span className="truncate">{selectedFacetLabel}</span>
                <ChevronDown className="h-4 w-4 shrink-0 stroke-[1.5]" aria-hidden />
                <select
                  value={brand}
                  onChange={(e) => {
                    setBrand(e.target.value);
                    if (e.target.value === "__all") {
                      setQuery("");
                      setDebounced("");
                      setResults(null);
                    } else {
                      setQuery("");
                      setDebounced("");
                    }
                  }}
                  className="absolute inset-0 h-full w-full cursor-pointer appearance-none border-0 bg-transparent opacity-0 outline-none"
                  aria-label={`Filtrar por ${filterLabel.toLowerCase()}`}
                >
                  <option value="__all">{filterLabel}</option>
                  {selectOptions.map((option) => (
                    <option key={option.id} value={option.id}>{option.label}</option>
                  ))}
                </select>
                </div>
                <input
                  id="store-search"
                  autoFocus
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={brand && brand !== "__all" ? `Buscar em "${brand}"...` : "Buscar..."}
                  aria-label="Buscar produtos"
                  style={{ border: 0, boxShadow: "none", outline: "none", background: "transparent", minHeight: 0, borderRadius: 0, fontFamily: "Quicksand, Nunito, ui-sans-serif, system-ui, sans-serif" }}
                  className="order-1 h-full w-0 min-w-[60px] flex-1 basis-0 bg-transparent px-0 text-base font-normal text-black outline-none placeholder:text-black [&::-webkit-search-cancel-button]:hidden"
                />
                <div className="order-3 flex shrink-0 items-center gap-2 text-black sm:gap-3">
                  <button
                    type="button"
                    onClick={() => setFiltersOpen((open) => !open)}
                    aria-expanded={filtersOpen}
                    aria-controls="store-filters-content"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-0 bg-transparent text-black shadow-none outline-none ring-0 transition-opacity hover:opacity-70 focus-visible:border-0 focus-visible:outline-none focus-visible:ring-0"
                    aria-label="Filtros de visualizacao"
                  >
                    <SlidersHorizontal className="h-5 w-5 stroke-[1.5]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setHidePrice((v) => !v)}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-transparent text-xs transition-all ${
                      hidePrice
                        ? "bg-primary text-white"
                        : "bg-transparent text-black hover:opacity-70"
                    }`}
                    aria-label={hidePrice ? "Mostrar preços" : "Ocultar preços"}
                    title={hidePrice ? "Mostrar preços" : "Ocultar preços"}
                  >
                    {hidePrice ? <EyeOff className="h-5 w-5 stroke-[1.5]" /> : <Eye className="h-5 w-5 stroke-[1.5]" />}
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 max-[479px]:px-1 sm:gap-2">
                {brand !== "__all" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#EFF6FF] px-2 py-0.5 text-xs font-medium text-primary">
                    {selectedFacetLabel}
                    <button type="button" onClick={handleClearBrand} className="flex h-4 w-4 items-center justify-center rounded-full bg-[#DBEAFE] text-primary hover:bg-[#BFDBFE]">
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                )}
              </div>
            </div>

            {filtersOpen && (
              <section
                id="store-filters-content"
                aria-label="Filtros"
                className="mt-3 w-full overflow-hidden rounded-lg border border-black/10 bg-white"
              >
                <div className="flex flex-col divide-y divide-[#C6C6C8]/60">
                  <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2">
                    <span className="shrink-0 text-[15px] leading-5 text-[#1C1C1E]">Estoque</span>
                    <div className="flex items-center gap-1" role="group" aria-label="Estoque">
                      <button
                        type="button"
                        onClick={() => setStockFilter("available")}
                        aria-pressed={stockFilter === "available"}
                        className={cn(
                          "h-7 rounded-full px-3 text-[12px] font-semibold transition",
                          stockFilter === "available"
                            ? "bg-[#007AFF] text-white"
                            : "bg-[#EFEFF0] text-[#8E8E93] hover:bg-[#E5E5EA]",
                        )}
                      >
                        Disponíveis
                      </button>
                      <button
                        type="button"
                        onClick={() => setStockFilter("all")}
                        aria-pressed={stockFilter === "all"}
                        className={cn(
                          "h-7 rounded-full px-3 text-[12px] font-semibold transition",
                          stockFilter === "all"
                            ? "bg-[#007AFF] text-white"
                            : "bg-[#EFEFF0] text-[#8E8E93] hover:bg-[#E5E5EA]",
                        )}
                      >
                        Todos
                      </button>
                    </div>
                  </div>

                  <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2">
                    <span className="shrink-0 text-[15px] leading-5 text-[#1C1C1E]">Visualização</span>
                    <div className="flex items-center justify-end gap-1" role="group" aria-label="Visualização">
                      <button
                        type="button"
                        onClick={() => setViewMode("grid")}
                        aria-label="Visualização em grade"
                        aria-pressed={viewMode === "grid"}
                        className={cn(
                          "grid h-7 w-7 place-items-center rounded-full transition",
                          viewMode === "grid"
                            ? "bg-[#007AFF] text-white"
                            : "bg-[#EFEFF0] text-[#8E8E93] active:bg-[#E5E5EA]",
                        )}
                      >
                        <LayoutGrid className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode("list")}
                        aria-label="Visualização em lista"
                        aria-pressed={viewMode === "list"}
                        className={cn(
                          "grid h-7 w-7 place-items-center rounded-full transition",
                          viewMode === "list"
                            ? "bg-[#007AFF] text-white"
                            : "bg-[#EFEFF0] text-[#8E8E93] active:bg-[#E5E5EA]",
                        )}
                      >
                        <List className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2">
                    <span className="shrink-0 text-[15px] leading-5 text-[#1C1C1E]">Ordenar por</span>
                    <div className="min-w-0 max-w-full flex-1 text-right">
                      <Select value={sortBy} onValueChange={setSortBy}>
                        <SelectTrigger
                          className="h-auto w-full max-w-full justify-end gap-1 border-0 bg-transparent px-0 py-0 text-[15px] font-normal leading-5 text-[#007AFF] shadow-none outline-none transition hover:bg-transparent hover:text-[#007AFF] focus:ring-0 [&>svg]:h-4 [&>svg]:w-4 [&>svg]:shrink-0 [&>svg]:text-[#C7C7CC]"
                        >
                          <SelectValue className="truncate text-right" />
                        </SelectTrigger>
                        <SelectContent>
                          {SORT_OPTIONS.map((o) => (
                            <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>
              </section>
            )}
          </div>

          <div className="mt-10 w-full max-w-5xl">
            {(hasQuery || hasBrandFilter) ? (
              loading ? (
                <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Buscando...
                </p>
              ) : results && results.length > 0 ? (
                <>
                  <p className="mb-3 text-xs text-muted-foreground">
                    {results.length} {results.length === 1 ? "produto" : "produtos"}{hasBrandFilter && <span> — <button onClick={handleClearBrand} className="underline hover:text-foreground">{filterField === "category" ? "Categoria" : "Marca"}: {brand}</button></span>}
                  </p>
                  {viewMode === "list" && !isNarrow ? (
                    <div className="space-y-2">
                      {results.map((p) => (
                        <div key={p.id} className="flex gap-3 rounded-xl border bg-background p-3">
                          {p.image_url ? (
                            <button
                              type="button"
                              onClick={() => setLightboxProduct(p)}
                              aria-label={`Ampliar imagem de ${p.name}`}
                              className="h-20 w-20 shrink-0 cursor-zoom-in overflow-hidden rounded-lg"
                            >
                              <img src={(p as StoreProduct & { image_thumbnail_url?: string | null }).image_thumbnail_url || p.image_url} alt={p.name} loading="lazy" decoding="async" className="h-20 w-20 object-cover" />
                            </button>
                          ) : (
                            <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg bg-muted">
                              <span className="text-xs text-muted-foreground">Sem foto</span>
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">{p.name}</p>
                            {p.brand && <p className="text-xs text-muted-foreground">{p.brand}</p>}
                            <p className="text-xs text-muted-foreground">Ref: {p.sku || "-"}</p>
                          </div>
                          <div className="flex flex-col items-end justify-between">
                            {effectiveShowPrice && (
                              <p className="text-sm font-semibold">{BRL(Number(p.price))}</p>
                            )}
                            {showStock && p.stock != null && (
                              <p className={`text-xs ${Number(p.stock) > 0 ? "text-green-600" : "text-red-500"}`}>
                                {Number(p.stock) > 0 ? `${p.stock} un.` : "Esgotado"}
                              </p>
                            )}
                            <Button
                              size="sm"
                              className="mt-1"
                              onClick={() => {
                                storeCart.add(company.slug, {
                                  product_id: p.id, name: p.name, sku: p.sku, price: Number(p.price), image_url: p.image_url, qty: 1,
                                });
                                toast.success(`${p.name} adicionado ao carrinho`);
                              }}
                            >
                              Adicionar
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2 auto-rows-fr sm:grid-cols-[repeat(3,minmax(0,1fr))] sm:gap-3 lg:grid-cols-[repeat(4,minmax(0,1fr))]">
                      {results.map((p) => renderCard(p))}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-center text-sm text-muted-foreground">
                  Nenhum produto encontrado para "<span className="text-foreground">{debounced}</span>".
                </p>
              )
                          ) : (
                <div className="space-y-8 sm:space-y-10">
                  {sections.length === 0 ? (
                    <p className="text-center text-sm text-muted-foreground">Use a busca acima para encontrar produtos.</p>
                  ) : (
                    sections.map((sec) => {
                      const items = (sec.product_ids ?? [])
                        .map((id) => productById.get(id))
                        .filter((p): p is StoreProduct => !!p)
                        .filter(matchesFilters);
                      if (items.length === 0) return null;
                      return (
                        <ProductSection
                          key={sec.id}
                          title={sec.title}
                          primaryColor={primary}
                          items={items}
                          renderItem={renderCard}
                        />
                      );
                    })
                  )}
                </div>
              )}

              {categoryGroups.length > 0 && (
                <div className="space-y-8 sm:space-y-10">
                  {categoryGroups.map((group) => (
                    <ProductSection
                      key={`cat-${group.id}`}
                      title={group.parentId ? group.title : group.path}
                      primaryColor={primary}
                      items={group.products}
                      renderItem={renderCard}
                    />
                  ))}
                </div>
              )}
          </div>

            </div>
          </div>
        </div>
      </main>

      <ImageLightbox
        open={!!lightboxProduct}
        onOpenChange={(o) => { if (!o) setLightboxProduct(null); }}
        image={
          lightboxProduct?.image_url
            ? {
                src: lightboxProduct.image_url,
                alt: lightboxProduct.name,
                title: lightboxProduct.name,
                subtitle: [
                  lightboxProduct.sku && `Ref: ${lightboxProduct.sku}`,
                  lightboxProduct.brand,
                ]
                  .filter(Boolean)
                  .join(" · "),
              }
            : null
        }
      />
    </div>
  );
}

function ProductSection({
  title,
  primaryColor,
  items,
  renderItem,
}: {
  title: string;
  primaryColor?: string;
  items: StoreProduct[];
  renderItem: (product: StoreProduct) => ReactNode;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(items.length > 1);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const updateControls = () => {
      const maxScroll = viewport.scrollWidth - viewport.clientWidth;
      setCanGoBack(viewport.scrollLeft > 2);
      setCanGoForward(maxScroll > 2 && viewport.scrollLeft < maxScroll - 2);
    };

    const frame = requestAnimationFrame(updateControls);
    viewport.addEventListener("scroll", updateControls, { passive: true });
    const resizeObserver = new ResizeObserver(updateControls);
    resizeObserver.observe(viewport);
    if (viewport.firstElementChild) resizeObserver.observe(viewport.firstElementChild);

    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("scroll", updateControls);
      resizeObserver.disconnect();
    };
  }, [items.length]);

  const move = (direction: -1 | 1) => {
    const viewport = viewportRef.current;
    const firstCard = viewport?.querySelector<HTMLElement>("[data-product-rail-card]");
    if (!viewport || !firstCard) return;

    const styles = window.getComputedStyle(viewport);
    const gap = Number.parseFloat(styles.columnGap || styles.gap) || 0;
    const step = firstCard.getBoundingClientRect().width + gap;
    const maxScroll = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
    const tolerance = Math.min(4, step * 0.08);

    if (direction > 0 && viewport.scrollLeft >= maxScroll - tolerance) {
      viewport.scrollTo({ left: 0, behavior: "smooth" });
      return;
    }

    if (direction < 0 && viewport.scrollLeft <= tolerance) {
      viewport.scrollTo({ left: maxScroll, behavior: "smooth" });
      return;
    }

    viewport.scrollBy({ left: step * direction, behavior: "smooth" });
  };

  return (
    <section aria-label={title}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="min-w-0 truncate text-lg font-semibold sm:text-xl" style={primaryColor ? { color: primaryColor } : undefined}>
          {title}
        </h3>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
                          aria-label={`Ver produto anterior em ${title}`}
              className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-border bg-background text-muted-foreground transition hover:border-primary hover:text-foreground disabled:opacity-40 sm:h-8 sm:w-8"
              onClick={() => move(-1)}
              disabled={items.length <= 1}
            >
              <ChevronLeft className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </button>
            <button
              type="button"
              aria-label={`Ver próximo produto em ${title}`}
              className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-border bg-background text-muted-foreground transition hover:border-primary hover:text-foreground disabled:opacity-40 sm:h-8 sm:w-8"
              onClick={() => move(1)}
              disabled={items.length <= 1}
            >
              <ChevronRight className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </button>
        </div>
      </div>

      <div
        ref={viewportRef}
        role="region"
        aria-label={`Produtos de ${title}`}
        tabIndex={0}
        className="flex snap-x snap-mandatory gap-1.5 overflow-x-auto overscroll-x-contain pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:gap-2 sm:gap-3"
      >
        {items.map((product) => (
          <div
            key={product.id}
            data-product-rail-card="true"
            className="w-[44%] shrink-0 snap-start max-[375px]:w-[42%] min-[640px]:w-[38%] min-[768px]:w-[30%] min-[1024px]:w-[24%] min-[1280px]:w-[22%]"
          >
            {renderItem(product)}
          </div>
        ))}
      </div>
    </section>
  );
}

function CartButton({ slug, accent }: { slug: string; accent?: string }) {
  const [lines, setLines] = useState<CartLine[]>(() => storeCart.get(slug));
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [company, setCompany] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<{ open: boolean; number?: number | string }>({ open: false });
  const submit = useServerFn(submitStoreOrder);

  useEffect(() => {
    const refresh = () => setLines(storeCart.get(slug));
    window.addEventListener("uv:cart-changed", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("uv:cart-changed", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [slug]);

  const count = lines.reduce((s, l) => s + l.qty, 0);
  const total = lines.reduce((s, l) => s + l.qty * Number(l.price), 0);

  const handleSubmit = async () => {
    if (!name.trim()) { toast.error("Informe seu nome"); return; }
    if (lines.length === 0) { toast.error("Carrinho vazio"); return; }
    setSubmitting(true);
    try {
      const res = await submit({
        data: {
          slug,
          customer: { name: name.trim(), phone: phone.trim() || null, company: company.trim() || null, notes: notes.trim() || null },
          items: lines.map((l) => ({ product_id: l.product_id, name: l.name, sku: l.sku ?? null, price: Number(l.price), qty: l.qty })),
        },
      });
      toast.success(`Pedido #${res.number ?? ""} enviado!`);
      storeCart.clear(slug);
      setName(""); setPhone(""); setCompany(""); setNotes("");
      setOpen(false);
      setConfirmation({ open: true, number: res.number ?? undefined });
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao enviar pedido");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          className="relative inline-flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium"
          style={accent ? { backgroundColor: accent, color: "#fff" } : undefined}
          aria-label="Abrir carrinho"
        >
          <ShoppingCart className="h-4 w-4" />
          Carrinho
          {count > 0 && (
            <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1.5 text-xs font-semibold text-foreground">
              {count}
            </span>
          )}
        </button>
      </SheetTrigger>
      <SheetContent className="flex w-full flex-col gap-4 sm:max-w-md">
        <SheetHeader><SheetTitle>Seu carrinho</SheetTitle></SheetHeader>
        <div className="flex-1 overflow-y-auto">
          {lines.length === 0 ? (
            <p className="text-sm text-muted-foreground">Adicione produtos para começar.</p>
          ) : (
            <ul className="space-y-3">
              {lines.map((l) => (
                <li key={l.product_id} className="flex gap-3 rounded-lg border p-2">
                  {l.image_url ? (
                    <img src={l.image_url} alt={l.name} loading="lazy" decoding="async" className="h-14 w-14 rounded object-cover" />
                  ) : (
                    <div className="h-14 w-14 rounded bg-muted" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{l.name}</p>
                    <p className="text-xs text-muted-foreground">{BRL(Number(l.price))}</p>
                    <div className="mt-1 flex items-center gap-1">
                      <Button size="icon" variant="outline" className="h-7 w-7" onClick={() => storeCart.setQty(slug, l.product_id, l.qty - 1)}>
                        <Minus className="h-3 w-3" />
                      </Button>
                      <span className="w-8 text-center text-sm">{l.qty}</span>
                      <Button size="icon" variant="outline" className="h-7 w-7" onClick={() => storeCart.setQty(slug, l.product_id, l.qty + 1)}>
                        <Plus className="h-3 w-3" />
                      </Button>
                      <Button size="icon" variant="ghost" className="ml-auto h-7 w-7 text-destructive" onClick={() => storeCart.remove(slug, l.product_id)}>
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                  <div className="text-right text-sm font-semibold">{BRL(l.qty * Number(l.price))}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
        {lines.length > 0 && (
          <div className="space-y-3 border-t pt-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Total</span>
              <span className="text-lg font-semibold">{BRL(total)}</span>
            </div>
            <div className="space-y-2">
              <div>
                <Label htmlFor="cart-name">Nome *</Label>
                <Input id="cart-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Seu nome" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="cart-phone">Telefone</Label>
                  <Input id="cart-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(00) 00000-0000" />
                </div>
                <div>
                  <Label htmlFor="cart-company">Nome da empresa</Label>
                  <Input id="cart-company" value={company} onChange={(e) => setCompany(e.target.value)} placeholder="opcional" />
                </div>
              </div>
              <div>
                <Label htmlFor="cart-notes">Observações</Label>
                <Textarea id="cart-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="opcional" />
              </div>
            </div>
            <SheetFooter>
              <Button className="w-full" onClick={handleSubmit} disabled={submitting}>
                {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Concluir pedido
              </Button>
            </SheetFooter>
          </div>
        )}
      </SheetContent>
    </Sheet>
    <AlertDialog open={confirmation.open} onOpenChange={(o) => setConfirmation((c) => ({ ...c, open: o }))}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Pedido recebido com sucesso! 🎉</AlertDialogTitle>
          <AlertDialogDescription>
            {confirmation.number ? `Seu pedido #${confirmation.number} foi registrado. ` : ""}
            Um de nossos consultores entrará em contato em breve para confirmar os detalhes e finalizar sua compra.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction>Entendi</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
