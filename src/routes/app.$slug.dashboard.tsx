import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Loader2, Package, Search, Plus, Eye, ChevronDown } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const Route = createFileRoute("/app/$slug/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — Uvendedor" }] }),
  component: DashboardPage,
});

interface SummaryStats {
  totalProducts: number;
  totalCustomers: number;
  totalRevenue: number;
  pendingDemands: number;
}

const fmtBRL = (n: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);

// ——— Componente de Busca Estilo Lovable/Gemini ———

type StockFilter = "available" | "all";
type SortOrder = "reference" | "name" | "brand";

function RadioPill({
  label,
  checked,
  onClick,
}: {
  label: string;
  checked: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition-all cursor-pointer"
      style={{
        backgroundColor: checked ? "#c9a06a" : "#eef0f4",
        color: checked ? "#fff" : "#374151",
      }}
    >
      <span
        className="h-4 w-4 shrink-0 rounded-full border-2 flex items-center justify-center"
        style={{
          borderColor: checked ? "#fff" : "#c9a06a",
          backgroundColor: checked ? "#1b2a4a" : "transparent",
        }}
      >
        {checked && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
      </span>
      {label}
    </button>
  );
}

function PillSelect({
  value,
  onChange,
  options,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  label?: string;
}) {
  return (
    <div
      className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold"
      style={{ backgroundColor: "#eef0f4" }}
    >
      {label && <span className="font-semibold text-gray-600">{label}</span>}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="appearance-none bg-transparent pr-1 font-bold text-gray-800 outline-none cursor-pointer"
        style={{ color: "#1b2a4a" }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-gray-500" />
    </div>
  );
}

function SearchBar({
  brandOptions,
  selectedBrand,
  onBrandChange,
  query,
  onQueryChange,
  onSearch,
}: {
  brandOptions: string[];
  selectedBrand: string;
  onBrandChange: (v: string) => void;
  query: string;
  onQueryChange: (v: string) => void;
  onSearch: () => void;
}) {
  return (
    <div
      className="flex items-stretch rounded-full overflow-hidden shadow-sm"
      style={{ backgroundColor: "#eef0f4", maxWidth: 680, width: "100%" }}
    >
      {/* Dropdown Todas as marcas */}
      <div className="flex items-center rounded-l-full px-4 py-2.5">
        <select
          value={selectedBrand}
          onChange={(e) => onBrandChange(e.target.value)}
          className="appearance-none bg-transparent pr-1 font-bold text-sm outline-none cursor-pointer"
          style={{ color: "#1b2a4a" }}
        >
          <option value="all">Todas as marcas</option>
          {brandOptions.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-gray-500 ml-1" />
      </div>

      {/* Input branco central */}
      <div className="flex-1 flex items-center bg-white rounded-full mx-1 my-1.5 px-4">
        <Search className="h-4 w-4 shrink-0 text-gray-400 mr-2" />
        <input
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onSearch()}
          placeholder="Busque por código, descrição, marca ou referência"
          className="flex-1 h-9 bg-transparent text-sm text-gray-800 placeholder:text-gray-400 outline-none"
        />
      </div>

      {/* Botão lupa preto */}
      <button
        type="button"
        onClick={onSearch}
        className="flex items-center justify-center h-full rounded-r-full px-5 py-2.5 transition-opacity hover:opacity-80"
        style={{ backgroundColor: "#14171f" }}
        aria-label="Buscar"
      >
        <Search className="h-4 w-4 text-white" />
      </button>
    </div>
  );
}

// ——— Página principal ———

function DashboardPage() {
  const { slug } = useParams({ from: "/app/$slug/dashboard" });
  const { currentCompanyId } = useAuth();

  const [stats, setStats] = useState<SummaryStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedBrand, setSelectedBrand] = useState("all");
  const [stockFilter, setStockFilter] = useState<StockFilter>("available");
  const [sortOrder, setSortOrder] = useState<SortOrder>("reference");
  const [products, setProducts] = useState<any[]>([]);
  const [allBrands, setAllBrands] = useState<string[]>([]);
  const [filteredBrandOptions, setFilteredBrandOptions] = useState<string[]>([]);

  // Fetch todas as marcas (para Cenario 1)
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

  // Fetch stats
  useEffect(() => {
    if (!currentCompanyId) return;
    setLoading(true);
    Promise.all([
      supabase.from("products").select("id", { count: "exact", head: true }).eq("company_id", currentCompanyId).eq("hidden", false),
      supabase.from("customers").select("id", { count: "exact", head: true }).eq("company_id", currentCompanyId),
      supabase.from("quotes").select("total").eq("company_id", currentCompanyId).eq("status", "CONVERTED"),
      supabase.from("product_demands").select("id", { count: "exact", head: true }).eq("company_id", currentCompanyId).eq("status", "open"),
    ]).then(([p, c, q, d]) => {
      const totalRevenue = (q.data as any[] ?? []).reduce((s: number, r: any) => s + Number(r.total ?? 0), 0);
      setStats({
        totalProducts: p.count ?? 0,
        totalCustomers: c.count ?? 0,
        totalRevenue,
        pendingDemands: d.count ?? 0,
      });
      setLoading(false);
    });
  }, [currentCompanyId]);

  // Fetch products com reatividade aos filtros
  useEffect(() => {
    if (!currentCompanyId) return;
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

    query.then(({ data }) => {
      setProducts(data ?? []);

      // Cenario 3: atualiza dropdown com marcas dos resultados quando há busca
      // Cenario 1/2: limpa e volta para todas quando busca é vazia
      if (searchQuery.trim()) {
        const brandsInResults = [...new Set((data ?? []).map((p: any) => p.brand).filter(Boolean) as string[])].sort();
        setFilteredBrandOptions(brandsInResults);
      } else {
        setFilteredBrandOptions(allBrands);
      }
    });
  }, [currentCompanyId, searchQuery, selectedBrand, stockFilter, sortOrder, allBrands]);

  // Resetar para estado inicial (Cenario 1)
  const resetToInitial = () => {
    setSelectedBrand("all");
    setFilteredBrandOptions(allBrands);
  };

  const handleSearch = () => {
    if (!searchQuery.trim()) {
      resetToInitial();
    }
  };

  const handleQueryChange = (value: string) => {
    setSearchQuery(value);
    // Se limpou o campo, volta ao estado inicial
    if (!value.trim()) {
      resetToInitial();
    } else {
      // Cenario 3: marcas serão filtradas pelo useEffect quando results chegarem
    }
  };

  const handleBrandChange = (value: string) => {
    setSelectedBrand(value);
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">
      {/* Título */}
      <div
        className="mb-8 rounded-2xl px-6 py-10 text-center"
        style={{ backgroundColor: "#f4f6fa" }}
      >
        <h1
          className="text-3xl font-bold tracking-tight"
          style={{ fontFamily: "Georgia, Times, serif", color: "#1b2a4a" }}
        >
          O que você procura?
        </h1>
      </div>

      {/* Filtros */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {/* Estoque */}
        <div
          className="inline-flex items-center gap-2 rounded-full px-4 py-2"
          style={{ backgroundColor: "#eef0f4" }}
        >
          <span className="text-sm font-semibold text-gray-600">Estoque:</span>
          <RadioPill
            label="Disponíveis"
            checked={stockFilter === "available"}
            onClick={() => setStockFilter("available")}
          />
          <RadioPill
            label="Todos"
            checked={stockFilter === "all"}
            onClick={() => setStockFilter("all")}
          />
        </div>

        {/* Ordenar por */}
        <div
          className="inline-flex items-center gap-2 rounded-full px-4 py-2"
          style={{ backgroundColor: "#eef0f4" }}
        >
          <span className="text-sm font-semibold text-gray-600">Ordenar por:</span>
          <RadioPill
            label="Referência"
            checked={sortOrder === "reference"}
            onClick={() => setSortOrder("reference")}
          />
          <RadioPill
            label="Descrição"
            checked={sortOrder === "name"}
            onClick={() => setSortOrder("name")}
          />
          <RadioPill
            label="Marca"
            checked={sortOrder === "brand"}
            onClick={() => setSortOrder("brand")}
          />
        </div>

        {/* Padrão */}
        <div className="ml-auto">
          <PillSelect
            value="default"
            onChange={() => {}}
            options={[{ value: "default", label: "Padrão" }]}
          />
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
          onSearch={handleSearch}
        />
      </div>

      {/* Stats compactas */}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Produtos", value: stats?.totalProducts ?? 0, href: `/app/${slug}/produtos` },
          { label: "Clientes", value: stats?.totalCustomers ?? 0, href: `/app/${slug}/customers` },
          { label: "Faturamento", value: stats?.totalRevenue ? fmtBRL(stats.totalRevenue) : "—", href: `/app/${slug}/orders` },
          { label: "Demandas", value: stats?.pendingDemands ?? 0, href: `/app/${slug}/produtos/demandas` },
        ].map((s) => (
          <Link key={s.label} to={s.href}>
            <Card className="p-4 text-center transition hover:shadow-md">
              <p className="text-xs font-medium text-muted-foreground">{s.label}</p>
              <p className="mt-1 text-lg font-bold">{s.value}</p>
            </Card>
          </Link>
        ))}
      </div>

      {/* Produtos */}
      <Card className="overflow-hidden shadow-sm">
        <CardHeader className="border-b border-border/50 bg-muted/20 px-5 py-4">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base font-semibold">Produtos</CardTitle>
              <CardDescription className="text-xs mt-0.5">
                {products.length} resultado{products.length !== 1 ? "s" : ""}
              </CardDescription>
            </div>
            <Button asChild size="sm" className="rounded-xl h-9 px-4 text-sm font-medium">
              <Link to={`/app/${slug}/produtos/cadastrar`}>
                <Plus className="mr-1.5 h-4 w-4" /> Cadastrar
              </Link>
            </Button>
          </div>
        </CardHeader>

        {products.length === 0 ? (
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <div className="mb-4 rounded-full bg-muted/60 p-4">
              <Package className="h-8 w-8 text-muted-foreground/50" />
            </div>
            <h3 className="text-sm font-medium text-foreground">Nenhum produto encontrado</h3>
            <p className="mt-1 text-xs text-muted-foreground max-w-xs">
              {searchQuery || selectedBrand !== "all"
                ? "Tente ajustar os filtros ou limpar a busca."
                : "Comece cadastrando seu primeiro produto."}
            </p>
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-border/50 hover:bg-transparent">
                  <TableHead className="h-11 px-5 text-xs font-semibold uppercase tracking-wider text-muted-foreground/80">SKU</TableHead>
                  <TableHead className="h-11 text-xs font-semibold uppercase tracking-wider text-muted-foreground/80">Produto</TableHead>
                  <TableHead className="h-11 text-xs font-semibold uppercase tracking-wider text-muted-foreground/80">Marca</TableHead>
                  <TableHead className="h-11 text-right text-xs font-semibold uppercase tracking-wider text-muted-foreground/80">Estoque</TableHead>
                  <TableHead className="h-11 text-right text-xs font-semibold uppercase tracking-wider text-muted-foreground/80">Preço</TableHead>
                  <TableHead className="h-11 px-5 text-right text-xs font-semibold uppercase tracking-wider text-muted-foreground/80">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.map((p) => (
                  <TableRow
                    key={p.id}
                    className="group border-border/40 transition-colors hover:bg-muted/40"
                  >
                    <TableCell className="px-5 py-3">
                      <span className="font-mono text-xs font-medium text-muted-foreground/80">
                        {p.sku ?? "—"}
                      </span>
                    </TableCell>
                    <TableCell className="py-3">
                      <div className="flex items-center gap-3">
                        {p.image_url ? (
                          <img src={p.image_url} alt={p.name} className="h-9 w-9 rounded-lg object-cover ring-1 ring-border/50" />
                        ) : (
                          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground/40">
                            <Package className="h-4 w-4" />
                          </div>
                        )}
                        <span className="text-sm font-medium leading-tight">{p.name}</span>
                      </div>
                    </TableCell>
                    <TableCell className="py-3">
                      {p.brand ? (
                        <Badge variant="outline" className="rounded-full px-2.5 py-0.5 text-xs font-medium border-muted-foreground/20 text-muted-foreground">
                          {p.brand}
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground/50">—</span>
                      )}
                    </TableCell>
                    <TableCell className="py-3 text-right">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
                          (p.stock ?? 0) <= 0
                            ? "bg-red-50 text-red-600 dark:bg-red-950/30 dark:text-red-400"
                            : (p.stock ?? 0) <= 5
                              ? "bg-amber-50 text-amber-600 dark:bg-amber-950/30 dark:text-amber-400"
                              : "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-400"
                        }`}
                      >
                        {p.stock ?? 0}
                      </span>
                    </TableCell>
                    <TableCell className="py-3 text-right">
                      <span className="text-sm font-semibold tabular-nums">
                        {p.price != null ? fmtBRL(Number(p.price)) : "—"}
                      </span>
                    </TableCell>
                    <TableCell className="px-5 py-3">
                      <div className="flex items-center justify-end gap-1 opacity-60 group-hover:opacity-100 transition-opacity">
                        <Button
                          asChild
                          size="sm"
                          variant="ghost"
                          className="h-8 w-8 p-0 rounded-lg hover:bg-muted transition-colors"
                        >
                          <Link to={`/app/${slug}/produtos/${p.id}`} title="Ver produto">
                            <Eye className="h-4 w-4" />
                          </Link>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>
    </div>
  );
}
