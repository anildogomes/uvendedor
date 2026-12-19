import { createFileRoute, notFound } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Search, Loader2, ChevronLeft, ChevronRight, EyeOff, Eye, X, LayoutGrid, List, Wrench, Filter, Lock, UserPlus, LogIn, DollarSign } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useProductsRealtime } from "@/hooks/use-products-realtime";
import { ProductCard } from "@/components/product-card";
import { ImageLightbox } from "@/components/image-lightbox";
import { useStoreCart } from "@/hooks/use-store-cart";
import { StoreCartButton } from "@/components/store-cart-button";
import { StoreCustomerIdentity } from "@/components/store-customer-identity";
import { StoreFilterPanel } from "@/components/store-filter-panel";
import { StoreCategoryBar } from "@/components/store-category-bar";
import { StorePriceAccessDialog } from "@/components/store-price-access-dialog";
import { StoreAuthDialog } from "@/components/store-auth-dialog";
import { StoreMembersOnlyDialog } from "@/components/store-members-only-dialog";
import {
  fetchMyLojistaVinculo,
  type LojistaVinculoStatus,
} from "@/lib/distribuidor-lojistas";
import { buildSearchOrFilter } from "@/lib/store-search-query";
import { initialStoreFacetMode, storeFacetLabel } from "@/lib/store-facet-selection";
import {
  loadStoreCatalogMeta,
  normalizeBrandName,
  type StoreCategoryOption,
  type StoreSection,
} from "@/lib/store-catalog";
import {
  fetchMyStoreAccess,
  fetchStoreProductPage,
  fetchStoreProductsByIds,
  readStorePriceVisibility,
  STORE_PAGE_SIZE,
  type StoreAccessStatus,
} from "@/lib/store-catalog-page";
import { isRestrictedStore, readStoreAccessMode } from "@/lib/store-access-mode";
import { isPrivateStore, readStoreType } from "@/lib/store-type";
import { storePriceAccessState, storePriceVisibility } from "@/lib/store-price-visibility";
import { PRICE_VISIBILITY_PRIVATE } from "@/lib/store-price-visibility-mode";
import { readStoreDataCache, writeStoreDataCache } from "@/lib/store-browser-cache";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import type { StoreProduct } from "@/lib/store-pagination";
import { cn } from "@/lib/utils";




