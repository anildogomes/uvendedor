import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { Check, ChevronDown, ChevronRight, ClipboardList, FileText, Pencil, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { toast } from "sonner";
import { generateOrderPdf } from "@/lib/order-pdf";
import { OrderPdfPreview } from "@/components/order-pdf-preview";
import { computeDueDates } from "@/lib/due-dates";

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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/app/$slug/orders")({
  head: () => ({ meta: [{ title: "Pedidos — Uvendedor" }] }),
  component: OrdersPage,
});

interface QuoteItem {
  id?: string;
  product_name: string | null;
  product_sku: string | null;
  quantity: number | null;
  price: number | string | null;
}

interface QuoteRow {
  id: string;
  number: number | null;
  customer_id: string | null;
  customer_name: string | null;
  customer_company: string | null;
  total: number | string | null;
  discount: number | string | null;
  status: string | null;
  origin: string | null;
  created_at: string;
  installments: number | null;
  interval_days: number | null;
  
  
  expected_delivery: string | null;
  notes: string | null;
  deleted_at?: string | null;
  quote_items?: QuoteItem[];
  customers?: { phone: string | null } | null;
}

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

const OPEN_STATUSES = new Set(["DRAFT", "SENT", "APPROVED"]);
const CLOSED_STATUSES = new Set(["CONVERTED", "REJECTED", "CANCELED"]);

type TabKey = "open" | "closed" | "trash";

// Janela de recuperação de pedidos excluídos (lixeira).
const TRASH_RETENTION_DAYS = 30;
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

// Logo oficial do WhatsApp (marca registrada — uso para ação de envio)
function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <path
        fill="#25D366"
        d="M16 .5C7.44.5.5 7.44.5 16c0 2.82.74 5.47 2.04 7.77L.5 31.5l7.93-2.02A15.45 15.45 0 0 0 16 31.5C24.56 31.5 31.5 24.56 31.5 16S24.56.5 16 .5z"
      />
      <path
        fill="#FFF"
        d="M23.4 19.6c-.4-.2-2.36-1.16-2.72-1.3-.36-.13-.62-.2-.88.2-.26.4-1.02 1.3-1.25 1.56-.23.26-.46.3-.86.1-.4-.2-1.7-.62-3.22-2-1.2-1.06-2-2.37-2.24-2.77-.23-.4-.02-.62.18-.82.18-.18.4-.46.6-.7.2-.23.27-.4.4-.66.13-.26.07-.5-.03-.7-.1-.2-.88-2.12-1.2-2.9-.32-.77-.65-.67-.88-.68l-.75-.01c-.26 0-.7.1-1.06.5-.36.4-1.4 1.36-1.4 3.3 0 1.95 1.43 3.83 1.63 4.1.2.27 2.82 4.32 6.84 6.06.95.4 1.7.65 2.28.83.96.3 1.83.26 2.52.16.77-.12 2.36-.97 2.7-1.9.33-.94.33-1.74.23-1.9-.1-.18-.36-.28-.76-.48z"
      />
    </svg>
  );
}

function formatDate(s: string | null): string {
  if (!s) return "—";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString("pt-BR");
}


function buildWhatsAppText(r: QuoteRow): string {
  const items = r.quote_items ?? [];
  const lines: string[] = [];
  lines.push(`*Pedido #${r.number ?? "-"}*`);
  lines.push(`Cliente: ${r.customer_name ?? "-"}`);
  lines.push(`Data: ${formatDate(r.created_at)}`);
  lines.push("");
  lines.push("*Itens:*");
  items.forEach((i) => {
    const qty = Number(i.quantity ?? 0);
    const price = Number(i.price ?? 0);
    lines.push(`• ${i.product_name ?? "-"} — ${qty} x ${brl.format(price)} = ${brl.format(qty * price)}`);
  });
  lines.push("");
  if (Number(r.discount ?? 0) > 0) lines.push(`Desconto: ${brl.format(Number(r.discount))}`);
  lines.push(`*Total: ${brl.format(Number(r.total ?? 0))}*`);
  if ((r.installments ?? 1) > 1) {
    lines.push(`Pagamento: ${r.installments}x a cada ${r.interval_days} dias`);
  }
  if (r.expected_delivery) lines.push(`Previsão de entrega: ${formatDate(r.expected_delivery)}`);
  
  if (r.notes) lines.push(`Obs.: ${r.notes}`);
  return lines.join("\n");
}




