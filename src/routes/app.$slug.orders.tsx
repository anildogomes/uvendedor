import { useMemo, useState } from "react";
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { AlertCircle, ChevronLeft, ChevronRight, ClipboardList, Loader2, Plus, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/app/$slug/orders")({
  head: () => ({ meta: [{ title: "Pedidos — Uvendedor" }] }),
  component: OrdersPage,
});

type TabKey = "open" | "closed";
type RangeKey = "this_month" | "last_month" | "last_30" | "this_year" | "all";

const RANGE_LABELS: Record<RangeKey, string> = {
  this_month: "Neste mês",
  last_month: "Mês passado",
  last_30: "Últimos 30 dias",
  this_year: "Neste ano",
  all: "Todo período",
};

const OPEN_STATUSES = ["OPEN", "PENDING"];
const CLOSED_STATUSES = ["CLOSED", "CANCELED", "DONE"];

const PAGE_SIZE = 20;

function rangeBounds(r: RangeKey): { from?: string; to?: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  if (r === "this_month") return { from: new Date(y, m, 1).toISOString() };
  if (r === "last_month")
    return { from: new Date(y, m - 1, 1).toISOString(), to: new Date(y, m, 1).toISOString() };
  if (r === "last_30") {
    const d = new Date(now);
    d.setDate(d.getDate() - 30);
    return { from: d.toISOString() };
  }
  if (r === "this_year") return { from: new Date(y, 0, 1).toISOString() };
  return {};
}

interface OrderRow {
  id: string;
  number: number | null;
  customer_name: string | null;
  total: number | string | null;
  status: string;
  created_at: string;
}

function OrdersPage() {
  const { slug } = useParams({ from: "/app/$slug/orders" });
  const navigate = useNavigate();
  const { currentCompanyId } = useAuth();
  const [tab, setTab] = useState<TabKey>("open");
  const [search, setSearch] = useState("");
  const [range, setRange] = useState<RangeKey>("this_month");
  const [page, setPage] = useState(0);

  const bounds = useMemo(() => rangeBounds(range), [range]);

  const query = useQuery({
    queryKey: ["orders", currentCompanyId, tab, range, search, page],
    enabled: !!currentCompanyId,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const statuses = tab === "open" ? OPEN_STATUSES : CLOSED_STATUSES;
      let q = supabase
        .from("orders")
        .select("id, number, customer_name, total, status, created_at", { count: "exact" })
        .eq("company_id", currentCompanyId!)
        .in("status", statuses)
        .order("created_at", { ascending: false })
        .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
      if (bounds.from) q = q.gte("created_at", bounds.from);
      if (bounds.to) q = q.lt("created_at", bounds.to);
      const s = search.trim();
      if (s) {
        const asNum = Number(s);
        if (!Number.isNaN(asNum) && s !== "") {
          q = q.or(`customer_name.ilike.%${s}%,number.eq.${asNum}`);
        } else {
          q = q.ilike("customer_name", `%${s}%`);
        }
      }
      const { data, error, count } = await q;
      if (error) throw error;
      return { rows: (data ?? []) as OrderRow[], count: count ?? 0 };
    },
  });

  const rows = query.data?.rows ?? [];
  const total = query.data?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // Reset page when filters change
  const resetAnd = <T,>(setter: (v: T) => void) => (v: T) => { setPage(0); setter(v); };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <h1 className="mb-4 text-xl font-semibold">Pedidos</h1>

      <div className="rounded-2xl border border-border bg-card p-2 shadow-sm">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted/40 p-1">
          <button
            onClick={() => { setPage(0); setTab("open"); }}
            className={cn(
              "rounded-lg px-4 py-2.5 text-sm font-medium transition",
              tab === "open"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Em aberto
          </button>
          <button
            onClick={() => { setPage(0); setTab("closed"); }}
            className={cn(
              "rounded-lg px-4 py-2.5 text-sm font-medium transition",
              tab === "closed"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Fechado
          </button>
        </div>

        <div className="mt-2 flex flex-col gap-2 p-1 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => { setPage(0); setSearch(e.target.value); }}
              placeholder="Buscar cliente ou número..."
              className="h-11 rounded-xl border-border bg-background pl-10"
            />
          </div>
          <Select value={range} onValueChange={resetAnd<RangeKey>((v) => setRange(v))}>
            <SelectTrigger className="h-11 rounded-xl sm:w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(RANGE_LABELS).map(([k, v]) => (
                <SelectItem key={k} value={k}>{v}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            onClick={() => navigate({ to: "/app/$slug/quotes/new", params: { slug } })}
            className="h-11 gap-1.5 rounded-xl bg-emerald-600 px-5 text-white hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" /> Novo
          </Button>
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-border bg-card">
        {query.isLoading ? (
          <div className="flex items-center justify-center px-6 py-16 text-muted-foreground">
            <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Carregando pedidos...
          </div>
        ) : query.isError ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 grid h-14 w-14 place-items-center rounded-xl bg-destructive/10 text-destructive">
              <AlertCircle className="h-6 w-6" />
            </div>
            <p className="text-base font-semibold">Não foi possível carregar os pedidos</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {(query.error as Error)?.message ?? "Tente novamente em instantes."}
            </p>
            <Button variant="outline" className="mt-4" onClick={() => query.refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 grid h-14 w-14 place-items-center rounded-xl bg-muted text-muted-foreground">
              <ClipboardList className="h-6 w-6" />
            </div>
            <p className="text-base font-semibold">Nenhum pedido encontrado</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {tab === "open"
                ? "Não há pedidos aguardando atendimento neste período."
                : "Não há pedidos fechados neste período."}
            </p>
          </div>
        ) : (
          <>
            <ul className="divide-y divide-border">
              {rows.map((o) => (
                <li key={o.id}>
                  <button
                    onClick={() => navigate({ to: "/app/$slug/orders/$orderId", params: { slug, orderId: o.id } })}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm hover:bg-muted/40"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs text-muted-foreground">#{o.number ?? "—"}</p>
                      <p className="truncate font-medium">{o.customer_name ?? "Sem cliente"}</p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(o.created_at).toLocaleDateString("pt-BR")}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-medium">
                        {Number(o.total ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                      </p>
                      <p className="text-xs text-muted-foreground">{o.status}</p>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-3 text-sm text-muted-foreground">
              <span>
                {total} pedido{total === 1 ? "" : "s"} • página {page + 1} de {totalPages}
              </span>
              <div className="flex gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page + 1 >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
