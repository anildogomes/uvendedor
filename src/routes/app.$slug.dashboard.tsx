import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Loader2, Package, Search, Plus, Eye, ChevronDown, ShoppingCart, PackageSearch } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/$slug/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — Uvendedor" }] }),
  component: DashboardPage,
});

type StockFilter = "available" | "all";
type SortOrder = "reference" | "name" | "brand";

const fmtBRL = (n: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);

// ——— Pill seletável com círculo laranja ———
function FilterPill({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition-all cursor-pointer select-none",
        active
          ? "text-white shadow-sm"
          : "text-slate-600 hover:bg-slate-200/70",
      )}
      style={active ? { backgroundColor: "#D9A46A" } : { backgroundColor: "#f1f3f7" }}
    >
      <span
        className="h-4 w-4 shrink-0 rounded-full border-2 flex items-center justify-center transition-all"
        style={{
          borderColor: active ? "#fff" : "#D9A46A",
          backgroundColor: active ? "#1b2a4a" : "transparent",
        }}
      >
        {active && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
      </span>
      {label}
    </button>
  );
}

// ——— Seletor de ordenação com dropdown ———
function SortSelect({
  value,
  onChange,
}: {
  value: SortOrder;
  onChange: (v: SortOrder) => void;
}) {
  const options: { value: SortOrder; label: string }[] = [
    { value: "reference", label: "Referência" },
    { value: "name", label: "Descrição" },
    { value: "brand", label: "Marca" },
  ];
  const active = options.find((o) => o.value === value)!;

  return (
    <div
      className="relative inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition-all"
      style={{ backgroundColor: value ? "#D9A46A" : "#f1f3f7", color: value ? "#fff" : "#64748b" }}
    >
      <span>Ordenar: <span className="font-semibold">{active.label}</span></span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as SortOrder)}
        className="absolute inset-0 cursor-pointer appearance-none opacity-0"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
      <ChevronDown className="h-3.5 w-3.5 shrink-0" style={{ color: value ? "#fff" : "#94a3b8" }} />
    </div>
  );
}

// ——— Barra de busca elegante ———
function SearchBar({
  brandOptions,
  selectedBrand,
  onBrandChange,
  query,
  onQueryChange,
}: {
  brandOptions: string[];
  selectedBrand: string;
  onBrandChange: (v: string) => void;
  query: string;
  onQueryChange: (v: string) => void;
}) {
  return (
    <div
      className="flex items-stretch overflow-hidden rounded-2xl shadow-lg border border-slate-200/60"
      style={{ backgroundColor: "#fff", maxWidth: 720, width: "100%" }}
    >
      {/* Dropdown de marcas */}
      <div className="relative flex items-center border-r border-slate-100 px-4 py-3">
        <select
          value={selectedBrand}
          onChange={(e) => onBrandChange(e.target.value)}
          className="appearance-none bg-transparent pr-6 font-semibold text-sm outline-none cursor-pointer"
          style={{ color: "#1b2a4a" }}
        >
          <option value="all">Todas as marcas</option>
          {brandOptions.map((b) => (
            <option key={b} value={b}>{b}</option>
          ))}
        </select>
        <ChevronDown className="h-3.5 w-3.5 absolute right-3 text-slate-400 pointer-events-none" />
      </div>

      {/* Input central */}
      <div className="flex-1 flex items-center px-4 py-3">
        <Search className="h-4 w-4 shrink-0 text-slate-300 mr-2.5" />
        <input
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Busque por código, descrição, marca ou referência"
          className="flex-1 h-5 bg-transparent text-sm text-slate-700 placeholder:text-slate-400 outline-none"
        />
      </div>

      {/* Botão buscar */}
      <button
        type="button"
        onClick={() => {}}
        className="flex items-center justify-center rounded-r-xl px-6 py-3 transition-opacity hover:opacity-90"
        style={{ backgroundColor: "#1b2a4a" }}
        aria-label="Buscar"
      >
        <Search className="h-4 w-4 text-white" />
      </button>
    </div>
  );
}

// ——— Skeleton de produto ———
function ProductSkeleton() {
  return (
    <div className="flex items-center gap-4 p-4 border-b border-slate-100 animate-pulse">
      <div className="h-14 w-14 rounded-xl bg-slate-200 shrink-0" />
      <div className="flex-1 space-y-2">
        <div className="h-3 w-20 rounded bg-slate-200" />
        <div className="h-4 w-48 rounded bg-slate-200" />
      </div>
      <div className="h-5 w-16 rounded-full bg-slate-200" />
      <div className="h-4 w-16 rounded bg-slate-200" />
    </div>
  );
}

