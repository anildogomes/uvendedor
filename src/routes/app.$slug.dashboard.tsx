import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Package,
  Plus,
  Eye,
  ShoppingCart,
  PackageSearch,
  LayoutGrid,
  List,
  FileText,
  Check,
  EyeOff,
  Search,
  ChevronDown,
  SlidersHorizontal,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { generateCatalogPdf } from "@/lib/catalog-pdf";
import { toast } from "sonner";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

export const Route = createFileRoute("/app/$slug/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — Uvendedor" }] }),
  component: DashboardPage,
});

type StockFilter = "available" | "all";
type SortOrder = "reference" | "name" | "brand";
type ViewMode = "grid" | "list";

type PriceList = {
  id: string;
  name: string;
  adjustment_type: string | null;
  adjustment_percent: number | null;
};

type FilterOptions = {
  hidePrices: boolean;
  priceListId: string | null;
};

const fmtBRL = (n: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);

function applyPriceAdjustment(basePrice: number, priceList: PriceList | null): number {
  if (!priceList || !priceList.adjustment_percent) return basePrice;
  const pct = Math.abs(Number(priceList.adjustment_percent));
  const adjType = (priceList.adjustment_type || "").toUpperCase();
  const isIncrease = adjType === "INCREASE" || adjType === "INCREMENT";
  if (isIncrease) return basePrice * (1 + pct / 100);
  return basePrice * (1 - pct / 100);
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
  const [companyData, setCompanyData] = useState<{
    name: string;
    logo_url: string | null;
  } | null>(null);
  const [selectedBrand, setSelectedBrand] = useState("all");
  const [stockFilter, setStockFilter] = useState<StockFilter>("available");
  const [sortOrder, setSortOrder] = useState<SortOrder>("reference");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [products, setProducts] = useState<any[]>([]);
  const [allBrands, setAllBrands] = useState<string[]>([]);
  const [filteredBrandOptions, setFilteredBrandOptions] = useState<string[]>([]);
  const [showResults, setShowResults] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [filterOptions, setFilterOptions] = useState<FilterOptions>({
    hidePrices: false,
    priceListId: null,
  });
  const [priceLists, setPriceLists] = useState<PriceList[]>([]);

  const selectedPriceList =
    priceLists.find((p) => p.id === filterOptions.priceListId) ?? null;

  useEffect(() => {
    if (!currentCompanyId) return;
    Promise.all([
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
        }),
      supabase
        .from("price_lists")
        .select("id, name, adjustment_type, adjustment_percent")
        .eq("company_id", currentCompanyId)
        .then(({ data }) => {
          if (data) setPriceLists(data as PriceList[]);
        }),
      supabase
        .from("companies")
        .select("name, logo_url")
        .eq("id", currentCompanyId)
        .single()
        .then(({ data }) => {
          if (data) setCompanyData({ name: data.name, logo_url: data.logo_url });
        }),
    ]);
  }, [currentCompanyId]);

  useEffect(() => {
    if (!currentCompanyId) return;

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
      .eq("hidden", false);

    if (stockFilter === "available") q = q.gt("stock", 0);
    if (selectedBrand !== "all") q = q.eq("brand", selectedBrand);
    if (searchQuery.trim()) {
      q = q.or(
        `name.ilike.%${searchQuery}%,sku.ilike.%${searchQuery}%,brand.ilike.%${searchQuery}%,description.ilike.%${searchQuery}%`,
      );
    }

    const orderMap: Record<SortOrder, string> = {
      reference: "sku",
      name: "name",
      brand: "brand",
    };
    q = q.order(orderMap[sortOrder], { ascending: true });

    q.then(({ data }) => {
      const rows = data ?? [];
      setProducts(rows);
      setLoading(false);

      if (searchQuery.trim()) {
        const brandsInResults = [
          ...new Set(rows.map((p: any) => p.brand).filter(Boolean)),
        ].sort();
        setFilteredBrandOptions(brandsInResults);
      } else {
        setFilteredBrandOptions(allBrands);
      }
    });
  }, [currentCompanyId, searchQuery, selectedBrand, stockFilter, sortOrder, allBrands]);

  const handleQueryChange = (value: string) => {
    setSearchQuery(value);
  };

  const handleBrandChange = (value: string) => {
    setSelectedBrand(value);
    if (value === "all" && !searchQuery.trim()) {
      setShowResults(false);
      setProducts([]);
    }
  };

  const handleExportPdf = async () => {
    if (products.length === 0) {
      toast.error("Nenhum produto para exportar.");
      return;
    }
    setExportingPdf(true);
    try {
      await generateCatalogPdf(products, "grid", {
        title: companyData?.name || "Catálogo",
        company: {
          name: companyData?.name || "",
          logoUrl: companyData?.logo_url || "",
        },
        hidePrices: filterOptions.hidePrices,
        priceList: selectedPriceList,
      });
      toast.success("PDF gerado com sucesso!");
    } catch (err) {
      toast.error("Falha ao gerar o PDF.");
      console.error(err);
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 sm:px-6 pt-16 pb-10">
      {/* Title */}
      <div className="bg-[#f4f6fa] rounded-2xl px-6 sm:px-8 py-8 sm:py-10 mb-5 text-center">
        <h1
          className="text-2xl sm:text-3xl font-bold tracking-tight"
          style={{ fontFamily: "Georgia, 'Times New Roman', serif", color: "#1b2a4a" }}
        >
          O que você procura?
        </h1>
      </div>

      {/* Search bar - main element */}
      <div className="relative rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden focus-within:ring-2 focus-within:ring-slate-200 transition mb-3">
        {/* Search row */}
        <div className="flex items-center w-full">
          {/* Brand dropdown */}
          <div className="flex items-center bg-[#eef0f4] px-3 border-r border-slate-200 h-12 sm:h-14">
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="flex items-center gap-1 text-xs sm:text-sm font-bold text-slate-700 hover:text-slate-900 transition-colors whitespace-nowrap"
                >
                  <span className="truncate max-w-[70px] sm:max-w-[100px]">
                    {selectedBrand === "all" ? "Todas" : selectedBrand}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-64 p-0" align="start">
                <Command>
                  <CommandInput placeholder="Buscar marca..." className="h-9" />
                  <CommandList>
                    <CommandEmpty>Nenhuma marca encontrada.</CommandEmpty>
                    <CommandGroup>
                      <CommandItem
                        value="all"
                        onSelect={() => onBrandChange("all")}
                        className="flex items-center justify-between"
                      >
                        <span>Todas as marcas</span>
                        {selectedBrand === "all" && (
                          <Check className="h-4 w-4 text-primary" />
                        )}
                      </CommandItem>
                      {filteredBrandOptions.map((brand) => (
                        <CommandItem
                          key={brand}
                          value={brand}
                          onSelect={() => handleBrandChange(brand)}
                          className="flex items-center justify-between"
                        >
                          <span>{brand}</span>
                          {selectedBrand === brand && (
                            <Check className="h-4 w-4 text-primary" />
                          )}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </div>

          {/* Search input */}
          <div className="flex-1 flex items-center px-3">
            <Search className="h-4 w-4 shrink-0 text-slate-400 mr-2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => handleQueryChange(e.target.value)}
              placeholder="Código, descrição, marca, referência..."
              className="flex-1 h-12 sm:h-14 bg-transparent text-sm sm:text-base text-slate-700 placeholder:text-slate-400 outline-none"
            />
          </div>

          {/* Filter button */}
          <div className="flex items-center gap-1 px-3 border-l border-slate-100">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="relative flex items-center justify-center w-10 h-10 rounded-lg hover:bg-slate-100 transition-colors"
                >
                  <SlidersHorizontal className="h-4 w-4 text-slate-500" />
                  {(filterOptions.hidePrices || filterOptions.priceListId) && (
                    <span className="absolute -top-0.5 -right-0.5 flex h-2 w-2">
                      <span className="absolute inline-flex h-full w-full rounded-full bg-blue-500 opacity-75 animate-ping" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-blue-500" />
                    </span>
                  )}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuLabel className="text-xs font-semibold text-slate-400 uppercase tracking-wide">
                  Opções de visualização
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="flex items-center justify-between cursor-pointer"
                  onSelect={(e) => e.preventDefault()}
                >
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium">Ocultar preços</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setFilterOptions({
                        ...filterOptions,
                        hidePrices: !filterOptions.hidePrices,
                      })
                    }
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 ${
                      filterOptions.hidePrices ? "bg-blue-500" : "bg-slate-200"
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
                        filterOptions.hidePrices ? "translate-x-5" : "translate-x-1"
                      }`}
                    />
                  </button>
                </DropdownMenuItem>
                {priceLists.length > 0 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel className="text-xs font-semibold text-slate-400 uppercase tracking-wide">
                      Lista de preços do cliente
                    </DropdownMenuLabel>
                    <DropdownMenuItem
                      className="flex items-center justify-between cursor-pointer"
                      onSelect={(e) => {
                        e.preventDefault();
                        setFilterOptions({ ...filterOptions, priceListId: null });
                      }}
                    >
                      <div className="flex flex-col">
                        <span className="text-sm">Padrão</span>
                        <span className="text-[10px] text-muted-foreground">
                          Preços sem ajuste
                        </span>
                      </div>
                      {!filterOptions.priceListId && (
                        <Check className="h-4 w-4 text-blue-500" />
                      )}
                    </DropdownMenuItem>
                    {priceLists.map((pl) => {
                      const pctVal = Math.abs(Number(pl.adjustment_percent) || 0);
                      const isIncrease =
                        pl.adjustment_type?.toLowerCase() === "increase" ||
                        pl.adjustment_type?.toLowerCase() === "increment";
                      const pct =
                        pctVal > 0 ? `${isIncrease ? "+" : "-"}${pctVal}%` : "";
                      return (
                        <DropdownMenuItem
                          key={pl.id}
                          className="flex items-center justify-between cursor-pointer"
                          onSelect={(e) => {
                            e.preventDefault();
                            setFilterOptions({ ...filterOptions, priceListId: pl.id });
                          }}
                        >
                          <div className="flex flex-col">
                            <span className="text-sm">{pl.name}</span>
                            {pct && (
                              <span className="text-[10px] text-muted-foreground">{pct}</span>
                            )}
                          </div>
                          {filterOptions.priceListId === pl.id && (
                            <Check className="h-4 w-4 text-blue-500" />
                          )}
                        </DropdownMenuItem>
                      );
                    })}
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Filter row - compact pills */}
        <div className="flex items-center gap-2 px-3 py-2 border-t border-slate-100 bg-slate-50/50 overflow-x-auto">
          {/* Estoque */}
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide whitespace-nowrap">Estoque:</span>
            <div className="flex items-center bg-white rounded-full border border-slate-200 p-0.5">
              <button
                type="button"
                onClick={() => setStockFilter("available")}
                className={cn(
                  "px-2 py-1 rounded-full text-[10px] font-medium transition-all whitespace-nowrap",
                  stockFilter === "available"
                    ? "bg-slate-900 text-white"
                    : "text-slate-500 hover:text-slate-700",
                )}
              >
                Disponíveis
              </button>
              <button
                type="button"
                onClick={() => setStockFilter("all")}
                className={cn(
                  "px-2 py-1 rounded-full text-[10px] font-medium transition-all whitespace-nowrap",
                  stockFilter === "all"
                    ? "bg-slate-900 text-white"
                    : "text-slate-500 hover:text-slate-700",
                )}
              >
                Todos
              </button>
            </div>
          </div>

          {/* Ordenar */}
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide whitespace-nowrap">Ordenar:</span>
            <div className="flex items-center bg-white rounded-full border border-slate-200 p-0.5">
              <button
                type="button"
                onClick={() => setSortOrder("reference")}
                className={cn(
                  "px-2 py-1 rounded-full text-[10px] font-medium transition-all whitespace-nowrap",
                  sortOrder === "reference"
                    ? "bg-slate-900 text-white"
                    : "text-slate-500 hover:text-slate-700",
                )}
              >
                Ref.
              </button>
              <button
                type="button"
                onClick={() => setSortOrder("name")}
                className={cn(
                  "px-2 py-1 rounded-full text-[10px] font-medium transition-all whitespace-nowrap",
                  sortOrder === "name"
                    ? "bg-slate-900 text-white"
                    : "text-slate-500 hover:text-slate-700",
                )}
              >
                Nome
              </button>
              <button
                type="button"
                onClick={() => setSortOrder("brand")}
                className={cn(
                  "px-2 py-1 rounded-full text-[10px] font-medium transition-all whitespace-nowrap",
                  sortOrder === "brand"
                    ? "bg-slate-900 text-white"
                    : "text-slate-500 hover:text-slate-700",
                )}
              >
                Marca
              </button>
            </div>
          </div>

          {/* Lista de preços */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex items-center gap-1 text-[10px] font-semibold text-slate-500 uppercase tracking-wide whitespace-nowrap bg-white rounded-full border border-slate-200 px-2.5 py-1 hover:border-slate-300 hover:text-slate-700 transition-colors shrink-0"
              >
                {selectedPriceList ? (
                  <>
                    <span>{selectedPriceList.name}</span>
                    <span className="text-blue-500 normal-case font-bold">
                      {(() => {
                        const pctVal = Math.abs(Number(selectedPriceList.adjustment_percent) || 0);
                        const isIncrease =
                          selectedPriceList.adjustment_type?.toLowerCase() === "increase" ||
                          selectedPriceList.adjustment_type?.toLowerCase() === "increment";
                        return pctVal > 0 ? `${isIncrease ? "+" : "-"}${pctVal}%` : "";
                      })()}
                    </span>
                  </>
                ) : (
                  <span>Lista: Padrão</span>
                )}
                <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52">
              <DropdownMenuItem
                className="flex items-center justify-between cursor-pointer"
                onSelect={(e) => e.preventDefault()}
                onClick={() => setFilterOptions({ ...filterOptions, priceListId: null })}
              >
                <span className="text-sm">Padrão</span>
                {!filterOptions.priceListId && (
                  <Check className="h-4 w-4 text-blue-500" />
                )}
              </DropdownMenuItem>
              {priceLists.map((pl) => (
                <DropdownMenuItem
                  key={pl.id}
                  className="flex items-center justify-between cursor-pointer"
                  onSelect={(e) => e.preventDefault()}
                  onClick={() => setFilterOptions({ ...filterOptions, priceListId: pl.id })}
                >
                  <div className="flex flex-col">
                    <span className="text-sm">{pl.name}</span>
                    {(() => {
                      const pctVal = Math.abs(Number(pl.adjustment_percent) || 0);
                      const isIncrease =
                        pl.adjustment_type?.toLowerCase() === "increase" ||
                        pl.adjustment_type?.toLowerCase() === "increment";
                      const pct = pctVal > 0 ? `${isIncrease ? "+" : "-"}${pctVal}%` : "";
                      return pct ? (
                        <span className="text-[10px] text-muted-foreground">{pct}</span>
                      ) : null;
                    })()}
                  </div>
                  {filterOptions.priceListId === pl.id && (
                    <Check className="h-4 w-4 text-blue-500" />
                  )}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Results controls */}
      {showResults && (
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            {/* Toggle Grade / Lista */}
            <div className="inline-flex rounded-full bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                className={cn(
                  "p-1.5 rounded-full transition",
                  viewMode === "grid"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-400 hover:text-slate-600",
                )}
                title="Grade"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={cn(
                  "p-1.5 rounded-full transition",
                  viewMode === "list"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-400 hover:text-slate-600",
                )}
                title="Lista"
              >
                <List className="h-3.5 w-3.5" />
              </button>
            </div>

            {products.length > 0 && (
              <span className="text-xs text-slate-400">
                {products.length} resultado{products.length !== 1 ? "s" : ""}
              </span>
            )}
          </div>

          {/* Botão Ver em PDF */}
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={exportingPdf || products.length === 0}
            className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200 hover:text-slate-800 transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <FileText className="h-3.5 w-3.5" />
            {exportingPdf ? "Gerando..." : "Ver em PDF"}
          </button>
        </div>
      )}

      {/* Products section */}
      <div>
        {!showResults ? (
          <EmptyState hasFilters={false} />
        ) : (
          <div className="rounded-xl sm:rounded-2xl border border-slate-200/70 bg-white shadow-sm overflow-hidden">
            <div className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-100">
              <h2 className="text-xs sm:text-sm font-semibold text-slate-800">Produtos</h2>
              <Button
                asChild
                size="sm"
                className="rounded-full h-8 px-4 text-xs font-medium bg-slate-900 hover:bg-slate-800"
              >
                <Link to="/app/$slug/produtos/cadastrar" params={{ slug }}>
                  <Plus className="mr-1 h-3.5 w-3.5" /> Cadastrar
                </Link>
              </Button>
            </div>

            {loading ? (
              <div className="px-6 py-10 text-center text-sm text-slate-400">
                Carregando...
              </div>
            ) : products.length === 0 ? (
              <EmptyState hasFilters={true} />
            ) : viewMode === "grid" ? (
              <div className="p-2 sm:p-4">
                <div className="grid grid-cols-2 gap-2 sm:gap-3">
                  {products.map((p) => (
                    <ProductCardGrid
                      key={p.id}
                      product={p}
                      slug={slug}
                      hidePrices={filterOptions.hidePrices}
                      priceList={selectedPriceList}
                    />
                  ))}
                </div>
              </div>
            ) : (
              <div>
                {products.map((p) => (
                  <ProductRow
                    key={p.id}
                    product={p}
                    slug={slug}
                    hidePrices={filterOptions.hidePrices}
                    priceList={selectedPriceList}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// Product row in list view
function ProductRow({
  product,
  slug,
  hidePrices,
  priceList,
}: {
  product: any;
  slug: string;
  hidePrices: boolean;
  priceList: PriceList | null;
}) {
  const stock = product.stock ?? 0;
  const stockColor =
    stock <= 0
      ? "bg-red-50 text-red-600"
      : stock <= 5
        ? "bg-amber-50 text-amber-600"
        : "bg-emerald-50 text-emerald-600";

  const displayPrice =
    product.price != null
      ? applyPriceAdjustment(Number(product.price), priceList)
      : null;

  return (
    <div className="group flex items-center gap-2 sm:gap-4 px-3 sm:px-6 py-3 hover:bg-slate-50/70 transition-colors border-b border-slate-100 last:border-b-0">
      <div className="relative shrink-0">
        {product.image_url ? (
          <img
            src={product.image_url}
            alt={product.name}
            className="h-10 w-10 sm:h-11 sm:w-11 rounded-lg object-cover ring-1 ring-slate-200/80"
          />
        ) : (
          <div className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-lg bg-slate-100">
            <Package className="h-4 w-4 sm:h-5 sm:w-5 text-slate-300" />
          </div>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1 sm:gap-2">
          {product.sku && (
            <span className="font-mono text-[9px] sm:text-[10px] font-semibold text-slate-400 uppercase tracking-wide truncate max-w-[60px] sm:max-w-none">
              {product.sku}
            </span>
          )}
          {product.brand && (
            <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 hidden sm:inline">• {product.brand}</span>
          )}
        </div>
        <p className="text-xs sm:text-sm font-medium text-slate-800 truncate leading-snug">{product.name}</p>
        {product.brand && (
          <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 sm:hidden">{product.brand}</span>
        )}
      </div>

      <div className="shrink-0 hidden xs:flex">
        <span
          className={cn(
            "inline-flex items-center rounded-full px-2 py-0.5 sm:px-2.5 sm:py-1 text-[10px] sm:text-xs font-semibold tabular-nums",
            stockColor,
          )}
        >
          {stock <= 0 ? "0" : `${stock}`}
        </span>
      </div>

      <div className="shrink-0 text-right min-w-[70px] sm:min-w-[88px]">
        {hidePrices ? (
          <span className="text-[10px] sm:text-xs text-slate-400 italic">oculto</span>
        ) : (
          <p className="text-xs sm:text-sm font-semibold text-slate-800">
            {displayPrice != null ? fmtBRL(displayPrice) : "—"}
          </p>
        )}
      </div>

      <div className="shrink-0 flex items-center gap-0.5 sm:gap-1">
        <Button
          asChild
          size="sm"
          variant="ghost"
          className="h-7 w-7 sm:h-8 sm:w-8 p-0 rounded-lg hover:bg-slate-200"
        >
          <Link
            to="/app/$slug/produtos/$productId"
            params={{ slug, productId: String(product.id) }}
          >
            <Eye className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-slate-500" />
          </Link>
        </Button>
        <Button
          asChild
          size="sm"
          variant="ghost"
          className="h-7 w-7 sm:h-8 sm:w-8 p-0 rounded-lg hover:bg-slate-200"
        >
          <Link to="/app/$slug/orders/new" params={{ slug }}>
            <ShoppingCart className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-slate-500" />
          </Link>
        </Button>
      </div>
    </div>
  );
}

// Product card in grid view
function ProductCardGrid({
  product,
  slug,
  hidePrices,
  priceList,
}: {
  product: any;
  slug: string;
  hidePrices: boolean;
  priceList: PriceList | null;
}) {
  const stock = product.stock ?? 0;
  const stockColor =
    stock <= 0 ? "text-red-600" : stock <= 5 ? "text-amber-600" : "text-emerald-600";
  const out = stock <= 0;

  const displayPrice =
    product.price != null
      ? applyPriceAdjustment(Number(product.price), priceList)
      : null;

  return (
    <div className="group flex flex-col overflow-hidden rounded-lg sm:rounded-xl border border-slate-200 bg-white hover:shadow-md transition-shadow">
      <div className="relative aspect-square w-full overflow-hidden bg-slate-50">
        {product.image_url ? (
          <img
            src={product.image_url}
            alt={product.name}
            className="h-full w-full object-cover transition group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <Package className="h-10 w-10 sm:h-12 sm:w-12 text-slate-200" />
          </div>
        )}
        {out && (
          <span className="absolute left-1.5 top-1.5 sm:left-2 sm:top-2 rounded-full bg-slate-900/80 px-1.5 py-0.5 text-[9px] sm:text-[10px] font-medium text-white">
            Esgotado
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-0.5 sm:gap-1 p-2 sm:p-3">
        {product.sku && (
          <span className="font-mono text-[9px] sm:text-[10px] font-semibold text-slate-400 uppercase tracking-wide truncate">
            {product.sku}
          </span>
        )}
        <p className="text-xs sm:text-sm font-medium text-slate-800 line-clamp-2 sm:line-clamp-3 leading-tight">
          {product.name}
        </p>
        {product.brand && <p className="text-[10px] sm:text-[11px] text-slate-400 truncate">{product.brand}</p>}
        <div className="mt-auto flex items-center justify-between pt-1 sm:pt-2">
          {hidePrices ? (
            <span className="text-[10px] sm:text-xs text-slate-400 italic truncate">preço oculto</span>
          ) : (
            <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
              {displayPrice != null ? fmtBRL(displayPrice) : "—"}
            </p>
          )}
          <span className={cn("text-[10px] sm:text-[11px] font-medium shrink-0 ml-1", stockColor)}>{stock} un.</span>
        </div>
        <div className="flex items-center gap-1 pt-1">
          <Button
            asChild
            size="sm"
            variant="outline"
            className="h-6 sm:h-7 flex-1 text-[9px] sm:text-[10px] px-1"
          >
            <Link
              to="/app/$slug/produtos/$productId"
              params={{ slug, productId: String(product.id) }}
            >
              <Eye className="h-2.5 w-2.5 sm:h-3 sm:w-3 mr-0.5 sm:mr-1" /> Ver
            </Link>
          </Button>
          <Button asChild size="sm" className="h-6 sm:h-7 flex-1 text-[9px] sm:text-[10px] px-1">
            <Link to="/app/$slug/orders/new" params={{ slug }}>
              <ShoppingCart className="h-2.5 w-2.5 sm:h-3 sm:w-3 mr-0.5 sm:mr-1" /> Add
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
