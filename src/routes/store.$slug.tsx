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
    const { data: company } = await supabase
      .from("companies")
      .select("id, name, slug, logo_url, whatsapp_number")
      .eq("slug", params.slug)
      .maybeSingle();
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
    return { company, products, priceLists: priceLists ?? [] };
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
  const { company, products, priceLists } = Route.useLoaderData();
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

  const filtered = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const base = tokens.length === 0
      ? products
      : products.filter((p: any) => {
          const haystack = [p.name, p.sku, p.brand].filter(Boolean).join(" ").toLowerCase();
          return tokens.every((t) => haystack.includes(t));
        });
    return multiplier === 1 ? base : base.map((p: any) => ({ ...p, price: Number(p.price) * multiplier }));
  }, [products, query, multiplier]);

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-6">
          <div className="flex min-w-0 items-center gap-3">
            {company.logo_url && <img src={company.logo_url} alt={company.name} className="h-10 w-10 shrink-0 rounded object-cover" />}
            <h1 className="truncate text-2xl font-bold">{company.name}</h1>
          </div>
          {company.whatsapp_number && (
            <a
              href={`https://wa.me/${company.whatsapp_number.replace(/\D/g, "")}`}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 text-sm text-primary hover:underline"
            >
              Falar no WhatsApp
            </a>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-10">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-xl font-semibold">Catálogo</h2>
          <div className="flex w-full flex-col gap-2 sm:max-w-md sm:flex-row">
            {priceLists.length > 0 && (
              <Select value={priceListId ?? "__default"} onValueChange={(v) => setPriceListId(v === "__default" ? null : v)}>
                <SelectTrigger className="rounded-full sm:w-48"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__default">Lista: Padrão</SelectItem>
                  {priceLists
                    .filter((pl: any) => pl.name.toLowerCase() !== "padrão")
                    .map((pl: any) => (
                      <SelectItem key={pl.id} value={pl.id}>Lista: {pl.name}</SelectItem>
                    ))}
                </SelectContent>
              </Select>
            )}
            <div className="relative w-full">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por nome, SKU ou marca..."
                aria-label="Buscar produtos"
                className="h-10 w-full rounded-full border border-border bg-background pl-9 pr-3 text-sm outline-none focus:border-primary"
              />
            </div>
          </div>
        </div>
        <div className="mt-3">
          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
            Lista aplicada: {selectedList?.name ?? "Padrão"}
            {selectedList && Number(selectedList.adjustment_percent) > 0 && (
              <> · {selectedList.adjustment_type === "DECREASE" ? "−" : "+"}{Number(selectedList.adjustment_percent)}%</>
            )}
          </span>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
          {filtered.map((p: any) => (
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
          ))}
          {filtered.length === 0 && (
            <p className="col-span-full py-12 text-center text-muted-foreground">
              {products.length === 0
                ? "Esta loja ainda não tem produtos publicados."
                : `Nenhum produto encontrado para "${query}".`}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
