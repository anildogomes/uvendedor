import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Package, Search, Plus, Eye, ChevronDown, ShoppingCart, PackageSearch, SlidersHorizontal } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/$slug/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — Uvendedor" }] }),
  component: DashboardPage,
});

type StockFilter = "available" | "all";
type SortOrder = "reference" | "name" | "brand";

const fmtBRL = (n: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);

// Search bar minimalista arredondada
function SearchBar({
  brandOptions,
  selectedBrand,
  onBrandChange,
  query,
  onQueryChange,
  showBrandsDropdown,
}: {
  brandOptions: string[];
  selectedBrand: string;
  onBrandChange: (v: string) => void;
  query: string;
  onQueryChange: (v: string) => void;
  showBrandsDropdown: boolean;
}) {
  return (
    <div className="flex items-stretch w-full max-w-2xl mx-auto rounded-full border border-slate-200 bg-white shadow-sm overflow-hidden focus-within:ring-2 focus-within:ring-slate-200 transition">
      <div className="relative flex items-center pl-5 pr-2">
        {showBrandsDropdown ? (
          <>
            <select
              value={selectedBrand}
              onChange={(e) => onBrandChange(e.target.value)}
              className="appearance-none bg-transparent pr-5 text-sm font-medium text-slate-700 outline-none cursor-pointer"
            >
              <option value="all">Todas as marcas</option>
              {brandOptions.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
            <ChevronDown className="h-3.5 w-3.5 absolute right-2 text-slate-400 pointer-events-none" />
          </>
        ) : (
          <span className="text-sm font-medium text-slate-400 select-none">Todas as marcas</span>
        )}
        {!showBrandsDropdown && <ChevronDown className="h-3.5 w-3.5 text-slate-400 ml-1" />}
      </div>

      <div className="self-center h-5 w-px bg-slate-200" />

      <div className="flex-1 flex items-center px-4">
        <Search className="h-4 w-4 shrink-0 text-slate-400 mr-2" />
        <input
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Buscar produtos..."
          className="flex-1 h-12 bg-transparent text-sm text-slate-700 placeholder:text-slate-400 outline-none"
        />
      </div>

      <div className="flex items-center px-4 text-slate-400">
        <SlidersHorizontal className="h-4 w-4" />
      </div>
    </div>
  );
}

// Linha de produto clean
function ProductRow({ product, slug }: { product: any; slug: string }) {
  const stock = product.stock ?? 0;
  const stockColor =
    stock <= 0 ? "bg-red-50 text-red-600" :
    stock <= 5 ? "bg-amber-50 text-amber-600" :
    "bg-emerald-50 text-emerald-600";

  return (
    <div className="group flex items-center gap-4 px-6 py-3.5 hover:bg-slate-50/70 transition-colors border-b border-slate-100 last:border-b-0">
      <div className="relative shrink-0">
        {product.image_url ? (
          <img
            src={product.image_url}
            alt={product.name}
            className="h-11 w-11 rounded-lg object-cover ring-1 ring-slate-200/80"
          />
        ) : (
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-slate-100">
            <Package className="h-5 w-5 text-slate-300" />
          </div>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          {product.sku && (
            <span className="font-mono text-[10px] font-semibold text-slate-400 uppercase tracking-wide">
              {product.sku}
            </span>
          )}
          {product.brand && (
            <span className="text-[11px] font-medium text-slate-500">• {product.brand}</span>
          )}
        </div>
        <p className="text-sm font-medium text-slate-800 truncate leading-snug">{product.name}</p>
      </div>

      <div className="shrink-0">
        <span className={cn("inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums", stockColor)}>
          {stock <= 0 ? "0 un." : `${stock} un.`}
        </span>
      </div>

      <div className="shrink-0 text-right min-w-[88px]">
        <p className="text-sm font-semibold text-slate-800">
          {product.price != null ? fmtBRL(Number(product.price)) : "—"}
        </p>
      </div>

      <div className="shrink-0 flex items-center gap-1">
        <Button
          asChild
          size="sm"
          variant="ghost"
          className="h-8 w-8 p-0 rounded-lg hover:bg-slate-200"
        >
          <Link to={`/app/${slug}/produtos/${product.id}`}>
            <Eye className="h-4 w-4 text-slate-500" />
          </Link>
        </Button>
        <Button
          asChild
          size="sm"
          variant="ghost"
          className="h-8 w-8 p-0 rounded-lg hover:bg-slate-200"
        >
          <Link to={`/app/${slug}/orders/new`}>
            <ShoppingCart className="h-4 w-4 text-slate-500" />
          </Link>
        </Button>
      </div>
    </div>
  );
}

// Empty state
function EmptyState({ hasFilters }: { hasFilters: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="mb-4 rounded-full bg-slate-100 p-5">
        <PackageSearch className="h-10 w-10 text-slate-300" />
      </div>
      <h3 className="text-base font-semibold text-slate-700">
        {hasFilters ? "Nenhum produto encontrado" : "Comece a buscar"}
      </h3>
      <p className="mt-1.5 text-sm text-slate-400 max-w-sm">
        {hasFilters
          ? "Tente ajustar os filtros ou buscar por outro termo."
          : "Digite no campo acima ou escolha uma marca para começar."}
      </p>
    </div>
  );
}

function DashboardPage() {
  const { slug } = useParams({ from: "/app/$slug/dashboard" });
  const { currentCompanyId } = useAuth();

  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedBrand, setSelectedBrand] = useState("all");
  const [stockFilter, setStockFilter] = useState<StockFilter>("available");
  const [sortOrder, setSortOrder] = useState<SortOrder>("reference");
  const [products, setProducts] = useState<any[]>([]);
  const [allBrands, setAllBrands] = useState<string[]>([]);
  const [filteredBrandOptions, setFilteredBrandOptions] = useState<string[]>([]);
  const [showResults, setShowResults] = useState(false);

  const hasFilters = searchQuery.trim().length > 0 || selectedBrand !== "all";

  useEffect(() => {
    if (!currentCompanyId) return;
    supabase
      .from("products")
      .select("brand")
      .eq("company_id", currentCompanyId)
      .not("brand", "is", null)
      .then(({ data }) => {
        if (data) {
          const unique = [...new Set(data.map((p: any) => p.brand).filter(Boolean))].sort();
          setAllBrands(unique);
          setFilteredBrandOptions(unique);
        }
      });
  }, [currentCompanyId]);

  useEffect(() => {
    if (!currentCompanyId) return;

    // Cenario 1 - estado limpo
    if (!searchQuery.trim() && selectedBrand === "all") {
      setProducts([]);
      setShowResults(false);
      setFilteredBrandOptions(allBrands);
      setLoading(false);
      return;
    }

    setLoading(true);
    setShowResults(true);

    let q = supabase
      .from("products")
      .select("id, name, brand, sku, stock, price, image_url")
      .eq("company_id", currentCompanyId)
      .eq("hidden", false)
      .limit(20);

    if (stockFilter === "available") q = q.gt("stock", 0);
    if (selectedBrand !== "all") q = q.eq("brand", selectedBrand);
    if (searchQuery.trim()) {
      q = q.or(`name.ilike.%${searchQuery}%,sku.ilike.%${searchQuery}%,brand.ilike.%${searchQuery}%,description.ilike.%${searchQuery}%`);
    }

    const orderMap: Record<SortOrder, string> = { reference: "sku", name: "name", brand: "brand" };
    q = q.order(orderMap[sortOrder], { ascending: true });

    q.then(({ data }) => {
      const rows = data ?? [];
      setProducts(rows);
      setLoading(false);

      // Cenario 3: pesquisar restringe dropdown de marcas aos resultados
      if (searchQuery.trim()) {
        const brandsInResults = [...new Set(rows.map((p: any) => p.brand).filter(Boolean))].sort();
        setFilteredBrandOptions(brandsInResults);
      } else {
        // Cenario 2: marca selecionada sem query - todas as marcas
        setFilteredBrandOptions(allBrands);
      }
    });
  }, [currentCompanyId, searchQuery, selectedBrand, stockFilter, sortOrder, allBrands]);

  const handleQueryChange = (value: string) => {
    setSearchQuery(value);
  };

  const handleBrandChange = (value: string) => {
    setSelectedBrand(value);
    // Cenario 2: voltar para "all" sem query esconde resultados
    if (value === "all" && !searchQuery.trim()) {
      setShowResults(false);
      setProducts([]);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-6 pt-16 pb-10">
      <div className="text-center mb-6">
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900">
          O que você procura?
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          Busque por código, descrição, marca ou referência
        </p>
      </div>

      <SearchBar
        brandOptions={filteredBrandOptions}
        selectedBrand={selectedBrand}
        onBrandChange={handleBrandChange}
        query={searchQuery}
        onQueryChange={handleQueryChange}
        showBrandsDropdown={hasFilters || allBrands.length > 0}
      />

      {showResults && (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setStockFilter("available")}
              className={cn(
                "px-3 py-1 rounded-full text-xs font-medium transition",
                stockFilter === "available" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700",
              )}
            >
              Disponíveis
            </button>
            <button
              type="button"
              onClick={() => setStockFilter("all")}
              className={cn(
                "px-3 py-1 rounded-full text-xs font-medium transition",
                stockFilter === "all" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700",
              )}
            >
              Todos
            </button>
          </div>

          <div className="relative inline-flex items-center rounded-full bg-slate-100 px-3 py-1.5">
            <span className="text-xs text-slate-500 mr-1">Ordenar:</span>
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as SortOrder)}
              className="appearance-none bg-transparent pr-4 text-xs font-medium text-slate-700 outline-none cursor-pointer"
            >
              <option value="reference">Referência</option>
              <option value="name">Descrição</option>
              <option value="brand">Marca</option>
            </select>
            <ChevronDown className="h-3 w-3 absolute right-2 text-slate-400 pointer-events-none" />
          </div>

          {products.length > 0 && (
            <span className="ml-auto text-xs text-slate-400">
              {products.length} resultado{products.length !== 1 ? "s" : ""}
            </span>
          )}
        </div>
      )}

      <div className="mt-5">
        {!showResults ? (
          <EmptyState hasFilters={false} />
        ) : (
          <div className="rounded-2xl border border-slate-200/70 bg-white shadow-sm overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <h2 className="text-sm font-semibold text-slate-800">Produtos</h2>
              <Button asChild size="sm" className="rounded-full h-8 px-4 text-xs font-medium bg-slate-900 hover:bg-slate-800">
                <Link to={`/app/${slug}/produtos/cadastrar`}>
                  <Plus className="mr-1 h-3.5 w-3.5" /> Cadastrar
                </Link>
              </Button>
            </div>

            {loading ? (
              <div className="px-6 py-10 text-center text-sm text-slate-400">Carregando...</div>
            ) : products.length === 0 ? (
              <EmptyState hasFilters={true} />
            ) : (
              <div>
                {products.map((p) => (
                  <ProductRow key={p.id} product={p} slug={slug} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
