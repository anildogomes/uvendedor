import { createFileRoute, notFound } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Search, Loader2, ShoppingCart, Trash2, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { ProductCard } from "@/components/product-card";
import { storeCart, type CartLine } from "@/lib/cart-storage";
import { submitStoreOrder } from "@/lib/store-order.functions";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger, SheetFooter } from "@/components/ui/sheet";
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

export const Route = createFileRoute("/store/$slug")({
  loader: async ({ params }) => {
    const { data: companyRow } = await supabase
      .from("companies")
      .select("id, name, slug, logo_url, whatsapp_number, primary_color, accent_color, store_display_name")
      .eq("slug", params.slug)
      .maybeSingle();
    const company = companyRow as unknown as {
      id: string; name: string; slug: string;
      logo_url: string | null; whatsapp_number: string | null;
      primary_color: string | null; accent_color: string | null; store_display_name: string | null;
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
        .from("products")
        .select("id, name, brand, category, description, price, stock, image_url, sku")
        .eq("company_id", company.id)
        .in("id", slice);
      if (data) featured.push(...(data as StoreProduct[]));
    }
    return { company, featured, sections };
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

function StorePage() {
  const loaderData = Route.useLoaderData() as {
    company: { id: string; name: string; slug: string; logo_url: string | null; whatsapp_number: string | null; primary_color: string | null; accent_color: string | null; store_display_name: string | null };
    featured: StoreProduct[];
    sections: { id: string; title: string; product_ids: string[]; position: number }[];
  };
  const { company, featured, sections } = loaderData;
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [stockFilter, setStockFilter] = useState<"available" | "all">("available");
  const [brand, setBrand] = useState<string>("__all");
  const [results, setResults] = useState<StoreProduct[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [brandOptions, setBrandOptions] = useState<string[]>(() =>
    Array.from(new Set(featured.map((p) => p.brand).filter((v): v is string => !!v))).sort((a, b) => a.localeCompare(b)),
  );

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const hasQuery = debounced.length > 0;

  // Busca server-side ilimitada por nome, SKU, marca, categoria e descrição
  useEffect(() => {
    if (!hasQuery) { setResults(null); return; }
    let cancelled = false;
    setLoading(true);
    const tokens = debounced.split(/\s+/).filter(Boolean);
    (async () => {
      let req = supabase
        .from("products")
        .select("id, name, brand, category, description, price, stock, image_url, sku")
        .eq("company_id", company.id);
      for (const tok of tokens) {
        const safe = tok.replace(/[,()]/g, " ");
        req = req.or(`name.ilike.%${safe}%,sku.ilike.%${safe}%,brand.ilike.%${safe}%,category.ilike.%${safe}%,description.ilike.%${safe}%`);
      }
      if (stockFilter === "available") req = req.gt("stock", 0);
      if (brand !== "__all") req = req.eq("brand", brand);
      const { data } = await req.order("name").limit(SEARCH_LIMIT);
      if (cancelled) return;
      const rows = (data as StoreProduct[]) ?? [];
      setResults(rows);
      // marcas contextuais — derivadas do resultado atual
      const opts = Array.from(new Set(rows.map((p) => p.brand).filter((v): v is string => !!v))).sort((a, b) => a.localeCompare(b));
      setBrandOptions((prev) => {
        const merged = new Set([...opts, ...(brand !== "__all" ? [brand] : [])]);
        return Array.from(merged).sort((a, b) => a.localeCompare(b));
      });
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [debounced, stockFilter, brand, company.id, hasQuery]);

  const matchesFilters = (p: StoreProduct) => {
    if (stockFilter === "available" && Number(p.stock ?? 0) <= 0) return false;
    if (brand !== "__all" && p.brand !== brand) return false;
    return true;
  };

  const productById = useMemo(() => new Map(featured.map((p) => [p.id, p])), [featured]);

  const displayName = company.store_display_name || company.name;
  const primary = company.primary_color || undefined;
  const accent = company.accent_color || undefined;

  const renderCard = (p: StoreProduct) => (
    <ProductCard
      key={p.id}
      product={p}
      mode="cart"
      showStock={false}
      onAdd={(qty) => {
        storeCart.add(company.slug, {
          product_id: p.id, name: p.name, sku: p.sku, price: Number(p.price), image_url: p.image_url, qty,
        });
        toast.success(`${qty}x ${p.name} adicionado ao carrinho`);
      }}
      onNotify={async (qty, contact) => {
        const { error } = await supabase.from("product_demands").insert({
          company_id: company.id,
          product_id: p.id,
          product_name: p.name,
          requested_qty: qty,
          source: "store",
          requester_contact: contact ?? null,
        });
        if (error) toast.error(error.message);
        else toast.success("Avisaremos quando chegar!");
      }}
    />
  );

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b" style={primary ? { backgroundColor: primary, color: "#fff" } : undefined}>
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-6">
          <div className="flex min-w-0 items-center gap-3">
            {company.logo_url && <img src={company.logo_url} alt={displayName} className="h-10 w-10 shrink-0 rounded object-cover" />}
            <h1 className="truncate text-2xl font-bold">{displayName}</h1>
          </div>
          <CartButton slug={company.slug} accent={accent} />
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-2 pt-16 pb-16 sm:px-6">
        <div className="flex flex-col items-center">
          <div className="w-full text-center">
            <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl" style={primary ? { color: primary } : undefined}>
              O que você procura?
            </h2>
            <p className="mt-3 text-base text-[#64748B]">
              Busque por descrição, referencia ou marca
            </p>
          </div>

          <div className="mt-8 w-full max-w-2xl">
            <label htmlFor="store-search" className="sr-only">Buscar produtos</label>
            <div className="group relative flex items-center rounded-full border border-[#E5E7EB] bg-background shadow-sm transition focus-within:border-primary focus-within:shadow-md">
              <Search className="ml-5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
              <input
                id="store-search"
                autoFocus
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar produtos..."
                aria-label="Buscar produtos"
                className="h-14 w-full bg-transparent px-3 text-base outline-none placeholder:text-muted-foreground"
              />
            </div>

            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <Select value={stockFilter} onValueChange={(v) => setStockFilter(v as "available" | "all")}>
                <SelectTrigger className="w-auto min-w-[160px] rounded-full bg-background"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="available">Apenas disponíveis</SelectItem>
                  <SelectItem value="all">Todos os produtos</SelectItem>
                </SelectContent>
              </Select>
              {brandOptions.length > 0 && (
                <Select value={brand} onValueChange={setBrand}>
                  <SelectTrigger className="w-auto min-w-[160px] rounded-full bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__all">Todas as marcas</SelectItem>
                    {brandOptions.map((b) => (
                      <SelectItem key={b} value={b}>{b}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>

          <div className="mt-10 w-full max-w-5xl">
            {hasQuery ? (
              loading ? (
                <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Buscando...
                </p>
              ) : results && results.length > 0 ? (
                <>
                  <p className="mb-3 text-xs text-muted-foreground">
                    {results.length}{results.length >= SEARCH_LIMIT ? "+" : ""} {results.length === 1 ? "produto" : "produtos"}
                    {results.length >= SEARCH_LIMIT && " — refine sua busca para ver mais"}
                  </p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
                    {results.map((p) => renderCard(p))}
                  </div>
                </>
              ) : (
                <p className="text-center text-sm text-muted-foreground">
                  Nenhum produto encontrado para "<span className="text-foreground">{debounced}</span>".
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
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
                          {items.map((p) => renderCard(p))}
                        </div>
                      </section>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
