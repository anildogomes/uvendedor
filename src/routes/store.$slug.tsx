import { createFileRoute, notFound } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Search, Loader2, ShoppingCart, Trash2, Minus, Plus, Bell, Tag } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useProductsRealtime } from "@/hooks/use-products-realtime";
import { ProductCard } from "@/components/product-card";
import { storeCart, type CartLine } from "@/lib/cart-storage";
import { submitStoreOrder } from "@/lib/store-order.functions";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger, SheetFooter } from "@/components/ui/sheet";
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

const SEARCH_LIMIT = 200;
const BRL = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

type StoreProduct = {
  id: string; name: string; brand: string | null; category: string | null;
  description: string | null; price: number; stock: number | null;
  image_url: string | null; sku: string | null;
};

type PriceList = { id: string; name: string; is_default: boolean };

export const Route = createFileRoute("/store/$slug")({
  loader: async ({ params }) => {
    const { data: companyRow } = await supabase
      .from("companies")
      .select("id, name, slug, logo_url, whatsapp_number, primary_color, accent_color, store_display_name, show_prices, store_default_stock_filter" as any)
      .eq("slug", params.slug)
      .maybeSingle();
    const company = companyRow as unknown as {
      id: string; name: string; slug: string;
      logo_url: string | null; whatsapp_number: string | null;
      primary_color: string | null; accent_color: string | null; store_display_name: string | null;
      show_prices: boolean | null;
      store_default_stock_filter: "all" | "available" | null;
    } | null;
    if (!company) throw notFound();

    const { data: sectionRows } = await supabase
      .from("storefront_sections" as any)
      .select("id, title, product_ids, position")
      .eq("company_id", company.id)
      .order("position");
    const sections = ((sectionRows ?? []) as any[]) as { id: string; title: string; product_ids: string[]; position: number }[];

    const ids = Array.from(new Set(sections.flatMap((s) => s.product_ids ?? [])));
    const featured: StoreProduct[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const slice = ids.slice(i, i + 200);
      const { data } = await supabase
        .from("products")
        .select("id, name, brand, category, description, price, stock, image_url, sku")
        .eq("company_id", company.id)
        .eq("hidden" as any, false)
        .in("id", slice);
      if (data) featured.push(...(data as StoreProduct[]));
    }

    const { data: brandRows } = await supabase
      .from("products")
      .select("brand")
      .eq("company_id", company.id)
      .eq("hidden" as any, false)
      .not("brand", "is", null)
      .limit(1000);
    const allBrands = Array.from(
      new Set((brandRows ?? []).map((r: any) => r.brand).filter((v: any): v is string => !!v && String(v).trim() !== "")),
    ).sort((a, b) => a.localeCompare(b));

    const { data: priceListRows } = await supabase
      .from("price_lists")
      .select("id, name, is_default")
      .eq("company_id", company.id)
      .order("name");
    const priceLists = ((priceListRows ?? []) as PriceList[]).sort((a, b) => {
      if (a.is_default) return -1;
      if (b.is_default) return 1;
      return a.name.localeCompare(b.name);
    });

    const { data: { user } } = await supabase.auth.getUser();
    let userName = "";
    if (user) {
      const { data: profile } = await supabase.from("profiles").select("name").eq("id", user.id).maybeSingle();
      userName = profile?.name ?? user.email?.split("@")[0] ?? "";
    }

    return { company, featured, sections, allBrands, priceLists, userName };
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData ? `${loaderData.company.name} — Loja` : "Loja" },
      { name: "description", content: loaderData ? `Catálogo público de ${loaderData.company.name}.` : "" },
      { property: "og:title", content: loaderData?.company.name ?? "Loja" },
      ...(loaderData?.company.logo_url ? [{ property: "og:image", content: loaderData.company.logo_url }] : []),
    ],
  }),
  errorComponent: ({ error }) => (
    <div className="flex min-h-screen items-center justify-center text-muted-foreground">{error.message}</div>
  ),
  notFoundComponent: () => (
    <div className="flex min-h-screen items-center justify-center text-muted-foreground">Loja não encontrada.</div>
  ),
  component: StorePage,
});

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

