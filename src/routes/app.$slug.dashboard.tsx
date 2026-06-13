import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Search, SlidersHorizontal, Package, Loader2, Check, ChevronRight, MessageCircle, Upload, Store, UserPlus, Sparkles } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Skeleton } from "@/components/ui/skeleton";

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
};

function SearchPage() {
  const { slug } = useParams({ from: "/app/$slug/dashboard" });
  const { currentCompanyId, currentMembership, profile, isOwner } = useAuth();

  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [results, setResults] = useState<Product[] | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!currentCompanyId) return;
    if (debounced.length === 0) {
      setResults(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const q = `%${debounced}%`;
    supabase
      .from("products")
      .select("id, name, sku, brand, category, price, stock")
      .eq("company_id", currentCompanyId)
      .or(`name.ilike.${q},sku.ilike.${q},brand.ilike.${q},description.ilike.${q}`)
      .order("name")
      .limit(50)
      .then(({ data }) => {
        if (!cancelled) {
          setResults((data as Product[]) ?? []);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [debounced, currentCompanyId]);

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return "Bom dia";
    if (h < 18) return "Boa tarde";
    return "Boa noite";
  }, []);

  return (
    <div className="mx-auto w-full max-w-5xl px-6 pt-10 pb-16">
      {isOwner && <ActivationChecklist slug={slug} companyId={currentCompanyId} />}

      <div className="mt-10 flex flex-col items-center">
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

      <div className="mt-8 w-full max-w-2xl">
        <label htmlFor="product-search" className="sr-only">Buscar produtos</label>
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
            className="mr-2 grid h-10 w-10 place-items-center rounded-full text-muted-foreground transition hover:bg-accent"
          >
            <SlidersHorizontal className="h-4.5 w-4.5" />
          </button>
        </div>
        <p className="mt-3 text-center text-xs text-muted-foreground">
          Dica: experimente um SKU, nome ou marca. A busca acontece enquanto você digita.
        </p>
      </div>

      <div className="mt-10 w-full max-w-3xl">
        {debounced.length === 0 ? (
          <EmptyHint />
        ) : loading ? (
          <ResultsSkeleton />
        ) : results && results.length > 0 ? (
          <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-background">
            {results.map((p) => (
              <li key={p.id} className="flex items-center gap-4 px-5 py-4 transition hover:bg-muted/40">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                  <Package className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{p.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {p.sku}{p.brand ? ` · ${p.brand}` : ""}{p.category ? ` · ${p.category}` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold">
                    {new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(p.price))}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {p.stock ?? 0} em estoque
                  </p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-center text-sm text-muted-foreground">
            Nenhum produto encontrado para "<span className="text-foreground">{debounced}</span>".
          </p>
        )}
      </div>
    </div>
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
