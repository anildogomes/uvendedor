import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Loader2, TrendingUp, Package, Users, DollarSign, AlertTriangle, ChevronRight, Search, Bell, Plus, Tag, Eye } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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

interface RecentActivity {
  id: string;
  type: "demand" | "order" | "customer";
  title: string;
  description: string;
  time: string;
}

const fmtBRL = (n: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);

function DashboardPage() {
  const { slug } = useParams({ from: "/app/$slug/dashboard" });
  const { currentCompanyId } = useAuth();

  const [stats, setStats] = useState<SummaryStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedBrand, setSelectedBrand] = useState("all");
  const [products, setProducts] = useState<any[]>([]);
  const [brands, setBrands] = useState<string[]>([]);

  // Fetch brands for filter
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
          setBrands(unique as string[]);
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

  // Fetch products with search/filter
  useEffect(() => {
    if (!currentCompanyId) return;
    let query = supabase
      .from("products")
      .select("id, name, brand, sku, stock, price, image_url")
      .eq("company_id", currentCompanyId)
      .eq("hidden", false)
      .order("sku", { ascending: true })
      .limit(20);

    if (selectedBrand !== "all") {
      query = query.eq("brand", selectedBrand);
    }

    if (searchQuery.trim()) {
      query = query.or(`name.ilike.%${searchQuery}%,sku.ilike.%${searchQuery}%,brand.ilike.%${searchQuery}%`);
    }

    query.then(({ data }) => setProducts(data ?? []));
  }, [currentCompanyId, searchQuery, selectedBrand]);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">
      {/* Page Header */}
      <header className="mb-8">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          Visão geral
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Acompanhe o desempenho da sua empresa em tempo real.
        </p>
      </header>

      {/* Stats Grid */}
      <div className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          icon={<Package className="h-5 w-5" />}
          label="Produtos"
          value={stats?.totalProducts ?? 0}
          href={`/app/${slug}/produtos`}
          color="blue"
        />
        <StatCard
          icon={<Users className="h-5 w-5" />}
          label="Clientes"
          value={stats?.totalCustomers ?? 0}
          href={`/app/${slug}/customers`}
          color="green"
        />
        <StatCard
          icon={<DollarSign className="h-5 w-5" />}
          label="Faturamento"
          value={stats?.totalRevenue ? fmtBRL(stats.totalRevenue) : "—"}
          href={`/app/${slug}/orders`}
          color="emerald"
        />
        <StatCard
          icon={<AlertTriangle className="h-5 w-5" />}
          label="Demandas"
          value={stats?.pendingDemands ?? 0}
          href={`/app/${slug}/produtos/demandas`}
          color="amber"
        />
      </div>

      {/* Search & Filter Bar */}
      <div className="mb-6 rounded-2xl border border-border/70 bg-background p-4 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          {/* Brand filter — positioned before the search input as per user request */}
          <Select value={selectedBrand} onValueChange={setSelectedBrand}>
            <SelectTrigger className="w-full sm:w-52 h-11 rounded-xl border-border/70 bg-muted/40 text-sm font-medium focus:ring-2 focus:ring-primary/20 transition-all">
              <SelectValue placeholder="Todas as marcas" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as marcas</SelectItem>
              {brands.map((b) => (
                <SelectItem key={b} value={b}>{b}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Search input */}
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground/70" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Busque por código, descrição, marca ou referência"
              className="h-11 rounded-xl border-border/70 bg-muted/40 pl-10 pr-4 text-sm placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-primary/20 focus-visible:border-primary/50 transition-all"
            />
          </div>
        </div>
      </div>

      {/* Products Table */}
      <Card className="overflow-hidden border-border/70 shadow-sm">
        <CardHeader className="border-b border-border/50 bg-muted/20 px-5 py-4">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base font-semibold">Produtos</CardTitle>
              <CardDescription className="text-xs mt-0.5">
                Exibindo {products.length} resultado{products.length !== 1 ? "s" : ""}
              </CardDescription>
            </div>
            <Button asChild size="sm" className="rounded-xl h-9 px-4 text-sm font-medium transition-all hover:scale-[1.02]">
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
            {!searchQuery && selectedBrand === "all" && (
              <Button asChild className="mt-4 rounded-xl h-9 px-5 text-sm font-medium">
                <Link to={`/app/${slug}/produtos/cadastrar`}>
                  <Plus className="mr-1.5 h-4 w-4" /> Cadastrar produto
                </Link>
              </Button>
            )}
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
                          <img
                            src={p.image_url}
                            alt={p.name}
                            className="h-9 w-9 rounded-lg object-cover ring-1 ring-border/50"
                          />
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

interface StatCardProps {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  href: string;
  color: "blue" | "green" | "emerald" | "amber";
}

const COLOR_MAP = {
  blue: "from-blue-50 to-indigo-50 dark:from-blue-950/30 dark:to-indigo-950/20 border-blue-100 dark:border-blue-900/40 text-blue-600 dark:text-blue-400 bg-blue-100/60 dark:bg-blue-900/30",
  green: "from-emerald-50 to-teal-50 dark:from-emerald-950/30 dark:to-teal-950/20 border-emerald-100 dark:border-emerald-900/40 text-emerald-600 dark:text-emerald-400 bg-emerald-100/60 dark:bg-emerald-900/30",
  emerald: "from-green-50 to-emerald-50 dark:from-green-950/30 dark:to-emerald-950/20 border-green-100 dark:border-green-900/40 text-green-600 dark:text-green-400 bg-green-100/60 dark:bg-green-900/30",
  amber: "from-amber-50 to-orange-50 dark:from-amber-950/30 dark:to-orange-950/20 border-amber-100 dark:border-amber-900/40 text-amber-600 dark:text-amber-400 bg-amber-100/60 dark:bg-amber-900/30",
};

function StatCard({ icon, label, value, href, color }: StatCardProps) {
  return (
    <Link to={href} className="block">
      <Card className="group relative overflow-hidden border-border/60 bg-background shadow-sm transition-all hover:shadow-md hover:border-border/90 hover:-translate-y-0.5">
        <CardContent className="p-5">
          {/* Subtle gradient overlay */}
          <div className={`absolute inset-0 rounded-xl bg-gradient-to-br ${COLOR_MAP[color]} opacity-40 dark:opacity-20 transition-opacity group-hover:opacity-60`} />

          <div className="relative flex items-start justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground/70">
                {label}
              </p>
              <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums text-foreground">
                {value}
              </p>
            </div>
            <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${COLOR_MAP[color]}`}>
              {icon}
            </div>
          </div>

          {/* Bottom accent line */}
          <div className={`absolute bottom-0 left-0 right-0 h-0.5 bg-gradient-to-r ${COLOR_MAP[color].split(" ")[0]} opacity-0 group-hover:opacity-100 transition-opacity`} />
        </CardContent>
      </Card>
    </Link>
  );
}