const SELECT_COLS =
  "id, number, customer_id, customer_name, customer_company, total, discount, status, origin, created_at, installments, interval_days, expected_delivery, notes, deleted_at, quote_items(id, product_name, product_sku, quantity, price), customers(phone)";

type OriginKey = "all" | "store" | "crm";

function OrdersPage() {
  const { currentCompanyId } = useAuth();
  const { slug } = Route.useParams();
  const navigate = useNavigate();
  const [rows, setRows] = useState<QuoteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabKey>("open");
  const [period, setPeriod] = useState<PeriodKey>("month");
  const [query, setQuery] = useState("");
  const [originFilter, setOriginFilter] = useState<OriginKey>("all");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [pendingDelete, setPendingDelete] = useState<QuoteRow | null>(null);
  const [pendingPurge, setPendingPurge] = useState<QuoteRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [mobileDetail, setMobileDetail] = useState<QuoteRow | null>(null);
  const [companyInfo, setCompanyInfo] = useState<{ name?: string | null; logoUrl?: string | null } | null>(null);
  const [previewRow, setPreviewRow] = useState<QuoteRow | null>(null);

  useEffect(() => {
    if (!currentCompanyId) return;
    supabase
      .from("companies")
      .select("name, logo_url")
      .eq("id", currentCompanyId)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setCompanyInfo({ name: data.name, logoUrl: data.logo_url });
      });
  }, [currentCompanyId]);

  // Abre a prévia antes de gerar o arquivo final; o download fica no diálogo.
  const handlePdf = (r: QuoteRow) => {
    setPreviewRow(r);
  };
  // Mantém a referência utilizada pelo download direto (fallback legado).
  void generateOrderPdf;

  const load = () => {
    if (!currentCompanyId) return;
    setLoading(true);
    supabase
      .from("quotes")
      .select(SELECT_COLS)
      .eq("company_id", currentCompanyId)
      .order("created_at", { ascending: false })
      .limit(500)
      .then(({ data }) => {
        setRows((data as unknown as QuoteRow[]) ?? []);
        setLoading(false);
      });
  };

  useEffect(load, [currentCompanyId]);

  // Recarrega ao voltar para a aba/foco da janela (ex.: após salvar/editar pedido)
  useEffect(() => {
    const onFocus = () => load();
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentCompanyId]);

  // Realtime: atualiza a lista quando quotes mudam para a empresa atual
  useEffect(() => {
    if (!currentCompanyId) return;
    const channel = supabase
      .channel(`quotes-changes-${currentCompanyId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "quotes", filter: `company_id=eq.${currentCompanyId}` },
        () => load(),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentCompanyId]);

  const activeRows = useMemo(() => rows.filter((r) => !r.deleted_at), [rows]);

  const trashRows = useMemo(
    () =>
      rows
        .filter((r) => !!r.deleted_at)
        .sort((a, b) => (b.deleted_at ?? "").localeCompare(a.deleted_at ?? "")),
    [rows],
  );

  const filteredByPeriod = useMemo(() => {
    const start = startOfPeriod(period);
    if (!start) return activeRows;
    const ts = start.getTime();
    return activeRows.filter((r) => new Date(r.created_at).getTime() >= ts);
  }, [activeRows, period]);

  const open = useMemo(
    () => filteredByPeriod.filter((r) => OPEN_STATUSES.has(r.status ?? "DRAFT")),
    [filteredByPeriod],
  );
  const closed = useMemo(
    () => filteredByPeriod.filter((r) => CLOSED_STATUSES.has(r.status ?? "")),
    [filteredByPeriod],
  );

  const list = tab === "open" ? open : closed;
  const storeCount = useMemo(
    () => filteredByPeriod.filter((r) => (r.origin ?? "CRM") === "STORE").length,
    [filteredByPeriod],
  );
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    let out = list;
    if (originFilter !== "all") {
      const want = originFilter === "store" ? "STORE" : "CRM";
      out = out.filter((r) => (r.origin ?? "CRM") === want);
    }
    if (!q) return out;
    return out.filter((r) => (r.customer_name ?? "").toLowerCase().includes(q));
  }, [list, query, originFilter]);

  const toggleExpand = (id: string) =>
    setExpanded((e) => ({ ...e, [id]: !e[id] }));

  const handleWhatsApp = (r: QuoteRow) => {
    const phone = (r.customers?.phone ?? "").replace(/\D/g, "");
    const text = encodeURIComponent(buildWhatsAppText(r));
    const url = phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`;
    window.open(url, "_blank", "noopener");
  };

  const handleApprove = async (r: QuoteRow) => {
    setBusyId(r.id);
    const { error } = await supabase
      .from("quotes")
      .update({ status: "CONVERTED" })
      .eq("id", r.id);
    setBusyId(null);
    if (error) {
      toast.error("Não foi possível aprovar.", { description: error.message });
      return;
    }
    toast.success(`Pedido #${r.number ?? ""} aprovado e fechado.`);
    load();
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    const id = pendingDelete.id;
    setPendingDelete(null);
    setBusyId(id);
    const deletedAt = new Date().toISOString();
    const { error } = await supabase
      .from("quotes")
      .update({ deleted_at: deletedAt })
      .eq("id", id);
    setBusyId(null);
    if (error) {
      toast.error("Não foi possível excluir.", { description: error.message });
      return;
    }
    toast.success("Pedido movido para a lixeira.", {
      description: `Você pode recuperá-lo por ${TRASH_RETENTION_DAYS} dias.`,
    });
    setRows((rs) => rs.map((x) => (x.id === id ? { ...x, deleted_at: deletedAt } : x)));
  };

  // Restaura um pedido da lixeira (limpa a data de exclusão).
  const handleRestore = async (r: QuoteRow) => {
    setBusyId(r.id);
    const { error } = await supabase
      .from("quotes")
      .update({ deleted_at: null })
      .eq("id", r.id);
    setBusyId(null);
    if (error) {
      toast.error("Não foi possível recuperar.", { description: error.message });
      return;
    }
    toast.success(`Pedido #${r.number ?? ""} recuperado.`);
    setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, deleted_at: null } : x)));
  };

  // Exclusão definitiva (remove do banco de dados).
  const handlePurge = async () => {
    if (!pendingPurge) return;
    const id = pendingPurge.id;
    setPendingPurge(null);
    setBusyId(id);
    const { error } = await supabase.from("quotes").delete().eq("id", id);
    setBusyId(null);
    if (error) {
      toast.error("Não foi possível excluir definitivamente.", { description: error.message });
      return;
    }
    toast.success("Pedido excluído definitivamente.");
    setRows((rs) => rs.filter((x) => x.id !== id));
  };

  // Dias restantes até a limpeza automática.
  const daysLeft = (deletedAt: string | null | undefined) => {
    if (!deletedAt) return 0;
    const ms = new Date(deletedAt).getTime() + TRASH_RETENTION_DAYS * 86400000 - Date.now();
    return Math.max(0, Math.ceil(ms / 86400000));
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <h1 className="mb-4 text-2xl font-semibold">Pedidos</h1>

      <div className="rounded-xl border border-border bg-background p-3 shadow-sm">
        <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/50 p-1">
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
          <button
            onClick={() => setTab("trash")}
            className={`rounded-md px-4 py-2 text-sm font-medium transition-colors ${
              tab === "trash"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Lixeira <span className="text-muted-foreground">({trashRows.length})</span>
          </button>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-muted/50 p-1">
          {([
            { k: "all", label: `Todos (${filteredByPeriod.length})` },
            { k: "store", label: `Loja virtual (${storeCount})` },
            { k: "crm", label: `CRM (${filteredByPeriod.length - storeCount})` },
          ] as { k: OriginKey; label: string }[]).map((o) => (
            <button
              key={o.k}
              onClick={() => setOriginFilter(o.k)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                originFilter === o.k
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {o.label}
            </button>
          ))}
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

      {tab === "trash" ? (
        <div className="mt-4">
          <p className="mb-3 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            Pedidos excluídos ficam disponíveis para recuperação por {TRASH_RETENTION_DAYS} dias.
            Depois disso são removidos definitivamente.
          </p>
          {loading ? (
            <p className="rounded-xl border border-dashed border-border bg-background py-16 text-center text-sm text-muted-foreground">
              Carregando...
            </p>
          ) : trashRows.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-background px-6 py-16 text-center">
              <div className="mb-4 grid h-14 w-14 place-items-center rounded-full bg-muted text-muted-foreground">
                <Trash2 className="h-6 w-6" />
              </div>
              <h3 className="text-base font-semibold">A lixeira está vazia</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Nenhum pedido excluído nos últimos {TRASH_RETENTION_DAYS} dias.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60 bg-background">
              {trashRows.map((r) => (
                <li
                  key={r.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-3 sm:px-4"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">
                      #{r.number ?? "-"} · {r.customer_name ?? "—"}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {brl.format(Number(r.total ?? 0))} · excluído em {formatDate(r.deleted_at ?? "")} ·{" "}
                      {daysLeft(r.deleted_at)} {daysLeft(r.deleted_at) === 1 ? "dia" : "dias"} restantes
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyId === r.id}
                      onClick={() => handleRestore(r)}
                    >
                      <RotateCcw className="mr-1 h-3.5 w-3.5" /> Recuperar
                    </Button>
                    <button
                      type="button"
                      aria-label="Excluir definitivamente"
                      title="Excluir definitivamente"
                      disabled={busyId === r.id}
                      onClick={() => setPendingPurge(r)}
                      className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground/60 transition-colors hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
      <div className="mt-4">
        {loading ? (
          <p className="rounded-xl border border-dashed border-border bg-background py-16 text-center text-sm text-muted-foreground">
            Carregando...
          </p>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-background px-6 py-16 text-center">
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
          <>
          {/* Mobile: swipe row */}
          <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60 bg-background sm:hidden">
            {visible.map((r) => {
              const isClosed = CLOSED_STATUSES.has(r.status ?? "");
              return (
                <MobileOrderRow
                  key={r.id}
                  r={r}
                  isClosed={isClosed}
                  busy={busyId === r.id}
                  onOpen={() => setMobileDetail(r)}
                  onEdit={() => navigate({ to: "/app/$slug/orders/$orderId/edit", params: { slug, orderId: r.id } })}
                  onApprove={() => handleApprove(r)}
                  onDelete={() => setPendingDelete(r)}
                  onWhats={() => handleWhatsApp(r)}
                  onPdf={() => handlePdf(r)}
                />
              );
            })}
          </ul>
          {/* Desktop: expandable rows */}
          <ul className="hidden divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60 bg-background sm:block">
            {visible.map((r) => {
              const items = r.quote_items ?? [];
              const itemCount = items.length;
              const qty = items.reduce((s, i) => s + Number(i.quantity ?? 0), 0);
              const isOpen = expanded[r.id];
              const isClosed = CLOSED_STATUSES.has(r.status ?? "");
              return (
                <li key={r.id} className="group transition-colors hover:bg-muted/30">
                  <div className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
                    <button
                      type="button"
                      onClick={() => toggleExpand(r.id)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <span className="truncate text-sm font-semibold">{r.customer_name ?? "—"}</span>
                          {(r.origin ?? "CRM") === "STORE" && (
                            <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                              Loja virtual
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {r.customer_company ? <><span className="font-medium text-foreground/80">Empresa:</span> {r.customer_company} · </> : null}
                          {formatDate(r.created_at)} · {itemCount} {itemCount === 1 ? "item" : "itens"} · qtde {qty}
                        </p>
                      </div>
                      <span className="shrink-0 text-sm font-bold tabular-nums sm:text-base">
                        {brl.format(Number(r.total ?? 0))}
                      </span>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label="Editar pedido"
                        title="Editar pedido"
                        onClick={() => navigate({ to: "/app/$slug/orders/$orderId/edit", params: { slug, orderId: r.id } })}
                        className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Enviar via WhatsApp"
                        title="Enviar via WhatsApp"
                        onClick={() => handleWhatsApp(r)}
                        className="hidden h-8 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:grid"
                      >
                        <WhatsAppIcon className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="Baixar PDF"
                        title="Baixar PDF"
                        onClick={() => handlePdf(r)}
                        className="hidden h-8 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:grid"
                      >
                        <FileText className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Aprovar e fechar pedido"
                        title="Aprovar e fechar pedido"
                        onClick={() => handleApprove(r)}
                        disabled={busyId === r.id || isClosed}
                        className="grid h-8 w-8 place-items-center rounded-md bg-emerald-600 text-white transition-colors hover:bg-emerald-700 disabled:opacity-40"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="Excluir"
                        onClick={() => setPendingDelete(r)}
                        disabled={busyId === r.id}
                        className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground/60 transition-colors hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>



                  {isOpen && (
                    <div className="mx-3 mb-3 rounded-lg border border-border/60 bg-muted/30 p-3 text-sm sm:mx-4">
                      <div>
                        <div className="mb-2 flex items-baseline justify-between gap-2">
                          <p className="text-xs font-semibold uppercase text-muted-foreground">
                            Itens
                          </p>
                          <span className="text-[10px] uppercase tracking-wider text-muted-foreground/80">
                            {isClosed ? "Pedido" : "Orçamento"} Nº {r.number ?? "-"}
                          </span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-sm">
                            <thead className="text-xs text-muted-foreground">
                              <tr className="border-b border-border">
                                <th className="py-1 text-left font-medium w-8">Nº</th>
                                <th className="py-1 text-left font-medium">Ref</th>
                                <th className="py-1 text-left font-medium">Produto</th>
                                <th className="py-1 text-right font-medium">Preço</th>
                                <th className="py-1 text-right font-medium">Qtd</th>
                                <th className="py-1 text-right font-medium">Subtotal</th>
                              </tr>
                            </thead>
                            <tbody>
                              {items.map((i, idx) => {
                                const q = Number(i.quantity ?? 0);
                                const p = Number(i.price ?? 0);
                                return (
                                  <tr key={i.id ?? idx} className="border-b border-border/50 last:border-0">
                                    <td className="py-1.5 text-muted-foreground tabular-nums">{idx + 1}</td>
                                    <td className="py-1.5 text-xs text-muted-foreground">{i.product_sku ?? "—"}</td>
                                    <td className="py-1.5">{i.product_name ?? "—"}</td>
                                    <td className="py-1.5 text-right tabular-nums">{brl.format(p)}</td>
                                    <td className="py-1.5 text-right tabular-nums">{q}</td>
                                    <td className="py-1.5 text-right font-medium tabular-nums">
                                      {brl.format(q * p)}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
                        <div>
                          <p className="text-xs text-muted-foreground">Pagamento</p>
                          <p className="font-medium">
                            {(r.installments ?? 1) > 1
                              ? `${r.installments}x a cada ${r.interval_days} dias`
                              : "À vista"}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Previsão de entrega</p>
                          <p className="font-medium">{formatDate(r.expected_delivery)}</p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Desconto</p>
                          <p className="font-medium">{brl.format(Number(r.discount ?? 0))}</p>
                        </div>
                      </div>

                      <div className="mt-4">
                        <p className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                          {(r.installments ?? 1) > 1 ? "Vencimentos" : "Vencimento"}
                        </p>
                        <ul className="flex flex-wrap gap-1.5">
                          {computeDueDates(r).map((d, idx, arr) => (
                            <li
                              key={idx}
                              className="rounded-md border border-border/60 bg-background px-2 py-0.5 text-xs tabular-nums"
                            >
                              {arr.length > 1 && (
                                <span className="mr-1 text-muted-foreground">{idx + 1}/{arr.length}</span>
                              )}
                              {d.toLocaleDateString("pt-BR")}
                            </li>
                          ))}
                        </ul>
                      </div>



                      {r.notes && (
                        <div className="mt-4">
                          <p className="text-xs font-semibold uppercase text-muted-foreground">
                            Observações
                          </p>
                          <p className="mt-1 whitespace-pre-wrap">{r.notes}</p>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          </>
        )}
      </div>
      )}

      <AlertDialog open={!!pendingDelete} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mover para a lixeira?</AlertDialogTitle>
            <AlertDialogDescription>
              O pedido #{pendingDelete?.number ?? ""} de {pendingDelete?.customer_name ?? ""} sairá da
              lista, mas poderá ser recuperado na aba Lixeira por {TRASH_RETENTION_DAYS} dias.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete}>Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!pendingPurge} onOpenChange={(o) => !o && setPendingPurge(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir definitivamente?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação não pode ser desfeita. O pedido #{pendingPurge?.number ?? ""} de{" "}
              {pendingPurge?.customer_name ?? ""} será removido permanentemente do banco de dados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handlePurge}>Excluir definitivamente</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <MobileDetailSheet
        row={mobileDetail}
        onClose={() => setMobileDetail(null)}
        onEdit={(r) => {
          setMobileDetail(null);
          navigate({ to: "/app/$slug/orders/$orderId/edit", params: { slug, orderId: r.id } });
        }}
        onApprove={(r) => { setMobileDetail(null); handleApprove(r); }}
        onDelete={(r) => { setMobileDetail(null); setPendingDelete(r); }}
        onWhats={handleWhatsApp}
        onPdf={handlePdf}
      />

      <OrderPdfPreview
        row={previewRow}
        company={companyInfo}
        onClose={() => setPreviewRow(null)}
      />

      <Outlet />
    </div>
  );
}

interface MobileRowProps {
  r: QuoteRow;
  isClosed: boolean;
  busy: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onApprove: () => void;
  onDelete: () => void;
  onWhats: () => void;
  onPdf: () => void;
}

function MobileOrderRow({ r, isClosed, busy, onOpen, onEdit, onApprove, onDelete, onWhats, onPdf }: MobileRowProps) {
  const ACTIONS_W = 192; // 4 botões * 48
  const [dx, setDx] = useState(0);
  const startX = useRef(0);
  const startY = useRef(0);
  const baseDx = useRef(0);
  const dragging = useRef(false);
  const moved = useRef(false);
  const axisLocked = useRef<"x" | "y" | null>(null);

  const onTouchStart = (e: React.TouchEvent) => {
    startX.current = e.touches[0].clientX;
    startY.current = e.touches[0].clientY;
    baseDx.current = dx;
    dragging.current = true;
    moved.current = false;
    axisLocked.current = null;
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (!dragging.current) return;
    const dxRaw = e.touches[0].clientX - startX.current;
    const dyRaw = e.touches[0].clientY - startY.current;
    if (!axisLocked.current) {
      if (Math.abs(dxRaw) < 6 && Math.abs(dyRaw) < 6) return;
      axisLocked.current = Math.abs(dxRaw) > Math.abs(dyRaw) ? "x" : "y";
    }
    if (axisLocked.current !== "x") return;
    moved.current = true;
    let next = baseDx.current + dxRaw;
    if (next > 0) next = next / 4;
    if (next < -ACTIONS_W - 30) next = -ACTIONS_W - 30 + (next + ACTIONS_W + 30) / 4;
    setDx(next);
  };
  const onTouchEnd = () => {
    dragging.current = false;
    setDx((cur) => {
      if (cur < -ACTIONS_W / 2) return -ACTIONS_W;
      return 0;
    });
  };

  const handleClick = () => {
    if (moved.current) return;
    if (dx !== 0) { setDx(0); return; }
    onOpen();
  };

  const items = r.quote_items ?? [];
  const qty = items.reduce((s, i) => s + Number(i.quantity ?? 0), 0);

  return (
    <li className="relative overflow-hidden bg-background">
      {/* Action layer behind */}
      <div className="absolute inset-y-0 right-0 flex" style={{ width: ACTIONS_W }}>
        <button
          type="button"
          onClick={() => { setDx(0); onWhats(); }}
          className="grid w-12 place-items-center bg-[#25D366] text-white"
          aria-label="WhatsApp"
        >
          <WhatsAppIcon className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={() => { setDx(0); onPdf(); }}
          className="grid w-12 place-items-center bg-slate-600 text-white"
          aria-label="PDF"
        >
          <FileText className="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={isClosed || busy}
          onClick={() => { setDx(0); onApprove(); }}
          className="grid w-12 place-items-center bg-emerald-600 text-white disabled:opacity-40"
          aria-label="Aprovar"
        >
          <Check className="h-5 w-5" />
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => { setDx(0); onDelete(); }}
          className="grid w-12 place-items-center bg-destructive text-white"
          aria-label="Excluir"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      {/* Foreground row */}
      <button
        type="button"
        onClick={handleClick}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        className="relative flex w-full items-center gap-3 bg-background px-3 py-3 text-left transition-transform"
        style={{ transform: `translateX(${dx}px)`, touchAction: "pan-y" }}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="truncate text-sm font-semibold">{r.customer_name ?? "—"}</span>
            {(r.origin ?? "CRM") === "STORE" && (
              <span className="shrink-0 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                Loja
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {r.customer_company ? <><span className="font-medium text-foreground/80">Empresa:</span> {r.customer_company} · </> : null}
            {formatDate(r.created_at)} · {items.length} {items.length === 1 ? "item" : "itens"} · {qty}
          </p>
        </div>
        <span className="shrink-0 text-sm font-bold tabular-nums">
          {brl.format(Number(r.total ?? 0))}
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" />
      </button>
    </li>
  );
}

interface MobileSheetProps {
  row: QuoteRow | null;
  onClose: () => void;
  onEdit: (r: QuoteRow) => void;
  onApprove: (r: QuoteRow) => void;
  onDelete: (r: QuoteRow) => void;
  onWhats: (r: QuoteRow) => void;
  onPdf: (r: QuoteRow) => void;
}

function MobileDetailSheet({ row, onClose, onEdit, onApprove, onDelete, onWhats, onPdf }: MobileSheetProps) {
  const isClosed = row ? CLOSED_STATUSES.has(row.status ?? "") : false;
  const items = row?.quote_items ?? [];
  return (
    <Sheet open={!!row} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-2xl p-0">
        {row && (
          <>
            <SheetHeader className="border-b border-border px-4 py-3 text-left">
              <SheetTitle className="text-base">
                {isClosed ? "Pedido" : "Orçamento"} Nº {row.number ?? "-"}
              </SheetTitle>
              <p className="text-sm text-muted-foreground">{row.customer_name ?? "—"}{row.customer_company ? ` · ${row.customer_company}` : ""}</p>
            </SheetHeader>

            <div className="space-y-4 px-4 py-4 text-sm">
              <div>
                <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Itens</p>
                <ul className="divide-y divide-border/60 rounded-lg border border-border/60">
                  {items.map((i, idx) => {
                    const q = Number(i.quantity ?? 0);
                    const p = Number(i.price ?? 0);
                    return (
                      <li key={i.id ?? idx} className="flex items-start justify-between gap-3 px-3 py-2">
                        <div className="min-w-0 flex gap-2">
                          <span className="shrink-0 text-xs text-muted-foreground tabular-nums pt-0.5">{idx + 1}.</span>
                          <div className="min-w-0">
                            {i.product_sku && (
                              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{i.product_sku}</p>
                            )}
                            <p className="truncate font-medium">{i.product_name ?? "—"}</p>
                            <p className="text-xs text-muted-foreground">{q} × {brl.format(p)}</p>
                          </div>
                        </div>
                        <span className="shrink-0 font-semibold tabular-nums">{brl.format(q * p)}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-muted-foreground">Data</p>
                  <p className="font-medium">{formatDate(row.created_at)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Total</p>
                  <p className="font-semibold">{brl.format(Number(row.total ?? 0))}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Pagamento</p>
                  <p className="font-medium">
                    {(row.installments ?? 1) > 1
                      ? `${row.installments}x / ${row.interval_days}d`
                      : "À vista"}
                  </p>
                </div>
              </div>

              <div>
                <p className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                  {(row.installments ?? 1) > 1 ? "Vencimentos" : "Vencimento"}
                </p>
                <ul className="flex flex-wrap gap-1.5">
                  {computeDueDates(row).map((d, idx, arr) => (
                    <li
                      key={idx}
                      className="rounded-md border border-border/60 bg-background px-2 py-0.5 text-xs tabular-nums"
                    >
                      {arr.length > 1 && (
                        <span className="mr-1 text-muted-foreground">{idx + 1}/{arr.length}</span>
                      )}
                      {d.toLocaleDateString("pt-BR")}
                    </li>
                  ))}
                </ul>
              </div>




              {row.notes && (
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Observações</p>
                  <p className="mt-1 whitespace-pre-wrap">{row.notes}</p>
                </div>
              )}
            </div>

            <div className="sticky bottom-0 grid grid-cols-2 gap-2 border-t border-border bg-background/95 p-3 backdrop-blur">
              <Button variant="outline" onClick={() => onEdit(row)}>
                <Pencil className="mr-1 h-4 w-4" /> Editar
              </Button>
              <Button variant="outline" onClick={() => onWhats(row)}>
                <WhatsAppIcon className="mr-1 h-4 w-4" /> WhatsApp
              </Button>
              <Button variant="outline" onClick={() => onPdf(row)}>
                <FileText className="mr-1 h-4 w-4" /> PDF
              </Button>
              {!isClosed ? (
                <Button className="bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => onApprove(row)}>
                  <Check className="mr-1 h-4 w-4" /> Aprovar
                </Button>
              ) : (
                <Button variant="outline" className="text-destructive" onClick={() => onDelete(row)}>
                  <Trash2 className="mr-1 h-4 w-4" /> Excluir
                </Button>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
