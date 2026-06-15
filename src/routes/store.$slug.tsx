import { createFileRoute, notFound } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { ProductCard } from "@/components/product-card";
import { storeCart } from "@/lib/cart-storage";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const STORE_LIST_KEY = (slug: string) => `uv:store:${slug}:price_list`;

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
    const PAGE = 500;
    const MAX_PAGES = 10;
    let from = 0;
    const products: any[] = [];
    for (let i = 0; i < MAX_PAGES; i++) {
      const { data, error } = await supabase
        .from("products")
        .select("id, name, brand, category, description, price, stock, image_url, sku")
        .eq("company_id", company.id)
        .order("name")
        .range(from, from + PAGE - 1);
      if (error || !data) break;
      products.push(...data);
      if (data.length < PAGE) break;
      from += PAGE;
    }
    const { data: priceLists } = await supabase
      .from("price_lists")
      .select("id, name, is_default, adjustment_type, adjustment_percent")
      .eq("company_id", company.id)
      .order("is_default", { ascending: false })
      .order("name");
    const { data: sectionRows } = await supabase
      .from("storefront_sections" as any)
      .select("id, title, product_ids, position")
      .eq("company_id", company.id)
      .order("position");
    const sections = ((sectionRows ?? []) as any[]) as { id: string; title: string; product_ids: string[]; position: number }[];
    return { company, products, priceLists: priceLists ?? [], sections };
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
  const { company, products, priceLists, sections } = Route.useLoaderData();
  const [query, setQuery] = useState("");
  const [priceListId, setPriceListId] = useState<string | null>(null);

  // hydrate / persist selection
  useEffect(() => {
    try {
      const v = localStorage.getItem(STORE_LIST_KEY(company.slug));
      if (v) setPriceListId(v);
    } catch {}
  }, [company.slug]);
  useEffect(() => {
    try {
      if (priceListId) localStorage.setItem(STORE_LIST_KEY(company.slug), priceListId);
      else localStorage.removeItem(STORE_LIST_KEY(company.slug));
    } catch {}
  }, [company.slug, priceListId]);

  // fallback: if stored id is no longer available, reset
  useEffect(() => {
    if (priceListId && !priceLists.find((pl: any) => pl.id === priceListId)) setPriceListId(null);
  }, [priceListId, priceLists]);

  const selectedList = useMemo(
    () => (priceListId ? priceLists.find((pl: any) => pl.id === priceListId) : null) as any,
    [priceListId, priceLists],
  );
  const multiplier = selectedList
    ? selectedList.adjustment_type === "DECREASE"
      ? 1 - Number(selectedList.adjustment_percent) / 100
      : 1 + Number(selectedList.adjustment_percent) / 100
    : 1;

  const hasQuery = query.trim().length > 0;

  const filtered = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return [];
    const base = products.filter((p: any) => {
      const haystack = [p.name, p.sku, p.brand].filter(Boolean).join(" ").toLowerCase();
      return tokens.every((t) => haystack.includes(t));
    });
    return multiplier === 1 ? base : base.map((p: any) => ({ ...p, price: Number(p.price) * multiplier }));
  }, [products, query, multiplier]);

  const productById = useMemo(() => new Map(products.map((p: any) => [p.id, p])), [products]);

  const displayName = company.store_display_name || company.name;
  const primary = company.primary_color || undefined;
  const accent = company.accent_color || undefined;

  const renderCard = (p: any) => (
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
          {company.whatsapp_number && (
            <a
              href={`https://wa.me/${company.whatsapp_number.replace(/\D/g, "")}`}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 rounded-full px-3 py-1 text-sm font-medium hover:underline"
              style={accent ? { backgroundColor: accent, color: "#fff" } : undefined}
            >
              Falar no WhatsApp
            </a>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-2 pt-16 pb-16 sm:px-6">
        <div className="flex flex-col items-center">
          <div className="w-full text-center">
            <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl" style={primary ? { color: primary } : undefined}>
              O que você procura?
            </h2>
            <p className="mt-3 text-base text-[#64748B]">
              Busque por nome, SKU ou marca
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

            {priceLists.length > 0 && (
              <div className="mt-3 flex justify-center">
                <Select value={priceListId ?? "__default"} onValueChange={(v) => setPriceListId(v === "__default" ? null : v)}>
                  <SelectTrigger className="w-auto min-w-[180px] rounded-full bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__default">Lista: Padrão</SelectItem>
                    {priceLists
                      .filter((pl: any) => pl.name.toLowerCase() !== "padrão")
                      .map((pl: any) => (
                        <SelectItem key={pl.id} value={pl.id}>Lista: {pl.name}</SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          <div className="mt-10 w-full max-w-5xl">
            {hasQuery ? (
              filtered.length > 0 ? (
                <>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">{filtered.length} {filtered.length === 1 ? "produto" : "produtos"}</p>
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                      Lista: {selectedList?.name ?? "Padrão"}
                      {selectedList && Number(selectedList.adjustment_percent) > 0 && (
                        <> · {selectedList.adjustment_type === "DECREASE" ? "−" : "+"}{Number(selectedList.adjustment_percent)}%</>
                      )}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
                    {filtered.map((p: any) => (
                      <StoreProductCard key={p.id} product={p} company={company} />
                    ))}
                  </div>
                </>
              ) : (
                <p className="text-center text-sm text-muted-foreground">
                  Nenhum produto encontrado para "<span className="text-foreground">{query}</span>".
                </p>
              )
            ) : (
              <div className="space-y-10">
                {sections.length === 0 ? (
                  <p className="text-center text-sm text-muted-foreground">Use a busca acima para encontrar produtos.</p>
                ) : (
                  sections.map((sec) => {
                    const items = sec.product_ids
                      .map((id) => productById.get(id))
                      .filter(Boolean)
                      .map((p: any) => (multiplier === 1 ? p : { ...p, price: Number(p.price) * multiplier }));
                    if (items.length === 0) return null;
                    return (
                      <section key={sec.id}>
                        <h3 className="mb-3 text-lg font-semibold sm:text-xl" style={primary ? { color: primary } : undefined}>{sec.title}</h3>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
                          {items.map((p: any) => (
                            <StoreProductCard key={p.id} product={p} company={company} />
                          ))}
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
