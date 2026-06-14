import { useMemo, useState } from "react";
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, Plus, Search } from "lucide-react";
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
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";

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

const OPEN_STATUSES = ["PENDING", "PROCESSING", "SEPARATING"];
const CLOSED_STATUSES = ["COMPLETED", "CANCELED", "DELIVERED"];

function rangeBounds(range: RangeKey): { from?: string; to?: string } {
  const now = new Date();
  if (range === "all") return {};
  if (range === "this_month") {
    return { from: new Date(now.getFullYear(), now.getMonth(), 1).toISOString() };
  }
  if (range === "last_month") {
    const from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const to = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: from.toISOString(), to: to.toISOString() };
  }
  if (range === "last_30") {
    const from = new Date(now);
    from.setDate(from.getDate() - 30);
    return { from: from.toISOString() };
  }
  if (range === "this_year") {
    return { from: new Date(now.getFullYear(), 0, 1).toISOString() };
  }
  return {};
}

function OrdersPage() {
  const { slug } = useParams({ from: "/app/$slug/orders" });
  const navigate = useNavigate();
  const { currentCompanyId } = useAuth();
  const [tab, setTab] = useState<TabKey>("open");
  const [search, setSearch] = useState("");
  const [range, setRange] = useState<RangeKey>("this_month");

  const bounds = useMemo(() => rangeBounds(range), [range]);

  const { data: orders } = useQuery({
    enabled: !!currentCompanyId,
    queryKey: ["orders", currentCompanyId, tab, range],
    queryFn: async () => {
      let q = supabase
        .from("orders")
        .select("id, number, customer_name, total, status, created_at")
        .eq("company_id", currentCompanyId!)
        .in("status", tab === "open" ? OPEN_STATUSES : CLOSED_STATUSES)
        .order("created_at", { ascending: false })
        .limit(100);
      if (bounds.from) q = q.gte("created_at", bounds.from);
      if (bounds.to) q = q.lt("created_at", bounds.to);
      const { data, error } = await q;
      if (error) return [] as never[];
      return data ?? [];
    },
  });

  const filtered = useMemo(() => {
    const list = orders ?? [];
    const s = search.trim().toLowerCase();
    if (!s) return list;
    return list.filter((o) =>
      (o.customer_name ?? "").toLowerCase().includes(s) ||
      String(o.number ?? "").includes(s),
    );
  }, [orders, search]);

  const openCount = tab === "open" ? (orders?.length ?? 0) : 0;
  const closedCount = tab === "closed" ? (orders?.length ?? 0) : 0;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <h1 className="mb-4 text-xl font-semibold">Pedidos</h1>

      <div className="rounded-2xl border border-border bg-card p-2 shadow-sm">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted/40 p-1">
          <button
            onClick={() => setTab("open")}
            className={cn(
              "rounded-lg px-4 py-2.5 text-sm font-medium transition",
              tab === "open"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Em aberto <span className="text-muted-foreground">({openCount})</span>
          </button>
          <button
            onClick={() => setTab("closed")}
            className={cn(
              "rounded-lg px-4 py-2.5 text-sm font-medium transition",
              tab === "closed"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Fechado <span className="text-muted-foreground">({closedCount})</span>
          </button>
        </div>

        <div className="mt-2 flex flex-col gap-2 p-1 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar CPF, CNPJ, razão social..."
              className="h-11 rounded-xl border-border bg-background pl-10"
            />
          </div>
          <Select value={range} onValueChange={(v) => setRange(v as RangeKey)}>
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

      <div className="mt-4 rounded-2xl border border-dashed border-border bg-card">
        {filtered.length === 0 ? (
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
          <ul className="divide-y divide-border">
            {filtered.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-mono text-xs text-muted-foreground">#{o.number ?? "—"}</p>
                  <p className="truncate font-medium">{o.customer_name ?? "Sem cliente"}</p>
                </div>
                <div className="text-right">
                  <p className="font-medium">
                    {Number(o.total ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                  </p>
                  <p className="text-xs text-muted-foreground">{o.status}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