// ——— Card de produto elegante ———
function ProductCard({ product, slug }: { product: any; slug: string }) {
  const stock = product.stock ?? 0;
  const stockColor =
    stock <= 0 ? "bg-red-50 text-red-600" :
    stock <= 5 ? "bg-amber-50 text-amber-600" :
    "bg-emerald-50 text-emerald-600";

  return (
    <div className="group flex items-center gap-4 p-4 hover:bg-slate-50/80 transition-colors border-b border-slate-100">
      {/* Imagem */}
      <div className="relative shrink-0">
        {product.image_url ? (
          <img
            src={product.image_url}
            alt={product.name}
            className="h-14 w-14 rounded-xl object-cover ring-1 ring-slate-200/80"
          />
        ) : (
          <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-slate-100">
            <Package className="h-6 w-6 text-slate-300" />
          </div>
        )}
        {stock <= 0 && (
          <div className="absolute -top-1 -right-1 rounded-full bg-red-500 text-white text-[9px] font-bold px-1.5 py-0.5">
            ESGOTADO
          </div>
        )}
      </div>

      {/* Info */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-0.5">
          {product.sku && (
            <span className="font-mono text-[10px] font-semibold text-slate-400 uppercase tracking-wide">
              {product.sku}
            </span>
          )}
        </div>
        <p className="text-sm font-semibold text-slate-800 truncate leading-tight">{product.name}</p>
        {product.brand && (
          <span className="inline-block mt-1 text-xs font-medium text-slate-500">{product.brand}</span>
        )}
      </div>

      {/* Estoque */}
      <div className="shrink-0 text-right">
        <span className={cn("inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold tabular-nums", stockColor)}>
          {stock <= 0 ? "0 un." : `${stock} un.`}
        </span>
      </div>

      {/* Preço */}
      <div className="shrink-0 text-right min-w-[80px]">
        <p className="text-sm font-bold text-slate-800">
          {product.price != null ? fmtBRL(Number(product.price)) : "—"}
        </p>
      </div>

      {/* Ações */}
      <div className="shrink-0 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
        <Button
          asChild
          size="sm"
          variant="ghost"
          className="h-8 w-8 p-0 rounded-lg hover:bg-slate-200 transition-colors"
        >
          <Link to={`/app/${slug}/produtos/${product.id}`} title="Ver produto">
            <Eye className="h-4 w-4 text-slate-500" />
          </Link>
        </Button>
        <Button
          asChild
          size="sm"
          variant="ghost"
          className="h-8 w-8 p-0 rounded-lg hover:bg-slate-200 transition-colors"
        >
          <Link to={`/app/${slug}/orders/new`} title="Fazer pedido">
            <ShoppingCart className="h-4 w-4 text-slate-500" />
          </Link>
        </Button>
      </div>
    </div>
  );
}

// ——— Empty state ———
function EmptyState({ hasFilters }: { hasFilters: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <div className="mb-6 rounded-full bg-slate-100 p-6">
        <PackageSearch className="h-12 w-12 text-slate-300" />
      </div>
      <h3 className="text-base font-semibold text-slate-700">
        {hasFilters ? "Nenhum produto encontrado" : "Comece a buscar"}
      </h3>
      <p className="mt-2 text-sm text-slate-400 max-w-sm">
        {hasFilters
          ? "Tente ajustar os filtros ou buscar por outro termo."
          : "Digite no campo acima ou selecione uma marca para ver os produtos."}
      </p>
    </div>
  );
}

// ——— Página ———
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

  // Fetch todas as marcas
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
          setAllBrands(unique as string[]);
          setFilteredBrandOptions(unique as string[]);
        }
      });
  }, [currentCompanyId]);

  // Fetch products
  useEffect(() => {
    if (!currentCompanyId) return;

    if (!searchQuery.trim() && selectedBrand === "all") {
      setProducts([]);
      setShowResults(false);
      return;
    }

    setLoading(true);
    let query = supabase
      .from("products")
      .select("id, name, brand, sku, stock, price, image_url")
      .eq("company_id", currentCompanyId)
      .eq("hidden", false)
      .limit(20);

    if (stockFilter === "available") query = query.gt("stock", 0);
    if (selectedBrand !== "all") query = query.eq("brand", selectedBrand);
    if (searchQuery.trim()) {
      query = query.or(`name.ilike.%${searchQuery}%,sku.ilike.%${searchQuery}%,brand.ilike.%${searchQuery}%`);
    }

    const orderMap: Record<SortOrder, string> = { reference: "sku", name: "name", brand: "brand" };
    query = query.order(orderMap[sortOrder], { ascending: true });

    setShowResults(true);
    query.then(({ data }) => {
      setProducts(data ?? []);
      setLoading(false);

      if (searchQuery.trim()) {
        const brandsInResults = [...new Set((data ?? []).map((p: any) => p.brand).filter(Boolean) as string[])].sort();
        setFilteredBrandOptions(brandsInResults);
      } else {
        setFilteredBrandOptions(allBrands);
      }
    });
  }, [currentCompanyId, searchQuery, selectedBrand, stockFilter, sortOrder, allBrands]);

  const resetToInitial = () => {
    setSelectedBrand("all");
    setFilteredBrandOptions(allBrands);
    setSearchQuery("");
    setProducts([]);
    setShowResults(false);
  };

  const handleQueryChange = (value: string) => {
    setSearchQuery(value);
    if (!value.trim() && selectedBrand === "all") {
      resetToInitial();
    } else {
      setShowResults(true);
    }
  };

  const handleBrandChange = (value: string) => {
    setSelectedBrand(value);
    if (value === "all" && !searchQuery.trim()) {
      resetToInitial();
    } else {
      setShowResults(true);
    }
  };

  const hasFilters = searchQuery.trim() || selectedBrand !== "all";

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">
      {/* Hero */}
      <div
        className="mb-8 rounded-2xl px-6 py-12 text-center relative overflow-hidden"
        style={{
          background: "linear-gradient(135deg, #1b2a4a 0%, #2d4a7c 50%, #1b2a4a 100%)",
        }}
      >
        {/* Padrão decorativo */}
        <div className="absolute inset-0 opacity-5">
          <div className="absolute top-4 left-8 w-32 h-32 rounded-full border-2 border-white" />
          <div className="absolute bottom-6 right-12 w-24 h-24 rounded-full border border-white" />
          <div className="absolute top-1/2 left-1/4 w-16 h-16 rounded-full border border-white" />
        </div>
        <div className="relative">
          <h1
            className="text-3xl font-bold tracking-tight text-white"
            style={{ fontFamily: "Georgia, Times, serif" }}
          >
            O que você procura?
          </h1>
          <p className="mt-2 text-sm text-slate-300">
            Busque por código, descrição, marca ou referência
          </p>
        </div>
      </div>

      {/* Barra de busca */}
      <div className="mb-6 flex justify-center">
        <SearchBar
          brandOptions={filteredBrandOptions}
          selectedBrand={selectedBrand}
          onBrandChange={handleBrandChange}
          query={searchQuery}
          onQueryChange={handleQueryChange}
        />
      </div>

      {/* Filtros */}
      {showResults && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          {/* Estoque */}
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-slate-500">Estoque:</span>
            <FilterPill
              label="Disponíveis"
              active={stockFilter === "available"}
              onClick={() => setStockFilter("available")}
            />
            <FilterPill
              label="Todos"
              active={stockFilter === "all"}
              onClick={() => setStockFilter("all")}
            />
          </div>

          {/* Ordenar */}
          <div className="flex items-center gap-2">
            <SortSelect value={sortOrder} onChange={setSortOrder} />
          </div>

          {/* Resultado count */}
          {products.length > 0 && (
            <span className="ml-auto text-sm text-slate-400">
              {products.length} resultado{products.length !== 1 ? "s" : ""}
            </span>
          )}
        </div>
      )}

      {/* Resultados */}
      {showResults ? (
        <div className="rounded-2xl border border-slate-200/70 bg-white shadow-sm overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-800">Produtos</h2>
            </div>
            <Button asChild size="sm" className="rounded-xl h-9 px-4 text-sm font-medium bg-[#1b2a4a] hover:bg-[#2d4a7c]">
              <Link to={`/app/${slug}/produtos/cadastrar`}>
                <Plus className="mr-1.5 h-4 w-4" /> Cadastrar
              </Link>
            </Button>
          </div>

          {/* Lista */}
          {loading ? (
            <div>
              {[...Array(5)].map((_, i) => <ProductSkeleton key={i} />)}
            </div>
          ) : products.length === 0 ? (
            <EmptyState hasFilters={hasFilters} />
          ) : (
            <div>
              {products.map((p) => (
                <ProductCard key={p.id} product={p} slug={slug} />
              ))}
            </div>
          )}
        </div>
      ) : (
        <EmptyState hasFilters={false} />
      )}
    </div>
  );
}
