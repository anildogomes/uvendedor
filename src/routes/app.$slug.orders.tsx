import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { ChevronRight, ClipboardList, Check, FileText, MessageCircle, Pencil, Plus, Search, Trash2 } from "lucide-react";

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

export const Route = createFileRoute("/app/$slug/orders")({
  head: () => ({ meta: [{ title: "Pedidos — Uvendedor" }] }),
  component: OrdersPage,
});

interface QuoteRow {
  id: string;
  number: number | null;
  customer_name: string | null;
  customer_phone?: string | null;
  total: number | string | null;
  status: string | null;
  created_at: string;
  quote_items?: { quantity: number | null }[];
}


const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Rascunho",
  SENT: "Enviado",
  APPROVED: "Aprovado",
  REJECTED: "Rejeitado",
  CONVERTED: "Convertido",
  CANCELED: "Cancelado",
};

const OPEN_STATUSES = new Set(["DRAFT", "SENT", "APPROVED"]);
const CLOSED_STATUSES = new Set(["CONVERTED", "REJECTED", "CANCELED"]);

type TabKey = "open" | "closed";
type PeriodKey = "today" | "week" | "month" | "quarter" | "year" | "all";

const PERIOD_LABELS: Record<PeriodKey, string> = {
  today: "Hoje",
  week: "Esta semana",
  month: "Neste mês",
  quarter: "Neste trimestre",
  year: "Neste ano",
  all: "Todo período",
};

function startOfPeriod(p: PeriodKey): Date | null {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (p) {
    case "today":
      return d;
    case "week": {
      const day = d.getDay();
      d.setDate(d.getDate() - day);
      return d;
    }
    case "month":
      return new Date(now.getFullYear(), now.getMonth(), 1);
    case "quarter": {
      const qm = Math.floor(now.getMonth() / 3) * 3;
      return new Date(now.getFullYear(), qm, 1);
    }
    case "year":
      return new Date(now.getFullYear(), 0, 1);
    case "all":
    default:
      return null;
  }
}

function OrdersPage() {
  const { currentCompanyId } = useAuth();
  const { slug } = Route.useParams();
  const [rows, setRows] = useState<QuoteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabKey>("open");
  const [period, setPeriod] = useState<PeriodKey>("month");
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!currentCompanyId) return;
    let mounted = true;
    setLoading(true);
    supabase
      .from("quotes")
      .select("id, number, customer_name, customer_phone, total, status, created_at, quote_items(quantity)")
      .eq("company_id", currentCompanyId)
      .order("created_at", { ascending: false })
      .limit(500)
      .then(({ data }) => {
        if (!mounted) return;
        setRows((data as unknown as QuoteRow[]) ?? []);
        setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [currentCompanyId]);

  const filteredByPeriod = useMemo(() => {
    const start = startOfPeriod(period);
    if (!start) return rows;
    const ts = start.getTime();
    return rows.filter((r) => new Date(r.created_at).getTime() >= ts);
  }, [rows, period]);

  const open = useMemo(
    () => filteredByPeriod.filter((r) => OPEN_STATUSES.has(r.status ?? "DRAFT")),
    [filteredByPeriod],
  );
  const closed = useMemo(
    () => filteredByPeriod.filter((r) => CLOSED_STATUSES.has(r.status ?? "")),
    [filteredByPeriod],
  );

  const list = tab === "open" ? open : closed;
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((r) => (r.customer_name ?? "").toLowerCase().includes(q));
  }, [list, query]);

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <h1 className="mb-4 text-2xl font-semibold">Pedidos</h1>

      <div className="rounded-xl border border-border bg-background p-3 shadow-sm">
        <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/50 p-1">
          <button
            onClick={() => setTab("open")}
            className={`rounded-md px-4 py-2 text-sm font-medium transition-colors ${
              tab === "open"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Em aberto <span className="text-muted-foreground">({open.length})</span>
          </button>
          <button
            onClick={() => setTab("closed")}
            className={`rounded-md px-4 py-2 text-sm font-medium transition-colors ${
              tab === "closed"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Fechado <span className="text-muted-foreground">({closed.length})</span>
          </button>
        </div>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar CPF, CNPJ, razão social..."
              className="pl-9"
            />
          </div>
          <Select value={period} onValueChange={(v) => setPeriod(v as PeriodKey)}>
            <SelectTrigger className="sm:w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(PERIOD_LABELS) as PeriodKey[]).map((k) => (
                <SelectItem key={k} value={k}>
                  {PERIOD_LABELS[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button asChild>
            <Link to="/app/$slug/orders/new" params={{ slug }}>
              <Plus className="mr-1 h-4 w-4" /> Novo
            </Link>
          </Button>
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-dashed border-border bg-background">
        {loading ? (
          <p className="py-16 text-center text-sm text-muted-foreground">Carregando...</p>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 grid h-14 w-14 place-items-center rounded-full bg-muted text-muted-foreground">
              <ClipboardList className="h-6 w-6" />
            </div>
            <h3 className="text-base font-semibold">Nenhum pedido encontrado</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {tab === "open"
                ? "Não há pedidos aguardando atendimento neste período."
                : "Não há pedidos fechados neste período."}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {visible.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    #{r.number ?? "—"} · {r.customer_name ?? "—"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {STATUS_LABELS[r.status ?? "DRAFT"] ?? r.status} ·{" "}
                    {new Date(r.created_at).toLocaleDateString("pt-BR")}
                  </p>
                </div>
                <span className="text-sm font-semibold">{brl.format(Number(r.total ?? 0))}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Outlet />
    </div>
  );
}