function StorePage() {
  const loaderData = Route.useLoaderData() as {
    company: { id: string; name: string; slug: string; logo_url: string | null; whatsapp_number: string | null; primary_color: string | null; accent_color: string | null; store_display_name: string | null; show_prices: boolean | null; store_default_stock_filter: "all" | "available" | null };
    featured: StoreProduct[];
    sections: { id: string; title: string; product_ids: string[]; position: number }[];
    allBrands: string[];
    priceLists: PriceList[];
    userName: string;
  };
  const { company, featured: initialFeatured, sections, allBrands, priceLists, userName } = loaderData;
  const showPrice = company.show_prices !== false;
  const [featured, setFeatured] = useState<StoreProduct[]>(initialFeatured);
  useEffect(() => setFeatured(initialFeatured), [initialFeatured]);

  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [stockFilter, setStockFilter] = useState<"available" | "all">(
    company.store_default_stock_filter === "available" ? "available" : "all",
  );
  const [selectedPriceList, setSelectedPriceList] = useState<string>(
    priceLists.find((p) => p.is_default)?.id ?? priceLists[0]?.id ?? "",
  );
  const [orderBy, setOrderBy] = useState<"name" | "brand" | "sku">("name");
  const [brand, setBrand] = useState<string>("__all");
  const [results, setResults] = useState<StoreProduct[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [brandOptions, setBrandOptions] = useState<string[]>(() => allBrands);

  const currentPriceList = priceLists.find((p) => p.id === selectedPriceList);

  const productsTick = useProductsRealtime(company.id, (payload) => {
    if (payload.eventType !== "UPDATE" && payload.eventType !== "INSERT") return;
    const row = payload.new;
    const patch = (list: StoreProduct[] | null) =>
      list ? list.map((p) => (p.id === row.id ? { ...p, ...(row as Partial<StoreProduct>) } as StoreProduct : p)) : list;
    setFeatured((prev) => patch(prev) ?? prev);
    setResults((prev) => patch(prev));
  });

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const hasQuery = debounced.length > 0 || brand !== "__all";

  useEffect(() => {
    if (!hasQuery) { setResults(null); return; }
    let cancelled = false;
    setLoading(true);
    const tokens = debounced.split(/\s+/).filter(Boolean);
    (async () => {
      let req = supabase
        .from("products")
        .select("id, name, brand, category, description, price, stock, image_url, sku")
        .eq("company_id", company.id)
        .eq("hidden" as any, false);
      for (const tok of tokens) {
        const safe = tok.replace(/[,()]/g, " ");
        req = req.or(`name.ilike.%${safe}%,sku.ilike.%${safe}%,brand.ilike.%${safe}%,category.ilike.%${safe}%,description.ilike.%${safe}%`);
      }
      if (stockFilter === "available") req = req.gt("stock", 0);
      if (brand !== "__all") req = req.eq("brand", brand);
      if (orderBy === "name") req = req.order("name");
      else if (orderBy === "brand") req = req.order("brand").order("name");
      else if (orderBy === "sku") req = req.order("sku").order("name");
      const { data } = await req.limit(SEARCH_LIMIT);
      if (cancelled) return;
      const rows = (data as StoreProduct[]) ?? [];
      setResults(rows);
      if (debounced.trim()) {
        const opts = Array.from(new Set(rows.map((p) => p.brand).filter((v): v is string => !!v)));
        setBrandOptions(Array.from(opts).sort((a, b) => a.localeCompare(b)));
      } else {
        setBrandOptions(allBrands);
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [debounced, stockFilter, brand, orderBy, company.id, hasQuery, productsTick]);

  const matchesFilters = (p: StoreProduct) => {
    if (stockFilter === "available" && Number(p.stock ?? 0) <= 0) return false;
    if (brand !== "__all" && p.brand !== brand) return false;
    return true;
  };

  const productById = useMemo(() => new Map(featured.map((p) => [p.id, p])), [featured]);
  const displayName = company.store_display_name || company.name;
  const primary = company.primary_color || undefined;
  const accent = company.accent_color || undefined;
  const greeting = `${getGreeting()}, ${userName}`;

  const renderCard = (p: StoreProduct) => (
    <ProductCard
      key={p.id}
      product={p}
      mode="cart"
      showStock={false}
      showPrice={showPrice}
      onAdd={(qty) => {
        storeCart.add(company.slug, {
          product_id: p.id, name: p.name, sku: p.sku, price: Number(p.price), image_url: p.image_url, qty,
        });
        toast.success(`${qty}x ${p.name} adicionado ao carrinho`);
      }}
      onNotify={async (qty, contact) => {
        if (!contact) return;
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
          company_id: company.id, product_id: p.id, product_name: p.name, requested_qty: qty,
          source: "store", requester_name: contact.name, requester_whatsapp: contact.whatsapp,
          requester_contact: `${contact.name} — ${contact.whatsapp}`,
        });
        if (error) toast.error(error.message);
        else toast.success("Tudo certo! Avisaremos no seu WhatsApp assim que o produto estiver disponível.");
      }}
    />
  );

  return (
    <div className="min-h-screen bg-background">
      {/* HEADER */}
      <header className="border-b" style={primary ? { backgroundColor: primary, color: "#fff" } : undefined}>
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <span className="text-sm font-normal text-white/90 sm:text-base">
            <span className="font-light">{getGreeting()},</span>{" "}
            <span className="font-semibold">{userName}</span>
          </span>
          <button
            className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20 text-white transition-colors hover:bg-white/30"
            aria-label="Notificações"
          >
            <Bell className="h-5 w-5" />
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-3 pt-6 pb-16 sm:px-6">
        {/* TÍTULO */}
        <div className="mb-6 text-center">
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl" style={primary ? { color: primary } : undefined}>
            O que você procura?
          </h2>
        </div>

        {/* FILTROS */}
        <div className="mb-6 rounded-2xl border bg-card p-4 shadow-sm">
          {/* DESKTOP */}
          <div className="hidden flex-wrap items-center gap-x-6 gap-y-3 sm:flex">
            {/* Estoque */}
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-muted-foreground">Estoque:</span>
              <div className="inline-flex rounded-lg border bg-background p-0.5">
                <button
                  onClick={() => setStockFilter("available")}
                  className={`rounded-md px-3 py-1.5 text-sm transition-colors ${stockFilter === "available" ? "bg-primary text-primary-foreground shadow-sm" : "hover:bg-muted"}`}
                >
                  Disponíveis
                </button>
                <button
                  onClick={() => setStockFilter("all")}
                  className={`rounded-md px-3 py-1.5 text-sm transition-colors ${stockFilter === "all" ? "bg-primary text-primary-foreground shadow-sm" : "hover:bg-muted"}`}
                >
                  Todos
                </button>
              </div>
            </div>

            {/* Lista de preço — destaque */}
            {priceLists.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-muted-foreground">Lista de preço:</span>
                <Select value={selectedPriceList} onValueChange={setSelectedPriceList}>
                  <SelectTrigger className="h-9 w-[200px] border-primary/40 bg-primary/5 font-semibold text-foreground shadow-sm ring-1 ring-primary/20">
                    <div className="flex items-center gap-1.5">
                      <Tag className="h-3.5 w-3.5 text-primary" />
                      <SelectValue />
                    </div>
                  </SelectTrigger>
                  <SelectContent>
                    {priceLists.map((pl) => (
                      <SelectItem key={pl.id} value={pl.id}>
                        <span className={pl.id === selectedPriceList ? "font-semibold" : ""}>
                          {pl.name}{pl.is_default ? " (padrão)" : ""}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Ordenar por */}
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-muted-foreground">Ordenar por:</span>
              <Select value={orderBy} onValueChange={(v) => setOrderBy(v as "name" | "brand" | "sku")}>
                <SelectTrigger className="h-9 w-[140px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="name">Nome</SelectItem>
                  <SelectItem value="brand">Marca</SelectItem>
                  <SelectItem value="sku">Referência</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* MOBILE */}
          <div className="flex flex-col gap-4 sm:hidden">
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-muted-foreground">Estoque</span>
              <div className="inline-flex rounded-lg border bg-background p-0.5">
                <button
                  onClick={() => setStockFilter("available")}
                  className={`flex-1 rounded-md px-3 py-2 text-sm transition-colors ${stockFilter === "available" ? "bg-primary text-primary-foreground shadow-sm" : "hover:bg-muted"}`}
                >
                  Disponíveis
                </button>
                <button
                  onClick={() => setStockFilter("all")}
                  className={`flex-1 rounded-md px-3 py-2 text-sm transition-colors ${stockFilter === "all" ? "bg-primary text-primary-foreground shadow-sm" : "hover:bg-muted"}`}
                >
                  Todos
                </button>
              </div>
            </div>

            {priceLists.length > 0 && (
              <div className="flex flex-col gap-2">
                <span className="text-sm font-medium text-muted-foreground">Lista de preço</span>
                <Select value={selectedPriceList} onValueChange={setSelectedPriceList}>
                  <SelectTrigger className="h-11 border-primary/40 bg-primary/5 font-semibold shadow-sm ring-1 ring-primary/20">
                    <div className="flex items-center gap-2">
                      <Tag className="h-4 w-4 text-primary" />
                      <SelectValue />
                    </div>
                  </SelectTrigger>
                  <SelectContent>
                    {priceLists.map((pl) => (
                      <SelectItem key={pl.id} value={pl.id}>
                        <span className={pl.id === selectedPriceList ? "font-semibold" : ""}>
                          {pl.name}{pl.is_default ? " (padrão)" : ""}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-muted-foreground">Ordenar por</span>
              <Select value={orderBy} onValueChange={(v) => setOrderBy(v as "name" | "brand" | "sku")}>
                <SelectTrigger className="h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="name">Nome</SelectItem>
                  <SelectItem value="brand">Marca</SelectItem>
                  <SelectItem value="sku">Referência</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        {/* BARRA DE BUSCA — estilo Apple */}
        <div className="mb-6">
          <label htmlFor="store-search" className="sr-only">Buscar produtos</label>
          <div className="relative flex h-12 items-center rounded-full border border-input bg-background shadow-sm transition-all focus-within:ring-2 focus-within:ring-primary/20">
            <Select value={brand} onValueChange={(v) => setBrand(v)}>
              <SelectTrigger className="h-full w-auto min-w-0 max-w-[140px] flex-shrink-0 rounded-l-full border-0 bg-transparent pl-5 pr-2 text-sm font-medium shadow-none hover:bg-muted/50 focus:ring-0">
                <SelectValue placeholder="Todas" />
              </SelectTrigger>
              <SelectContent side="bottom" className="max-h-64">
                <SelectItem value="__all">Todas as marcas</SelectItem>
                {brandOptions.map((b) => (
                  <SelectItem key={b} value={b}>{b}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="relative flex flex-1 items-center">
              <Search className="absolute left-4 h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                id="store-search"
                autoFocus
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") setQuery(e.target.value); }}
                placeholder="Busque por código, descrição, marca ou referência..."
                aria-label="Buscar produtos"
                className="h-full w-full rounded-none bg-transparent pl-10 pr-4 text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>

            <button
              type="button"
              aria-label="Buscar"
              onClick={() => setQuery(query)}
              className="mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
            >
              <Search className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* BADGE DA LISTA SELECIONADA */}
        {currentPriceList && hasQuery && (
          <div className="mb-4 flex items-center justify-center gap-2 rounded-lg border border-primary/20 bg-primary/5 px-4 py-2">
            <Tag className="h-3.5 w-3.5 text-primary" />
            <span className="text-sm font-semibold text-foreground">{currentPriceList.name}</span>
            <span className="text-sm text-muted-foreground">— Preços da lista selecionada</span>
          </div>
        )}

        {/* RESULTADOS */}
        <div>
          {hasQuery ? (
            loading ? (
              <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Buscando...
              </p>
            ) : results && results.length > 0 ? (
              <>
                <p className="mb-3 text-sm text-muted-foreground">
                  {results.length}{results.length >= SEARCH_LIMIT ? "+" : ""} {results.length === 1 ? "produto" : "produtos"}
                  {results.length >= SEARCH_LIMIT && " — refine sua busca para ver mais"}
                </p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {results.map((p) => renderCard(p))}
                </div>
              </>
            ) : (
              <p className="text-center text-sm text-muted-foreground">
                Nenhum produto encontrado para "<span className="text-foreground">{debounced || brand}</span>".
              </p>
            )
          ) : (
            <div className="space-y-10">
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
                    <section key={sec.id}>
                      <h3 className="mb-3 text-lg font-semibold sm:text-xl" style={primary ? { color: primary } : undefined}>{sec.title}</h3>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                        {items.map((p) => renderCard(p))}
                      </div>
                    </section>
                  );
                })
              )}
            </div>
          )}
        </div>
      </main>

      <CartButton slug={company.slug} accent={accent} />
    </div>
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
          className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium text-white shadow-lg"
          style={accent ? { backgroundColor: accent } : { backgroundColor: "var(--primary)" }}
          aria-label="Abrir carrinho"
        >
          <ShoppingCart className="h-5 w-5" />
          {count > 0 && (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1.5 text-xs font-semibold">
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
                    <img src={l.image_url} alt={l.name} className="h-14 w-14 rounded object-cover" />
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
          <AlertDialogTitle>Pedido recebido com sucesso!</AlertDialogTitle>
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