export const Route = createFileRoute("/store/$slug")({
  loader: async ({ params, location }) => {
    const search = (location?.search ?? {}) as Record<string, unknown>;
    const shareQuery = typeof search?.q === "string" ? search.q.trim() : "";
    const shareBrand = typeof search?.brand === "string" ? search.brand : "__all";
    // Padrão fixo da loja virtual: sempre carrega com
    // estoque disponível (grade + referência A-Z), ignorando o parâmetro
    // `stock` da URL.
    const shareStock = "available";
    // Cache do navegador (10 min): os dados da loja (nome, logo, cores, modo
    // de acesso, tipo e visibilidade de preços) mudam pouco. Em visitas e
    // navegações seguintes a loja reaproveita o que já está guardado no
    // navegador em vez de repetir as consultas ao banco.
    const cachedStore = readStoreDataCache<{
      company: any;
      accessMode: string;
      storeType: string;
      priceVisibility: string;
    }>(params.slug);
    const cachedCompany = cachedStore?.company ?? null;
    const { data: companyRow } = cachedCompany
      ? { data: cachedCompany as any }
      : await supabase
          .from("companies")
          .select("id, name, slug, logo_url, whatsapp_number, primary_color, accent_color, store_display_name, show_prices, store_default_stock_filter, store_enabled, store_maintenance_message, store_show_stock, store_show_brand_showcase, store_search_filter, og_image_url, og_title, og_description" as any)
          .eq("slug", params.slug)
          .maybeSingle();
    const company = companyRow as unknown as {
      id: string; name: string; slug: string;
      logo_url: string | null; whatsapp_number: string | null;
      primary_color: string | null; accent_color: string | null; store_display_name: string | null;
      show_prices: boolean | null;
      store_default_stock_filter: "all" | "available" | null; store_enabled?: boolean | null; store_maintenance_message?: string | null; store_show_stock?: boolean | null; store_show_brand_showcase?: boolean | null; store_search_filter?: string | null; store_access_mode?: string | null; store_type?: string | null;
      og_image_url: string | null;
      og_title: string | null;
      og_description: string | null;
    } | null;
    if (!company) throw notFound();

    // Modo de acesso lido de forma TOLERANTE: se a migration
    // `20261208130000_store_access_mode.sql` ainda nao foi aplicada no banco
    // (a coluna `companies.store_access_mode` nao existe), a loja segue com
    // acesso livre em vez de quebrar a pagina.
    const access = cachedStore
      ? ({ mode: cachedStore.accessMode } as Awaited<ReturnType<typeof readStoreAccessMode>>)
      : await readStoreAccessMode(supabase, company.id);
    company.store_access_mode = access.mode;

    // Tipo da loja virtual (pública x privada), lido de forma tolerante:
    // se a migration ainda nao foi aplicada, a loja segue pública.
    const type = cachedStore
      ? ({ type: cachedStore.storeType } as Awaited<ReturnType<typeof readStoreType>>)
      : await readStoreType(supabase, company.id);
    company.store_type = type.type;

    // Modo de visibilidade dos preços da loja (tolerante à migration
    // ausente): 'publica' mostra o preço normalmente; 'privada' só o libera
    // para quem tem acesso aprovado (a máscara é aplicada NO BANCO).
    const priceVisibility = cachedStore
      ? (cachedStore.priceVisibility as Awaited<ReturnType<typeof readStorePriceVisibility>>)
      : await readStorePriceVisibility(supabase, company.id);
    const maskPrices = priceVisibility === PRICE_VISIBILITY_PRIVATE;

    // Guarda os dados da loja no navegador para as próximas visitas.
    if (!cachedStore) {
      writeStoreDataCache(params.slug, {
        company,
        accessMode: company.store_access_mode,
        storeType: company.store_type,
        priceVisibility,
      });
    }

    // Metadados da vitrine (seções, marcas, categorias, marcas ocultas).
    // Nenhum preço é lido aqui.
    const {
      sections,
      brands: allBrands,
      categories: allCategories,
      hiddenBrandKeys,
    } = await loadStoreCatalogMeta(supabase, company.id);

    // Produtos das seções/destaques: lidos pela RPC MASCARADA — o preço só
    // chega ao navegador quando o visitante tem acesso aprovado.
    const sectionIds = Array.from(new Set(sections.flatMap((s) => s.product_ids ?? [])));
    const featured = (await fetchStoreProductsByIds(supabase, company.id, sectionIds, {
      maskLegacyPrices: maskPrices,
    })) as StoreProduct[];

    // Catálogo geral da loja: TODOS os produtos publicados, lidos página a
    // página (paginação incremental no navegador — o catálogo pode ter
    // milhares de itens).
    const catalogPage = await fetchStoreProductPage(supabase, company.id, {
      limit: STORE_PAGE_SIZE,
      onlyStock: true,
      maskLegacyPrices: maskPrices,
    });
    const catalogProducts = catalogPage.products as StoreProduct[];
    const catalogTotal = catalogPage.total;

    // Busca por texto se vier por parâmetro de URL (link compartilhado)
    let shareResults: StoreProduct[] | null = null;
    let shareTotal: number | null = null;
    if (shareQuery || shareBrand !== "__all") {
      const shareIsLegacyCategory = shareBrand.startsWith("legacy:");
      const sharePage = await fetchStoreProductPage(supabase, company.id, {
        search: shareQuery || null,
        brand: shareBrand !== "__all" && !shareIsLegacyCategory ? shareBrand : null,
        category: shareIsLegacyCategory ? shareBrand.slice("legacy:".length) : null,
        limit: STORE_PAGE_SIZE,
        onlyStock: true,
        maskLegacyPrices: maskPrices,
      });
      shareResults = sharePage.products as StoreProduct[];
      shareTotal = sharePage.total;
    }

    return {
      company,
      featured,
      sections,
      allBrands,
      allCategories,
      hiddenBrandKeys,
      catalogProducts,
      catalogTotal,
      shareQuery,
      shareBrand,
      shareStock,
      shareResults,
      shareTotal,
      priceVisibility,
    };
  },
  validateSearch: (
    search: Record<string, unknown>,
  ): { q: string; brand: string; stock: string; produto?: string } => ({
    q: typeof search.q === "string" ? search.q : "",
    brand: typeof search.brand === "string" ? search.brand : "__all",
    stock: "available",
    // Produto que originou o pedido de preço: permite voltar ao MESMO
    // produto depois do login (retorno do OAuth / cadastro).
    produto: typeof search.produto === "string" ? search.produto : undefined,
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
    company: { id: string; name: string; slug: string; logo_url: string | null; whatsapp_number: string | null; primary_color: string | null; accent_color: string | null; store_display_name: string | null; show_prices: boolean | null; store_default_stock_filter: "all" | "available" | null; store_enabled?: boolean | null; store_maintenance_message?: string | null; store_show_stock?: boolean | null; store_show_brand_showcase?: boolean | null; store_search_filter?: string | null; store_access_mode?: string | null; store_type?: string | null; og_image_url: string | null; og_title: string | null; og_description: string | null };
    featured: StoreProduct[];
    sections: StoreSection[];
    allBrands: string[];
    allCategories: StoreCategoryOption[];
    hiddenBrandKeys: string[];
    catalogProducts: StoreProduct[];
    catalogTotal: number | null;
    shareQuery: string;
    shareBrand: string;
    shareStock: string;
    shareResults: StoreProduct[] | null;
    shareTotal: number | null;
    priceVisibility: string;
  };
  const {
    company,
    featured: initialFeatured,
    sections: initialSections,
    allBrands: initialBrands,
    allCategories: initialCategories,
    hiddenBrandKeys: initialHiddenBrandKeys,
    catalogProducts: initialCatalogProducts,
    catalogTotal: initialCatalogTotal,
    shareQuery,
    shareBrand,
    shareStock,
    shareResults,
    shareTotal,
    priceVisibility: initialPriceVisibility,
  } = loaderData;
  const [filterField, setFilterField] = useState<"brand" | "category">(() => initialStoreFacetMode(shareBrand));
  const filterLabel = filterField === "category" ? "Categorias" : "Marcas";
  const showStock = company.store_show_stock === true;
  const showPrice = company.show_prices !== false;
  const [featured, setFeatured] = useState<StoreProduct[]>(initialFeatured);
  useEffect(() => setFeatured(initialFeatured), [initialFeatured]);
  // Catálogo geral da loja (lista paginada de TODOS os produtos publicados).
  const [catalogProducts, setCatalogProducts] = useState<StoreProduct[]>(initialCatalogProducts ?? []);
  useEffect(() => setCatalogProducts(initialCatalogProducts ?? []), [initialCatalogProducts]);
  // Total de itens do catálogo (vem do banco em `total_count`).
  const [catalogTotal, setCatalogTotal] = useState<number | null>(initialCatalogTotal ?? null);
  // Modo de acesso da loja virtual: "public" (acesso livre) ou "approval"
  // (somente lojistas com vinculo aprovado). O SSR roda sem sessao, entao em
  // loja restrita o catalogo chega vazio e e recarregado no navegador.
  const restricted = isRestrictedStore(company.store_access_mode);
  // Loja PRIVADA (tipo "private"): o catalogo, as marcas e as categorias
  // continuam visiveis para todos; o que e bloqueado e o PRECO — no lugar
  // do preco o card mostra o botao "Ver preço" e o visitante e convidado a
  // entrar (ou criar conta). Apos o login, os precos aparecem.
  const privateStore = isPrivateStore(company.store_type);
  const [accessGranted, setAccessGranted] = useState<boolean | null>(
    restricted ? null : true,
  );
  // Acesso liberado de uma loja privada (lojista cadastrado na plataforma
  // ou equipe da distribuidora): e o que libera a exibicao do preco.
  const [privateAccess, setPrivateAccess] = useState<boolean | null>(
    privateStore ? null : true,
  );
  // O catalogo fica bloqueado apenas enquanto a loja for restrita
  // (modo 'approval') e o visitante nao tiver o acesso aprovado.
  const catalogBlocked = restricted && accessGranted !== true;
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [sections, setSections] = useState<StoreSection[]>(initialSections);
  const [allBrands, setAllBrands] = useState<string[]>(initialBrands);
  const [allCategories, setAllCategories] = useState<StoreCategoryOption[]>(initialCategories);
  const [query, setQuery] = useState(shareQuery);
  const [debounced, setDebounced] = useState(shareQuery);
  const [results, setResults] = useState<StoreProduct[] | null>(shareResults ?? null);
  // Total de itens do filtro ativo (busca/marca/categoria).
  const [resultsTotal, setResultsTotal] = useState<number | null>(shareTotal ?? null);
  // Modo de visibilidade dos preços da loja: 'publica' | 'privada'.
  const [priceVisibility, setPriceVisibility] = useState<string>(initialPriceVisibility);
  // Status do pedido de acesso do visitante autenticado nesta loja:
  // null (sem pedido) | 'pendente' | 'aprovado' | 'recusado' | 'bloqueado'.
  const [myAccess, setMyAccess] = useState<StoreAccessStatus | null>(null);
  // O visitante está com a sessão iniciada (logado) na plataforma?
  // `null` = ainda verificando; `false` = visitante anônimo.
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  // Modal "Acessar preços" (aberto ao clicar em "Ver preço" na loja com
  // PREÇOS privados — fluxo legado por CNPJ).
  const [priceAccessOpen, setPriceAccessOpen] = useState(false);
  // Produto que originou a abertura do modal (o login retorna a ele).
  const [priceAccessProduct, setPriceAccessProduct] = useState<StoreProduct | null>(null);
  // Alerta "conteúdo exclusivo para membros" exibido antes do modal de acesso
  // a preços quando o visitante ainda não tem vínculo aprovado na loja.
  const [membersOnlyDismissed, setMembersOnlyDismissed] = useState(false);
  useEffect(() => {
    if (!priceAccessOpen) setMembersOnlyDismissed(false);
  }, [priceAccessOpen]);
  const membersOnlyOpen =
    priceAccessOpen &&
    !membersOnlyDismissed &&
    myAccess !== "aprovado" &&
    myAccess !== "bloqueado";
  // Carregamento incremental ("Carregar mais").
  const [loadingMore, setLoadingMore] = useState(false);
  // Loja com PREÇOS privados (`visibilidade_precos = 'privada'`): o catálogo
  // continua visível para todos, mas o preço só chega ao navegador de quem
  // tem acesso aprovado (a máscara é aplicada no próprio banco).
  // Modal de AUTENTICAÇÃO white-label da loja virtual: o lojista NUNCA é
  // redirecionado para o /login institucional — o modal abre por cima da
  // própria página da loja (produto/categoria preservados).
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [authDialogTab, setAuthDialogTab] = useState<"signin" | "signup">("signin");
  /** Abre o card de acesso só na parte de CNPJ ("Cadastrar agora"). */
  const [authDialogSignupOnly, setAuthDialogSignupOnly] = useState(false);
  // Produto que originou a abertura do modal (usado no texto do modal).
  const [authDialogProduct, setAuthDialogProduct] = useState<StoreProduct | null>(null);
  // Status do vínculo do lojista com a distribuidora (`distribuidor_lojistas`):
  // null (sem vínculo) | 'pendente' | 'aprovado' | 'bloqueado'.
  const [vinculoStatus, setVinculoStatus] = useState<LojistaVinculoStatus | null>(null);
  const privatePrices = priceVisibility === PRICE_VISIBILITY_PRIVATE;
  // Vínculo do lojista com a distribuidora APROVADO — é o que libera o preço
  // da loja privada (a máscara é aplicada no banco; aqui só espelhamos o
  // estado para não exibir o campo de preço de quem não tem acesso).
  const vinculoApproved = vinculoStatus === "aprovado";
  // Situação de acesso exibida nos cards: na loja privada vale o vínculo
  // com a distribuidora; nas demais, o pedido de acesso legado.
  const effectiveAccess: StoreAccessStatus | null =
    vinculoStatus ?? (privateStore ? null : myAccess);
  // Loja em MODO PRIVADO: enquanto o visitante não estiver logado com o
  // acesso liberado, o card NÃO mostra o campo de quantidade nem o botão
  // de adicionar (esses aparecem apenas depois do login/aprovação).
  const purchaseLocked =
    (privatePrices && effectiveAccess !== "aprovado") ||
    (privateStore && privateAccess !== true && !vinculoApproved);
  // Padrão da loja ao carregar: estoque disponível (só muda se o link
  // compartilhado trouxer `stock=all`).
  const [stockFilter, setStockFilter] = useState<"available" | "all">(
    "available",
  );
  const [brand, setBrand] = useState<string>(shareBrand || "__all");
  const [hidePrice, setHidePrice] = useState(false);
  // Margem de vendas do lojista: percentual aplicado sobre o preco do
  // distribuidor para exibir o preco de revenda. Vale tanto na loja PRIVADA
  // quanto na loja PUBLICA (apos o login). Fica salva no navegador, por loja.
  const [marginPercent, setMarginPercent] = useState(0);
  const [marginEnabled, setMarginEnabled] = useState(false);
  const [marginDraft, setMarginDraft] = useState("0");
  const [marginDialogOpen, setMarginDialogOpen] = useState(false);
  const marginStorageKey = `uvendedor:store-margin:${company.id}`;
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(marginStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { percent?: number; enabled?: boolean };
      const pct = Number(parsed?.percent);
      if (Number.isFinite(pct) && pct > 0) {
        setMarginPercent(pct);
        setMarginDraft(String(pct));
        setMarginEnabled(parsed?.enabled !== false);
      }
    } catch {
      // Armazenamento indisponivel: segue sem margem salva.
    }
  }, [marginStorageKey]);
  // Preço protegido: preenchido pelo BACKEND (RPC SECURITY DEFINER) e apenas
  // quando existe sessão de lojista com vínculo aprovado na distribuidora.
  // O navegador nunca recebe o preço de tabela de outro lojista.
  const [protectedPrices, setProtectedPrices] = useState<Record<string, number>>({});
  // Incrementado quando o acesso do lojista muda (ex.: aprovação na
  // distribuidora) para recarregar os preços protegidos do BACKEND.
  const [priceRefreshKey, setPriceRefreshKey] = useState(0);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  // Estado da folha lateral de filtros (somente mobile): permite fechar o
  // painel pelo botão "Fechar" do rodapé do card de marcas/categorias.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [lightboxProduct, setLightboxProduct] = useState<StoreProduct | null>(null);
  const [sortBy, setSortBy] = useState<string>("sku_asc");
  // Pedido de permissão ao dono da loja (quando o preço ainda não foi
  // liberado para a conta do visitante).
  const [accessRequestOpen, setAccessRequestOpen] = useState(false);
  const [accessRequesting, setAccessRequesting] = useState(false);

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
  const [categoryOptions, setCategoryOptions] = useState<StoreCategoryOption[]>(allCategories);
  const [hiddenFromStore, setHiddenFromStore] = useState<Set<string>>(() => new Set(initialHiddenBrandKeys ?? []));

  // Loja com acesso restrito: o SSR roda sem sessao e, por isso, o catalogo
  // chega vazio. Quando o lojista tem o acesso liberado, o catalogo e
  // recarregado no navegador (com o JWT do lojista) — a filtragem continua
  // no banco (RPCs mascaradas).
  // Na loja privada o recarregamento acontece depois do login, para que o
  // preco (mascarado no SSR) volte a vir no catalogo.
  // Na loja com PRECOS privados, o catalogo e recarregado quando o acesso
  // do visitante e aprovado, para que o banco libere os precos.
  useEffect(() => {
    const catalogAllowed =
      (restricted && accessGranted === true) ||
      (!restricted && privateStore && (privateAccess === true || vinculoApproved)) ||
      (!restricted && !privateStore && privatePrices);
    if (!catalogAllowed) return;
    let cancelled = false;
    (async () => {
      setCatalogLoading(true);
      try {
        const meta = await loadStoreCatalogMeta(supabase, company.id);
        const sectionIds = Array.from(
          new Set(meta.sections.flatMap((s) => s.product_ids ?? [])),
        );
        const sectionProducts = await fetchStoreProductsByIds(supabase, company.id, sectionIds, {
          maskLegacyPrices: privatePrices,
        });
        const page = await fetchStoreProductPage(supabase, company.id, {
          limit: STORE_PAGE_SIZE,
          onlyStock: stockFilter === "available",
          maskLegacyPrices: privatePrices,
        });
        if (cancelled) return;
        setFeatured(sectionProducts as StoreProduct[]);
        setCatalogProducts(page.products as StoreProduct[]);
        setCatalogTotal(page.total);
        setSections(meta.sections);
        setAllBrands(meta.brands);
        setAllCategories(meta.categories);
        setHiddenFromStore(new Set(meta.hiddenBrandKeys));
      } catch (e) {
        console.error("[store] catálogo mascarado:", e);
      } finally {
        if (!cancelled) setCatalogLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [
    restricted,
    privateStore,
    privatePrices,
    accessGranted,
    privateAccess,
    vinculoApproved,
    myAccess,
    stockFilter,
    company.id,
  ]);

  // O card "Solicitar acesso" foi retirado da loja virtual: o estado de
  // acesso continua sendo resolvido direto no banco (RPCs), sem card na tela.
  //  - loja PRIVADA: basta ter conta na plataforma (cadastro de lojista) para
  //    liberar os PREÇOS (o catálogo continua visível para todos);
  //  - loja com acesso RESTRITO ('approval'): o acesso ao catálogo continua
  //    exigindo o vínculo aprovado pela distribuidora;
  //  - equipe da distribuidora: vê tudo.
  useEffect(() => {
    let cancelled = false;
    // `b2b_store_private_access_granted` só existe depois da migration
    // aplicada; o cliente gerado ainda não a conhece — por isso a chamada
    // é feita sem o tipado estrito.
    const rpcAny = supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>,
    ) => Promise<{ data: any; error: any }>;
    const resolveAccess = async () => {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        if (cancelled) return;
        if (!cancelled) setSignedIn(Boolean(sessionData?.session));
        if (!sessionData?.session) {
          setAccessGranted(restricted ? false : true);
          setPrivateAccess(privateStore ? false : true);
          setMyAccess(null);
          setVinculoStatus(null);
          return;
        }

        // Status do pedido de acesso na loja com preços privados
        // ('pendente' | 'aprovado' | 'recusado' | 'bloqueado' | null).
        const accessStatus = await fetchMyStoreAccess(supabase, company.id);
        if (!cancelled) setMyAccess(accessStatus);

        // Vínculo do lojista com a distribuidora (`distribuidor_lojistas`):
        // é o que libera o preço da LOJA PRIVADA. Tolerante: se a RPC ainda
        // não existe no banco, o estado fica neutro (sem liberar preço).
        const vinculo = await fetchMyLojistaVinculo(supabase, company.id);
        if (!cancelled) setVinculoStatus(vinculo);
        const { data: isMember } = await supabase.rpc("b2b_is_distributor_member", {
          p_company_id: company.id,
        });
        if (isMember === true) {
          setAccessGranted(true);
          setPrivateAccess(true);
          return;
        }
        if (privateStore) {
          // Garante o cadastro de lojista (idempotente) e consulta o acesso
          // ao PREÇO da loja privada.
          const { error: profileError } = await supabase.rpc("b2b_ensure_customer_profile");
          if (!profileError) {
            const { data: granted } = await rpcAny("b2b_store_private_access_granted", {
              p_company_id: company.id,
            });
            if (!cancelled && granted === true) {
              setPrivateAccess(true);
              setPriceRefreshKey((key) => key + 1);
            }
          }
        }
        if (restricted) {
          const { data } = await supabase.rpc("b2b_customer_access_state", {
            p_company_id: company.id,
          });
          const status = ((data ?? [])[0] as { status?: string } | undefined)?.status;
          if (!cancelled) setAccessGranted(status === "approved");
        } else {
          setAccessGranted(true);
        }
      } catch {
        // Falhou a consulta: mantém o estado seguro (nenhum preço liberado).
      }
    };
    void resolveAccess();
    const { data: sub } = supabase.auth.onAuthStateChange(() => {
      void resolveAccess();
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [company.id, privateStore, restricted]);

  // Modo de visibilidade dos preços: lido no navegador para refletir
  // qualquer mudança feita pelo gestor na personalização da loja.
  useEffect(() => {
    let cancelled = false;
    void readStorePriceVisibility(supabase, company.id).then((mode) => {
      if (!cancelled) setPriceVisibility(mode);
    });
    return () => { cancelled = true; };
  }, [company.id]);

  // Opções exibidas na coluna lateral de filtros da loja virtual.
  const filterOptions = filterField === "category"
    ? categoryOptions
    : brandOptions.map((name) => ({ id: name, label: name, parentId: null }));
  const selectedFacetLabel = storeFacetLabel(filterField, brand, allCategories);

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
    setStockFilter("available");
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
      if (!row) return product;
      // Na loja com PREÇOS privados (ou na loja PRIVADA) o preço não vem do
      // realtime: quem não tem acesso aprovado jamais recebe o valor (nem
      // pela lista em tempo real). O preço liberado é sempre o que o banco
      // devolve (catálogo mascarado / RPC de preços protegidos).
      if (privatePrices || privateStore) {
        const { price: _masked, ...rest } = row as any;
        return { ...product, ...rest } as StoreProduct;
      }
      return { ...product, ...row } as StoreProduct;
    }) ?? null;
    setFeatured((prev) => patch(prev) ?? prev);
    setResults((prev) => patch(prev));
  });

  // Login/logout na loja: invalida os preços protegidos para que o lojista
  // veja o preço assim que entrar (ou o perca assim que sair).
  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange(() => {
      setPriceRefreshKey((key) => key + 1);
    });
    return () => { sub.subscription.unsubscribe(); };
  }, []);

  // Preço protegido: consulta o BACKEND (RPC b2b_store_prices). A RPC exige
  // sessão autenticada com perfil de lojista e vínculo aprovado — um
  // visitante, um lojista pending/rejected/blocked ou um membro de outra
  // distribuidora recebem um erro e seguem sem preço protegido.
  // Em loja privada, basta o cadastro de lojista (conta na plataforma).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        if (!sessionData?.session) return;

        // Loja privada: garante o cadastro de lojista (idempotente) para que
        // o preço protegido seja liberado logo após o login.
        if (privateStore) {
          const { error: profileError } = await supabase.rpc("b2b_ensure_customer_profile");
          if (profileError) console.error("[store] b2b_ensure_customer_profile:", profileError);
        }

        const ids = Array.from(
          new Set([...featured.map((p) => p.id), ...(results ?? []).map((p) => p.id)]),
        );
        if (!ids.length) return;

        const { data, error } = await supabase.rpc("b2b_store_prices", {
          p_company_id: company.id,
          p_product_ids: ids,
        });
        if (cancelled || error || !data) return;

        const next: Record<string, number> = {};
        for (const row of data as any[]) {
          if (row?.product_id && row?.price != null) next[row.product_id] = Number(row.price);
        }
        setProtectedPrices(next);
      } catch {
        // Sem preço protegido disponível (visitante ou vínculo não aprovado).
      }
    })();
    return () => { cancelled = true; };
  }, [company.id, featured, results, priceRefreshKey, privateStore]);

  // As marcas ocultas já vêm dos metadados da vitrine (cache do navegador).
  // Não abrimos mais canal realtime na tabela administrativa `brand_logos`
  // nem lemos essa tabela a cada visita da loja: isso consumia egress e
  // conectava cada visitante ao painel administrativo.
  useEffect(() => {
    brandLogosRequestRef.current += 1;
    return;
  }, [company.id]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 500);
    return () => clearTimeout(t);
  }, [query]);

  const hasQuery = debounced.length > 0;
  const hasBrandFilter = brand !== "__all";

  // Filtros ativos traduzidos para a RPC mascarada do banco.
  const currentFilters = useCallback(() => {
    const isCategory = filterField === "category";
    const legacyCategory = brand.startsWith("legacy:");
    return {
      search: hasQuery ? debounced : null,
      brand: brand !== "__all" && !isCategory ? brand : null,
      category: brand !== "__all" && isCategory && legacyCategory
        ? brand.slice("legacy:".length)
        : null,
      categoryId: brand !== "__all" && isCategory && !legacyCategory ? brand : null,
      order: sortBy,
    };
  }, [hasQuery, debounced, brand, filterField, sortBy]);

  // EFEITO 1: Filtra as opções de MARCA conforme o termo digitado
  useEffect(() => {
    if (!company.id) return;
    let cancelled = false;

    if (!debounced) {
      setBrandOptions(Array.from(new Set([...allBrands, ...(featured.map((p) => p.brand).filter((v): v is string => !!v))])).filter((name) => !hiddenFromStore.has(normalizeBrandName(name))).sort((a, b) => a.localeCompare(b)));
      setCategoryOptions(allCategories);
      return;
    }

    if (filterField === "category") {
      const needle = debounced.toLocaleLowerCase("pt-BR");
      setCategoryOptions(allCategories.filter((category) => category.label.toLocaleLowerCase("pt-BR").includes(needle)));
      return;
    }

    // Marcas: filtra a lista de marcas já carregada da vitrine (facets) em
    // vez de varrer a view `store_catalog_public` inteira a cada tecla —
    // nada de baixar milhares de linhas só para montar as opções do filtro.
    const tokens = debounced.split(/\s+/).filter(Boolean);
    const want = tokens.map((t) => normalizeBrandName(t)).filter(Boolean);
    void Promise.resolve().then(() => {
      if (cancelled) return;
      const brands = Array.from(
        new Set(
          allBrands
            .filter((b) => !hiddenFromStore.has(normalizeBrandName(b)))
            .filter((b) => {
              if (!want.length) return true;
              const key = normalizeBrandName(b);
              return want.every((token) => key.includes(token));
            }),
        ),
      ).sort((a, b) => a.localeCompare(b, "pt-BR"));
      setBrandOptions(brands);
    });

    return () => { cancelled = true; };
  }, [debounced, company.id, filterField, hiddenFromStore, allBrands, allCategories, featured]);

  // EFEITO 2: Busca por texto, filtro de marca/categoria e ordenação.
  // Tudo acontece NO BANCO, pela RPC mascarada `obter_produtos_loja_pagina`:
  // o preço só vem para quem tem acesso aprovado e a paginação acontece
  // no servidor (nada de carregar o catálogo inteiro de uma vez).
  useEffect(() => {
    if (!hasQuery && !hasBrandFilter) {
      setResults(null);
      setResultsTotal(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    (async () => {
      const page = await fetchStoreProductPage(supabase, company.id, {
        ...currentFilters(),
        limit: STORE_PAGE_SIZE,
        onlyStock: stockFilter === "available",
        maskLegacyPrices: privatePrices,
      });
      if (cancelled) return;
      const pageProducts = page.products as StoreProduct[];
      // O banco filtra todas as palavras e ordena ANTES da paginação.
      // Não filtrar novamente: termos também podem casar nas categorias do CRM.
      setResults(pageProducts);
      setResultsTotal(page.total);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [debounced, stockFilter, brand, company.id, hasQuery, hasBrandFilter, productsTick, sortBy, filterField, privatePrices, currentFilters]);

  // Carrega mais resultados (paginação incremental da busca/filtro).
  const loadMoreResults = async () => {
    if (!results) return;
    setLoadingMore(true);
    try {
      const page = await fetchStoreProductPage(supabase, company.id, {
        ...currentFilters(),
        offset: results.length,
        limit: STORE_PAGE_SIZE,
        onlyStock: stockFilter === "available",
        maskLegacyPrices: privatePrices,
      });
      const more = page.products as StoreProduct[];
      setResults((prev) => {
        const merged = [...(prev ?? []), ...more];
        return merged;
      });
      if (page.total != null) setResultsTotal(page.total);
    } catch (e) {
      console.error("[store] obter_produtos_loja_pagina:", e);
    } finally {
      setLoadingMore(false);
    }
  };

  // Carrega mais itens do catálogo geral (paginação incremental).
  const loadMoreCatalog = async () => {
    setLoadingMore(true);
    try {
      const page = await fetchStoreProductPage(supabase, company.id, {
        offset: catalogProducts.length,
        limit: STORE_PAGE_SIZE,
        onlyStock: stockFilter === "available",
        maskLegacyPrices: privatePrices,
      });
      setCatalogProducts((prev) => [...prev, ...(page.products as StoreProduct[])]);
      if (page.total != null) setCatalogTotal(page.total);
    } catch (e) {
      console.error("[store] obter_produtos_loja_pagina:", e);
    } finally {
      setLoadingMore(false);
    }
  };

  const matchesFilters = (p: StoreProduct) => {
    if (stockFilter === "available" && Number(p.stock ?? 0) <= 0) return false;
    if (p.brand && hiddenFromStore.has(normalizeBrandName(p.brand))) return false;
    return true;
  };

  // Preço exibido do produto: o preço protegido (quando liberado) tem
  // precedência; senão vale o preço público da loja (null = sob consulta).
  // Na loja com PREÇOS privados, quem não tem acesso aprovado não tem
  // preço nenhum — nem no card, nem no carrinho.
  // Margem de vendas: na loja PUBLICA o icone "$" fica sempre disponivel
  // (sem exigir login, em qualquer dispositivo); na loja privada continua
  // aparecendo apos o login, como antes — o lojista aplica o percentual
  // sobre o preco do distribuidor e ve o preco de revenda.
  const isPublicStore = !privateStore && !privatePrices;
  const canUseMargin = isPublicStore || signedIn === true;
  const marginActive = canUseMargin && marginEnabled && marginPercent > 0;

  const persistMargin = (percent: number, enabled: boolean) => {
    setMarginPercent(percent);
    setMarginEnabled(enabled);
    try {
      window.localStorage.setItem(
        marginStorageKey,
        JSON.stringify({ percent, enabled }),
      );
    } catch {
      // Sem armazenamento: a margem vale so nesta sessao.
    }
  };

  const applyMargin = () => {
    const parsed = Number(marginDraft.replace(",", "."));
    const pct = Number.isFinite(parsed) ? Math.min(1000, Math.max(0, parsed)) : 0;
    persistMargin(pct, pct > 0);
    setMarginDraft(pct > 0 ? String(pct) : "0");
    setMarginDialogOpen(false);
    if (pct > 0) {
      toast.success(`Margem de ${pct}% aplicada aos preços.`);
    } else {
      toast.info("Margem removida — preço padrão do distribuidor.");
    }
  };

  // Preco PADRAO da distribuidora (sem a margem de lucro do lojista).
  // E o valor que vale no CARRINHO e no pedido: a margem e apenas uma
  // simulacao de revenda exibida na vitrine.
  const basePriceFor = (p: StoreProduct): number | null => {
    if (privatePrices && effectiveAccess !== "aprovado") return null;
    const base = protectedPrices[p.id] ?? (p.price == null ? null : Number(p.price));
    return base == null ? null : Number(base);
  };

  const priceFor = (p: StoreProduct): number | null => {
    const base = basePriceFor(p);
    if (base == null) return null;
    // Com a margem ativa, mostra o preco de revenda (ex.: 100 + 60% = 160).
    // Desligada, mostra o preco padrao do distribuidor.
    if (!marginActive) return base;
    return Math.round(base * (1 + marginPercent / 100) * 100) / 100;
  };

  // A loja pública (`visibilidade_precos = 'publica'`) mostra o preço
  // normalmente; na loja privada o preço só é liberado para quem tem
  // acesso APROVADO (o banco já devolve o preço mascarado — NULL — para
  // os demais, então nada de preço chega ao navegador sem autorização).
  const showPriceFor = (p: StoreProduct): boolean => {
    if (hidePrice) return false;
    if (privatePrices) {
      if (effectiveAccess !== "aprovado") return false;
      return p.price != null || protectedPrices[p.id] != null;
    }
    if (privateStore) {
      // Loja privada: o preço só é exibido se o BANCO o entregou (vínculo
      // aprovado) — nunca há preço "de tabela" no navegador.
      return p.price != null || protectedPrices[p.id] != null;
    }
    return storePriceVisibility({
      showPrices: showPrice,
      hiddenByVisitor: hidePrice,
      protectedPrice: protectedPrices[p.id],
      privateStore,
      privateAccess: privateAccess === true || vinculoApproved,
    }).showPrice;
  };

  // Estado do botão de preço da loja com preços privados:
  // "Ver preço" (sem acesso) | "Aguardando aprovação" (pendente) |
  // "Acesso não autorizado" (recusado/bloqueado) | null (preço visível).
  const priceAccessStateFor = (p: StoreProduct) =>
    hidePrice
      ? null
      : storePriceAccessState({
          priceVisible: showPriceFor(p),
          privatePrices,
          access: effectiveAccess,
        });

  // Preço bloqueado para este visitante: a distribuidora não publica preços
  // (`show_prices = false`), a loja é privada e ele ainda não entrou na
  // conta, ou ele ainda não tem o preço protegido.
  // Nesse caso o card oferece o botão "Ver preço" (login ou cadastro).
  const priceLockedFor = (p: StoreProduct): boolean =>
    !privatePrices &&
    storePriceVisibility({
      showPrices: showPrice,
      hiddenByVisitor: hidePrice,
      protectedPrice: protectedPrices[p.id],
      privateStore,
      privateAccess: privateAccess === true || vinculoApproved,
    }).priceLocked;

  // Retorno do login (Google ou e-mail/senha): o modal volta a abrir no
  // MESMO produto e a rolagem leva o visitante até ele.
  const deepLinkHandledRef = useRef<string | null>(null);
  useEffect(() => {
    const target = search.produto;
    if (!target || deepLinkHandledRef.current === target) return;
    const product =
      catalogProducts.find((p) => p.id === target) ??
      featured.find((p) => p.id === target) ??
      (results ?? []).find((p) => p.id === target);
    if (!product) return;
    deepLinkHandledRef.current = target;
    if (privateStore) {
      // Loja privada: o modal white-label abre por cima da página (o
      // visitante continua no produto compartilhado).
      setAuthDialogProduct(product);
      setAuthDialogTab("signin");
      setAuthDialogSignupOnly(false);
      setAuthDialogOpen(true);
      return;
    }
    setPriceAccessProduct(product);
    setPriceAccessOpen(true);
  }, [search.produto, catalogProducts, featured, results, privateStore]);

  // Rola a página até o produto que originou o acesso aos preços.
  useEffect(() => {
    const target = search.produto;
    if (!target) return;
    const anchor = document.querySelector(`[data-store-product="${target}"]`);
    anchor?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [search.produto, catalogProducts, results]);

  // Atualiza o status de acesso do visitante (usado após enviar o pedido).
  const refreshMyStoreAccess = async () => {
    const status = await fetchMyStoreAccess(supabase, company.id);
    setMyAccess(status);
  };

  // Abre o modal de autenticação white-label da loja (nunca navega para
  // o /login institucional: o lojista permanece na página da loja).
  const openAuthDialog = (tab: "signin" | "signup" = "signin", signupOnly = false) => {
    setAuthDialogTab(tab);
    setAuthDialogSignupOnly(signupOnly);
    setAuthDialogOpen(true);
  };

  // Pós-login aprovado: fecha o modal e REIDRATA os preços da vitrine atual,
  // sem tirar o lojista da página (nem da categoria/produto).
  const rehydratePrices = async () => {
    const [accessStatus, vinculo] = await Promise.all([
      fetchMyStoreAccess(supabase, company.id),
      fetchMyLojistaVinculo(supabase, company.id),
    ]);
    setMyAccess(accessStatus);
    setVinculoStatus(vinculo);
    setPriceRefreshKey((key) => key + 1);
  };

  // "Ver preço": na loja com preços privados, abre o modal "Acessar preços"
  // (conteúdo vem no próximo passo). Nas demais lojas, sem sessão → convite
  // para ENTRAR ou CRIAR CONTA (com retorno à loja). Com sessão → o preço é
  // buscado no BACKEND (RPC b2b_store_prices); o navegador nunca recebe o
  // preço de outro lojista.
  const revealPrice = async (p: StoreProduct) => {
    if (privateStore) {
      // Loja PRIVADA: o modal white-label de autenticação abre por cima da
      // própria página — nunca há redirecionamento para o /login.
      setAuthDialogProduct(p);
      openAuthDialog("signin");
      return;
    }
    if (privatePrices) {
      setPriceAccessProduct(p);
      setPriceAccessOpen(true);
      return;
    }
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData?.session) {
        // Loja virtual: o visitante NUNCA é redirecionado para o /login
        // institucional — o modal de autenticação white-label abre por cima
        // da própria página (produto/categoria preservados).
        openAuthDialog("signin");
        return;
      }
      // Loja privada: garante o cadastro de lojista (idempotente) para o
      // backend liberar o preço.
      if (privateStore) {
        const { error: profileError } = await supabase.rpc("b2b_ensure_customer_profile");
        if (profileError) console.error("[store] b2b_ensure_customer_profile:", profileError);
      }
      const { data, error } = await supabase.rpc("b2b_store_prices", {
        p_company_id: company.id,
        p_product_ids: [p.id],
      });
      const row = (data ?? [])[0] as { price?: number | null } | undefined;
      if (error || !row || row.price == null) {
        // Membro da distribuidora não tem perfil de lojista: a RPC recusa o
        // pedido — nesse caso o preço simplesmente não é publicado.
        if (error?.message?.toLowerCase().includes("perfil de lojista")) {
          toast.info("O preço não é publicado nesta loja virtual.", {
            description: "Use o painel da distribuidora para ver os valores.",
          });
          return;
        }
        setPriceRefreshKey((key) => key + 1);
        // O preço ainda não foi liberado: o visitante pode pedir a
        // PERMISSÃO ao dono da loja (o pedido é analisado por ele).
        setAccessRequestOpen(true);
        return;
      }
      setProtectedPrices((prev) => ({ ...prev, [p.id]: Number(row.price) }));
      toast.success("Preço liberado!");
    } catch {
      toast.error("Não foi possível consultar o preço agora.", {
        description: "Tente novamente em instantes.",
      });
    }
  };

  // Pedir permissão ao dono da loja: o pedido é registrado no BACKEND
  // (RPC b2b_request_distributor_access) e a liberação continua manual —
  // o preço só volta a aparecer depois que o dono aprova o acesso.
  const requestStoreAccess = async () => {
    setAccessRequesting(true);
    try {
      // Garante o cadastro de lojista (idempotente) antes do pedido.
      const { error: profileError } = await supabase.rpc("b2b_ensure_customer_profile");
      if (profileError) console.error("[store] b2b_ensure_customer_profile:", profileError);
      const { error: requestError } = await supabase.rpc("b2b_request_distributor_access", {
        p_company_id: company.id,
      });
      if (requestError) {
        toast.error(requestError.message);
        return;
      }
      setAccessRequestOpen(false);
      toast.success("Pedido enviado ao dono da loja", {
        description: `${company.store_display_name || company.name} vai analisar o seu pedido. Assim que o acesso for liberado, o preço aparece aqui.`,
      });
    } catch {
      toast.error("Não foi possível enviar o pedido agora.", {
        description: "Tente novamente em instantes.",
      });
    } finally {
      setAccessRequesting(false);
    }
  };

  const productById = useMemo(() => {
    const map = new Map<string, StoreProduct>();
    // Os produtos em destaque (referenciados pelas seções) têm prioridade;
    // o catálogo geral completa a vitrine quando as seções não trazem tudo.
    for (const p of catalogProducts) map.set(p.id, p);
    for (const p of featured) map.set(p.id, p);
    return map;
  }, [catalogProducts, featured]);

  // Itens visíveis de cada seção da vitrine (após os filtros da loja).
  const sectionEntries = sections
    .map((sec) => ({
      sec,
      items: (sec.product_ids ?? [])
        .map((id) => productById.get(id))
        .filter((p): p is StoreProduct => !!p)
        .filter(matchesFilters),
    }))
    .filter((entry) => entry.items.length > 0);

  // Catálogo geral da loja: TODOS os produtos publicados, independentemente
  // de a loja ser pública ou privada e de existirem ou não seções. É esta
  // lista que garante que a vitrine nunca fique vazia.
  const catalogItems = useMemo(
    () => catalogProducts.filter(matchesFilters),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalogProducts, stockFilter, hiddenFromStore],
  );

  // ETAPA 5 — Carrinho persistente: para o lojista autenticado com vínculo
  // aprovado, o carrinho vive no Supabase (um por distribuidora). Para o
  // visitante, permanece o carrinho local já existente.
  const cart = useStoreCart({ companyId: company.id, slug: company.slug });

  const displayName = company.store_display_name || company.name;
  const primary = company.primary_color || undefined;
  const accent = company.accent_color || undefined;

  const handleClearBrand = () => {
    setBrand("__all");
    // results será limpo pelo efeito de busca por marca (brand="__all")
  };

  const renderCard = (p: StoreProduct, layout: "grid" | "list" = "grid") => (
    <ProductCard
      key={p.id}
      /* O preço exibido é o PROTEGIDO quando liberado (lojista com vínculo
         aprovado); caso contrário, o preço público da loja — que vem NULL
         (mascarado pelo banco) quando a distribuidora não publica preços. */
      product={{ ...p, price: priceFor(p) }}
      mode="cart"
      layout={layout}
      showStock={showStock}
      showPrice={showPriceFor(p)}
      priceLocked={priceLockedFor(p)}
      priceAccessState={priceAccessStateFor(p)}
      purchaseLocked={purchaseLocked}
      onRevealPrice={() => void revealPrice(p)}
      anchorId={p.id}
      onAdd={(qty) => {
        void cart
          .add(
            { id: p.id, name: p.name, sku: p.sku, image_url: p.image_url, image_thumbnail_url: p.image_thumbnail_url, price: basePriceFor(p) },
            qty,
          )
          .then((ok) => {
            if (ok) toast.success(`${qty}x ${p.name} adicionado ao carrinho`);
          });
      }}
      onNotify={async (qty, contact) => {
        if (!contact) return;
        // Dedupe no BACKEND: mesma loja+produto+WhatsApp nos últimos 7 dias.
        // O visitante não lê product_demands (só o RPC responde "já existe?").
        const { data: hasRecent, error: dedupeError } = await supabase.rpc("b2b_has_recent_demand", {
          p_company_id: company.id,
          p_product_id: p.id,
          p_contact: contact.whatsapp,
          p_days: 7,
        });
        if (dedupeError) console.error("[store] b2b_has_recent_demand:", dedupeError);
        if (hasRecent === true) {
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
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-4 sm:px-6 sm:py-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            {company.logo_url && <img src={company.logo_url} alt={displayName} className="h-12 w-12 shrink-0 rounded object-contain sm:h-16 sm:w-16" />}
            <h1 className="truncate text-lg font-bold sm:text-2xl">{displayName}</h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {/* Loja em modo privado: enquanto o visitante não estiver
                logado, o cabeçalho mostra o convite para entrar na conta
                (ao lado do carrinho). */}
            {(privatePrices || privateStore) && signedIn === false && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className={cn(
                  "h-9 shrink-0 gap-1.5 rounded-full px-3 text-xs font-semibold transition",
                  primary
                    ? "border-white/40 bg-white/10 text-white hover:bg-white/20"
                    : "bg-transparent",
                )}
                onClick={() => {
                  setAuthDialogProduct(null);
                  openAuthDialog("signin");
                }}
              >
                <LogIn className="h-3.5 w-3.5" />
                Faça seu login
              </Button>
            )}
            {/* Nome/razão social do cliente logado, ao lado do carrinho. */}
            <StoreCustomerIdentity companyId={company.id} />
            <StoreCartButton cart={cart} slug={company.slug} accent={accent} />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1440px] px-2 pt-8 pb-16 sm:px-6">
        {/* ETAPA 4 — painel de acesso do lojista: entrar/criar conta,
            solicitar acesso e acompanhar a decisão da distribuidora. */}
        {privateStore && !restricted && (
          /* Loja privada: o catálogo continua visível; o que é bloqueado é o
             PREÇO (botão "Ver preço" nos cards). */
          <p className="mb-6 flex items-start gap-2 rounded-xl border bg-card p-3 text-xs text-muted-foreground shadow-sm">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
            <span>
              <strong className="font-semibold text-foreground">Loja privada:</strong> o catálogo de{" "}
              {displayName} fica visível para todos, mas os preços só aparecem para quem tem o
              acesso aprovado pela distribuidora — clique em <strong>“Ver preço”</strong> para entrar
              na sua conta ou solicitar o acesso.
            </span>
          </p>
        )}
        {catalogBlocked ? (
          /* Loja com acesso apenas para lojistas autorizados (modo 'approval'):
             o catálogo, as marcas, as categorias e os preços ficam bloqueados
             até o visitante entrar na conta e ter o acesso aprovado pela
             distribuidora. Em loja privada o catálogo NÃO é bloqueado: o que
             fica bloqueado é o preço (botão "Ver preço"). */
          <section
            aria-label="Catálogo de acesso restrito"
            className="rounded-xl border bg-card p-8 text-center shadow-sm"
          >
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-primary/10 text-primary">
              <Lock className="h-6 w-6" aria-hidden />
            </div>
            <h2 className="mt-4 text-lg font-semibold">Catálogo de acesso restrito</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
              {accessGranted === null
                ? "Verificando seu acesso ao catálogo…"
                : `Esta distribuidora libera o catálogo apenas para lojistas com vínculo aprovado. Entre na sua conta: assim que a distribuidora aprovar o seu acesso, os produtos e os preços aparecem aqui.`}
            </p>
            {accessGranted === false && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setAuthDialogProduct(null);
                    openAuthDialog("signin");
                  }}
                >
                  Entrar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setAuthDialogProduct(null);
                    openAuthDialog("signup");
                  }}
                >
                  Criar conta
                </Button>
              </div>
            )}
          </section>
        ) : (
        <div className="flex items-start gap-6">
          {/* Coluna lateral de filtros da loja virtual — mesmo layout/padrão do CRM */}
          <aside className="hidden w-[264px] shrink-0 lg:block">
            <div className="sticky top-6 space-y-2.5">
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
            <div className="flex flex-col">
          <div className="w-full text-center">
            <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl" style={primary ? { color: primary } : undefined}>
              O que você procura?
            </h2>
            <p className="mt-3 text-base text-[#64748B]">
              Busque por descrição, referencia ou marca
            </p>
          </div>

          <div className="mx-auto mt-6 w-full max-w-2xl px-2 sm:mt-8 sm:px-0">
            <label htmlFor="store-search" className="sr-only">Buscar produtos</label>
            <div className="space-y-2">
              <div role="search" className="group flex h-[60px] w-full min-w-0 flex-nowrap items-center gap-2 rounded-full border-[1.5px] border-black bg-white px-5 shadow-none transition-all focus-within:ring-1 focus-within:ring-black sm:gap-3">
                <input
                  id="store-search"
                  autoFocus
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={brand !== "__all" ? `Buscar em "${selectedFacetLabel}"...` : "Buscar..."}
                  aria-label="Buscar produtos"
                  style={{ border: 0, boxShadow: "none", outline: "none", background: "transparent", minHeight: 0, borderRadius: 0, fontFamily: "Quicksand, Nunito, ui-sans-serif, system-ui, sans-serif" }}
                  className="order-1 h-full w-0 min-w-[60px] flex-1 basis-0 bg-transparent px-0 text-base font-normal text-black outline-none placeholder:text-black [&::-webkit-search-cancel-button]:hidden"
                />
                {/* Botão de filtro da loja virtual — apenas no mobile (dentro do searchbar) */}
                <div className="order-2 shrink-0 lg:hidden">
                  <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
                    <SheetTrigger asChild>
                      <button
                        type="button"
                        aria-label="Abrir filtros"
                        title="Filtros"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-transparent text-xs text-black transition-all hover:opacity-70"
                      >
                        <Filter className="h-5 w-5 stroke-[1.5]" />
                      </button>
                    </SheetTrigger>
                    <SheetContent
                      side="left"
                      className="w-[min(24rem,calc(100vw-1rem))] max-w-[24rem] overflow-y-auto border-[#E2E8F0] bg-white p-3"
                    >
                      <SheetHeader className="sr-only">
                        <SheetTitle>Filtros</SheetTitle>
                      </SheetHeader>
                      <div className="space-y-3">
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
                          onClose={() => setFiltersOpen(false)}
                        />
                      </div>
                    </SheetContent>
                  </Sheet>
                </div>
                <div className="order-3 flex shrink-0 items-center gap-2 text-black sm:gap-3">
                  {canUseMargin && (
                    <button
                      type="button"
                      onClick={() => {
                        setMarginDraft(String(marginPercent || ""));
                        setMarginDialogOpen(true);
                      }}
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-transparent text-xs transition-all ${
                        marginActive
                          ? "bg-primary text-white"
                          : "bg-transparent text-black hover:opacity-70"
                      }`}
                      aria-label="Definir margem de lucro"
                      title={
                        marginActive
                          ? `Preço com margem de ${marginPercent}% — clique para alterar`
                          : "Definir margem de lucro"
                      }
                    >
                      <DollarSign className="h-5 w-5 stroke-[1.75]" aria-hidden />
                    </button>
                  )}
                  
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

              {/* Caixa de ferramentas (apenas Categorias), abaixo da busca —
                  mesmo padrão da barra do CRM dashboard. */}
              <StoreCategoryBar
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
                onSelect={(optionId) => toggleFacet(optionId)}
              />
            </div>

          </div>

          <div className="mt-10 w-full">
            {catalogLoading ? (
              <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Carregando o catálogo...
              </p>
            ) : (hasQuery || hasBrandFilter) ? (
              loading ? (
                <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Buscando...
                </p>
              ) : results && results.length > 0 ? (
                <>
                  <p className="mb-3 text-xs text-muted-foreground">
                    {resultsTotal ?? results.length} {(resultsTotal ?? results.length) === 1 ? "produto" : "produtos"}{hasBrandFilter && <span> — <button onClick={handleClearBrand} className="underline hover:text-foreground">{filterField === "category" ? "Categoria" : "Marca"}: {selectedFacetLabel}</button></span>}
                  </p>
                  {viewMode === "list" ? (
                    /* Padrão SaaS de lista: linhas separadas por filete (divide-y),
                       sem cards — cada produto é distinguido do próximo apenas
                       pela linha divisória. O conteúdo da linha vem do
                       ProductCard em layout="list" (mesmo componente do
                       dashboard), garantindo imagem grande, descrição em até
                       duas linhas, REF + marca, estoque, quantidade digitável
                       de três dígitos e o botão de adicionar. */
                    <div className="flex flex-col divide-y divide-black/[0.07] sm:divide-border sm:overflow-hidden sm:rounded-xl sm:border sm:border-border sm:bg-card sm:shadow-none">
                      {results.map((p) => (
                        <div
                          key={p.id}
                          className="relative overflow-hidden py-0 pl-0 pr-0 transition sm:px-3 sm:py-2 sm:overflow-visible hover:bg-black/[0.02] sm:hover:bg-muted/50"
                        >
                          {renderCard(p, "list")}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2 auto-rows-fr sm:grid-cols-[repeat(3,minmax(0,1fr))] sm:gap-3 lg:grid-cols-[repeat(4,minmax(0,1fr))] xl:grid-cols-[repeat(5,minmax(0,1fr))] 2xl:grid-cols-[repeat(5,minmax(0,1fr))]">
                      {results.map((p) => renderCard(p))}
                    </div>
                  )}
                  {resultsTotal != null && results.length < resultsTotal && (
                    <div className="mt-6 flex justify-center">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={loadingMore}
                        onClick={() => void loadMoreResults()}
                      >
                        {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                        Carregar mais
                      </Button>
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-3 text-center">
                  <p className="text-sm text-muted-foreground">
                    Nenhum produto encontrado para "<span className="text-foreground">{debounced}</span>".
                  </p>
                  {stockFilter === "available" && (
                    <Button variant="outline" onClick={() => setStockFilter("all")}>
                      Buscar também sem estoque
                    </Button>
                  )}
                </div>
              )
                          ) : (
                <div className="space-y-8 sm:space-y-10">
                  {/* Seções curadas da vitrine (quando existirem). Quando há
                      seções, o catálogo geral NÃO é exibido abaixo delas. */}
                  {sectionEntries.length > 0 && (viewMode === "list" ? (
                    /* Na visualização "Lista" as seções também usam o padrão SaaS:
                       linhas separadas por filete, sem cards. */
                    sectionEntries.map(({ sec, items }) => {
                      return (
                        <section key={sec.id} aria-label={sec.title}>
                          <h3 className="mb-3 min-w-0 truncate text-lg font-semibold sm:text-xl" style={primary ? { color: primary } : undefined}>
                            {sec.title}
                          </h3>
                          <div className="flex flex-col divide-y divide-black/[0.07] sm:divide-border sm:overflow-hidden sm:rounded-xl sm:border sm:border-border sm:bg-card sm:shadow-none">
                            {items.map((p) => (
                              <div
                                key={p.id}
                                className="relative overflow-hidden py-0 pl-0 pr-0 transition sm:px-3 sm:py-2 sm:overflow-visible hover:bg-black/[0.02] sm:hover:bg-muted/50"
                              >
                                {renderCard(p, "list")}
                              </div>
                            ))}
                          </div>
                        </section>
                      );
                    })
                  ) : (
                    sectionEntries.map(({ sec, items }) => {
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
                  ))}

                  {/* Catálogo geral da loja (TODOS os produtos publicados).
                      Só é exibido quando a loja NÃO tem seções curadas:
                      com seções configuradas, a vitrine mostra apenas as
                      seções, evitando sobrecarregar a página com a lista
                      completa do catálogo. */}
                  {sectionEntries.length === 0 && (catalogItems.length === 0 ? (
                    <p className="text-center text-sm text-muted-foreground">
                      Esta loja ainda não tem produtos publicados.
                    </p>
                  ) : viewMode === "list" ? (
                    <section aria-label="Todos os produtos">
                      <h3 className="mb-3 min-w-0 truncate text-lg font-semibold sm:text-xl" style={primary ? { color: primary } : undefined}>
                        Todos os produtos
                      </h3>
                      <div className="flex flex-col divide-y divide-black/[0.07] sm:divide-border sm:overflow-hidden sm:rounded-xl sm:border sm:border-border sm:bg-card sm:shadow-none">
                        {catalogItems.map((p) => (
                          <div
                            key={p.id}
                            className="relative overflow-hidden py-0 pl-0 pr-0 transition sm:px-3 sm:py-2 sm:overflow-visible hover:bg-black/[0.02] sm:hover:bg-muted/50"
                          >
                            {renderCard(p, "list")}
                          </div>
                        ))}
                      </div>
                      {catalogTotal != null && catalogProducts.length < catalogTotal && (
                        <div className="mt-6 flex justify-center">
                          <Button
                            type="button"
                            variant="outline"
                            disabled={loadingMore}
                            onClick={() => void loadMoreCatalog()}
                          >
                            {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                            Carregar mais
                          </Button>
                        </div>
                      )}
                    </section>
                  ) : (
                    <section aria-label="Todos os produtos">
                      <h3 className="mb-3 min-w-0 truncate text-lg font-semibold sm:text-xl" style={primary ? { color: primary } : undefined}>
                        Todos os produtos
                      </h3>
                      <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2 auto-rows-fr sm:grid-cols-[repeat(3,minmax(0,1fr))] sm:gap-3 lg:grid-cols-[repeat(3,minmax(0,1fr))] xl:grid-cols-[repeat(4,minmax(0,1fr))] 2xl:grid-cols-[repeat(5,minmax(0,1fr))]">
                        {catalogItems.map((p) => renderCard(p))}
                      </div>
                      {catalogTotal != null && catalogProducts.length < catalogTotal && (
                        <div className="mt-6 flex justify-center">
                          <Button
                            type="button"
                            variant="outline"
                            disabled={loadingMore}
                            onClick={() => void loadMoreCatalog()}
                          >
                            {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                            Carregar mais
                          </Button>
                        </div>
                      )}
                    </section>
                  ))}

                </div>
              )}
          </div>

            </div>
          </div>
        </div>
        )}
      </main>

      {/* Modal de AUTENTICAÇÃO white-label da loja virtual: abre POR CIMA da
          página da loja (nunca redireciona para o /login institucional) e
          mostra apenas a identidade da distribuidora (logo, nome e cor). */}
      <StoreAuthDialog
        open={authDialogOpen}
        onOpenChange={setAuthDialogOpen}
        companyId={company.id}
        companyName={displayName}
        slug={company.slug}
        logoUrl={company.logo_url}
        primaryColor={primary}
        initialTab={authDialogTab}
        signupOnly={authDialogSignupOnly}
        productName={authDialogProduct?.name ?? null}
        onApproved={rehydratePrices}
      />

      <Dialog open={accessRequestOpen} onOpenChange={setAccessRequestOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pedir permissão ao dono da loja</DialogTitle>
            <DialogDescription>
              O preço deste produto ainda não foi liberado para a sua conta. Envie um pedido ao
              dono de {displayName}: assim que ele aprovar o seu acesso, o preço aparece aqui
              (sem novo cadastro).
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={accessRequesting} onClick={() => void requestStoreAccess()}>
              {accessRequesting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              Pedir permissão
            </Button>
            <Button type="button" variant="outline" onClick={() => setAccessRequestOpen(false)}>
              Fechar
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal "Acessar preços": na loja com PREÇOS privados o visitante
          entra/cria conta, solicita o acesso pelo CNPJ ou acompanha o
          status do pedido. Ao enviar o pedido, a página recarrega o
          catálogo (o banco só libera o preço de quem tem acesso). */}
      <StoreMembersOnlyDialog
        open={membersOnlyOpen}
        onOpenChange={(o) => {
          if (!o) {
            setMembersOnlyDismissed(true);
            setPriceAccessOpen(false);
          }
        }}
        companyName={displayName}
        logoUrl={company.logo_url}
        primaryColor={primary}
        onContinue={(mode) => {
          // Abre o MESMO card de acesso do botão "Faça seu login" do
          // cabeçalho (StoreAuthDialog), já na aba escolhida.
          setMembersOnlyDismissed(true);
          setPriceAccessOpen(false);
          openAuthDialog(mode, mode === "signup");
        }}
      />

      <StorePriceAccessDialog
        open={priceAccessOpen && !membersOnlyOpen}
        onOpenChange={setPriceAccessOpen}
        companyId={company.id}
        companyName={displayName}
        slug={company.slug}
        productId={priceAccessProduct?.id ?? null}
        productName={priceAccessProduct?.name ?? null}
        logoUrl={company.logo_url}
        primaryColor={primary}
        accessStatus={myAccess}
        onAccessChanged={refreshMyStoreAccess}
      />

      {/* Margem de vendas do lojista (loja publica ou privada, apos o login):
          informa o percentual que quer ganhar sobre o preco do distribuidor e
          alterna entre o preco padrao e o preco com a margem. */}
      <Dialog open={marginDialogOpen} onOpenChange={setMarginDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Margem de lucro</DialogTitle>
            <DialogDescription>
              Informe a porcentagem que você quer ganhar sobre o preço do
              distribuidor. Ela é aplicada aos preços mostrados nesta loja.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="store-margin-percent" className="text-sm font-medium">
                Porcentagem de lucro (%)
              </label>
              <div className="flex items-center gap-2">
                <Input
                  id="store-margin-percent"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={1000}
                  step="1"
                  value={marginDraft}
                  onChange={(e) => setMarginDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      applyMargin();
                    }
                  }}
                  placeholder="Ex.: 60"
                  className="max-w-[140px]"
                />
                <span className="text-sm text-muted-foreground">%</span>
              </div>
            </div>
            <div className="rounded-lg border bg-muted/40 p-3 text-sm">
              <p className="text-muted-foreground">Exemplo com um produto de R$ 100,00:</p>
              <p className="mt-1 font-semibold text-foreground">
                R$ 100,00 →{" "}
                {(100 * (1 + Math.max(0, Number(marginDraft.replace(",", ".")) || 0) / 100))
                  .toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
              </p>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
              <div>
                <p className="text-sm font-medium">Mostrar preço com margem</p>
                <p className="text-xs text-muted-foreground">
                  {marginPercent > 0
                    ? "Desligado: mostra o preço padrão do distribuidor."
                    : "Aplique uma porcentagem para ativar a margem."}
                </p>
              </div>
              <Switch
                checked={marginEnabled && marginPercent > 0}
                disabled={marginPercent <= 0}
                onCheckedChange={(checked) => persistMargin(marginPercent, checked)}
                aria-label="Mostrar preço com margem"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={applyMargin}>
                Aplicar margem
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  persistMargin(0, false);
                  setMarginDraft("0");
                }}
              >
                Limpar
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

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
                  lightboxProduct.sku && `REF: ${lightboxProduct.sku}${lightboxProduct.internal_code ? ` · COD: ${lightboxProduct.internal_code}` : ""}`,
                  lightboxProduct.internal_code && !lightboxProduct.sku && `COD: ${lightboxProduct.internal_code}`,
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

