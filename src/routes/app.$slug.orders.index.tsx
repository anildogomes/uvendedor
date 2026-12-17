import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  CalendarClock,
  Clock,
  EllipsisVertical,
  FileText,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from "sonner";
import { generateOrderPdf } from "@/lib/order-pdf";
import { OrderPdfPreview } from "@/components/order-pdf-preview";
import { computeDueDates } from "@/lib/due-dates";
import { B2B_STATUS_META, b2bNextStatus, b2bStatusLabel } from "@/lib/b2b-orders";
import { approveQuote } from "@/lib/quote-approval.functions";
import { brl as brlNumberFormat } from "@/lib/format";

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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { cn } from "@/lib/utils";
import { ShortcutList, type ShortcutItem } from "@/components/section-shortcut-list";

export const Route = createFileRoute("/app/$slug/orders/")({
  head: () => ({ meta: [{ title: "Pedidos — Uvendedor" }] }),
  component: OrdersPage,
});

interface QuoteItem {
  id?: string;
  product_name: string | null;
  product_sku: string | null;
  quantity: number | null;
  price: number | string | null;
  /** Snapshot B2B: preço de tabela e desconto unitário no momento da compra. */
  base_price?: number | null;
  discount?: number | null;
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
  buyer_customer_profile_id?: string | null;
  b2b_confirmed_at?: string | null;
  commercial_terms?: Record<string, unknown> | null;
  quote_items?: QuoteItem[];
  customers?: { phone: string | null } | null;
}

const brl = brlNumberFormat;

// Pedidos B2B seguem o fluxo comercial próprio (recebido -> ... -> concluído)
// e ficam "abertos" até a conclusão; concluídos/cancelados são encerrados.
const OPEN_STATUSES = new Set([
  "DRAFT",
  "SENT",
  "APPROVED",
  "RECEIVED",
  "IN_ANALYSIS",
  "SEPARATION",
  "INVOICED",
  "OUT_FOR_DELIVERY",
]);
const CLOSED_STATUSES = new Set(["CONVERTED", "REJECTED", "CANCELED", "COMPLETED"]);

type TabKey = "open" | "closed";
type PeriodKey = "today" | "week" | "month" | "quarter" | "year" | "all";
type OriginKey = "all" | "store" | "crm" | "b2b";
type SortKey = "recent" | "oldest" | "highest" | "lowest";

const PERIOD_LABELS: Record<PeriodKey, string> = {
  today: "Hoje",
  week: "Esta semana",
  month: "Neste mês",
  quarter: "Neste trimestre",
  year: "Neste ano",
  all: "Todo período",
};

const SORT_LABELS: Record<SortKey, string> = {
  recent: "Mais recentes",
  oldest: "Mais antigos",
  highest: "Maior valor",
  lowest: "Menor valor",
};

const STATUS_META: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: "Rascunho", cls: "bg-muted text-muted-foreground" },
  CONVERTED: {
    label: "Fechado",
    cls: "bg-status-converted/10 text-status-converted border border-status-converted/25",
  },
  REJECTED: {
    label: "Recusado",
    cls: "bg-status-rejected/10 text-status-rejected border border-status-rejected/25",
  },
  // Estados do pedido B2B (Enviado -> Recebido -> Em análise -> Aprovado ->
  // Separação -> Faturado -> Enviado para entrega -> Concluído / Cancelado).
  ...B2B_STATUS_META,
};

function StatusBadge({ status, className }: { status: string | null; className?: string }) {
  const meta = STATUS_META[status ?? "DRAFT"] ?? STATUS_META.DRAFT;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
        meta.cls,
        className,
      )}
    >
      {meta.label}
    </span>
  );
}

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
    lines.push(
      `• ${i.product_name ?? "-"} — ${qty} x ${brl.format(price)} = ${brl.format(qty * price)}`,
    );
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
  "id, number, customer_id, customer_name, customer_company, total, discount, status, origin, created_at, installments, interval_days, expected_delivery, notes, buyer_customer_profile_id, b2b_confirmed_at, commercial_terms, quote_items(id, product_name, product_sku, quantity, price, base_price, discount), customers(phone)";

// Consulta de reserva: usa `*` em quotes (não exige as colunas exclusivas do
// fluxo B2B, que podem não existir em bases mais antigas) e só as colunas
// presentes em quote_items. Evita que a página inteira caia em erro quando
// alguma coluna opcional não existe, mantendo a lista de orçamentos visível.
const SAFE_SELECT_COLS =
  "*, quote_items(id, product_name, product_sku, quantity, price), customers(phone)";

function SalesSectionMenu({ slug, onOpenList }: { slug: string; onOpenList: () => void }) {
  const navigate = useNavigate();

  const items = [
    {
      label: "Novo orçamento",
      icon: Plus,
      color: "bg-[#0a84ff]/12 text-[#0064d8]",
      onClick: () => navigate({ to: "/app/$slug/orders/new", params: { slug } }),
    },
    {
      label: "Lista de pedidos",
      icon: ClipboardList,
      color: "bg-[#30d158]/14 text-[#16803b]",
      onClick: onOpenList,
    },
    {
      label: "Clientes",
      icon: Users,
      color: "bg-[#bf5af2]/14 text-[#8944ab]",
      onClick: () => navigate({ to: "/app/$slug/customers", params: { slug } }),
    },
    {
      label: "Agendamentos",
      icon: CalendarClock,
      color: "bg-[#ff9f0a]/14 text-[#b25f00]",
      onClick: () => navigate({ to: "/app/$slug/atendimentos", params: { slug } }),
    },
    {
      label: "Lixeira",
      icon: Trash2,
      color: "bg-[#ff453a]/12 text-[#d70015]",
      onClick: () => navigate({ to: "/app/$slug/lixeira", params: { slug } }),
    },
  ];

  return (
    <div className="min-h-[calc(100svh-4rem)] bg-[#f2f2f7] pb-[calc(8rem+env(safe-area-inset-bottom))] text-black">
      <main className="mx-auto max-w-3xl px-4 pb-8 pt-6">
        <div className="mb-5 px-1">
          <h2 className="text-[34px] font-bold leading-[1.08] tracking-[-0.055em]">Vendas</h2>
        </div>

        <nav
          className="overflow-hidden rounded-[24px] border border-white/80 bg-white/66 shadow-[0_18px_50px_rgba(0,0,0,0.08)] backdrop-blur-2xl backdrop-saturate-150"
          aria-label="Menu de vendas"
        >
          {items.map(({ label, icon: Icon, color, onClick }) => (
            <button
              key={label}
              type="button"
              onClick={onClick}
              className="group flex min-h-[78px] w-full items-center gap-3.5 bg-white/58 px-4 text-left text-black transition active:bg-[#0a84ff]/[0.09] [&:not(:first-child)]:border-t [&:not(:first-child)]:border-black/[0.055]"
            >
              <span
                className={cn(
                  "grid h-12 w-12 shrink-0 place-items-center rounded-[15px] shadow-sm",
                  color,
                )}
              >
                <Icon className="h-[22px] w-[22px] stroke-[2.1]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[17px] font-semibold tracking-[-0.025em]">{label}</span>
              </span>
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-black/[0.035] text-black/25 transition-transform group-active:translate-x-0.5">
                <ChevronRight className="h-[17px] w-[17px]" />
              </span>
            </button>
          ))}
        </nav>
      </main>
    </div>
  );
}

function SettingsStyleShortcuts({
  slug,
  hidden,
  onOpenTab,
}: {
  slug: string;
  hidden?: boolean;
  onOpenTab: (t: TabKey) => void;
}) {
  const navigate = useNavigate();
  const rows: ShortcutItem[] = [
    {
      label: "Novo orçamento",
      icon: Plus,
      color: "bg-[#0a84ff]",
      onClick: () => navigate({ to: "/app/$slug/orders/new", params: { slug } }),
    },
    { label: "Orçamentos", icon: Clock, color: "bg-[#30d158]", onClick: () => onOpenTab("open") },
    { label: "Pedidos", icon: Check, color: "bg-[#5e5ce6]", onClick: () => onOpenTab("closed") },
    {
      label: "Clientes",
      icon: Users,
      color: "bg-[#bf5af2]",
      onClick: () => navigate({ to: "/app/$slug/customers", params: { slug } }),
    },
    {
      label: "Agendamentos",
      icon: CalendarClock,
      color: "bg-[#ff9f0a]",
      onClick: () => navigate({ to: "/app/$slug/atendimentos", params: { slug } }),
    },
    {
      label: "Lixeira",
      icon: Trash2,
      color: "bg-[#ff453a]",
      onClick: () => navigate({ to: "/app/$slug/lixeira", params: { slug } }),
    },
  ];
  return (
    <div className={cn("mt-5 lg:hidden", hidden && "hidden")}>
      <ShortcutList ariaLabel="Menu de vendas" items={rows} />
    </div>
  );
}

function OrdersPage() {
  const { currentCompanyId, currentMembership, isOwner } = useAuth();
  const approve = useServerFn(approveQuote);
  const canApprove = isOwner || currentMembership?.is_manager === true;
  const { slug } = Route.useParams();
  const navigate = useNavigate();
  const [rows, setRows] = useState<QuoteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabKey>("open");
  const [period, setPeriod] = useState<PeriodKey>("month");
  const [sortKey, setSortKey] = useState<SortKey>("recent");
  const [query, setQuery] = useState("");
  const [originFilter, setOriginFilter] = useState<OriginKey>("all");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [pendingDelete, setPendingDelete] = useState<QuoteRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [mobileDetail, setMobileDetail] = useState<QuoteRow | null>(null);
  const [companyInfo, setCompanyInfo] = useState<{
    name?: string | null;
    logoUrl?: string | null;
  } | null>(null);
  const [previewRow, setPreviewRow] = useState<QuoteRow | null>(null);
  const [mobileSalesMenuOpen, setMobileSalesMenuOpen] = useState(false);
  // Em celular/tablet a lista só aparece depois de tocar em "Orçamentos".
  // No PC a página abre no mesmo padrão de acessos em cards das páginas de
  // Produtos e Financeiro; a lista aparece ao escolher "Orçamentos" ou "Pedidos".
  const [mobileListOpen, setMobileListOpen] = useState(false);
  const [pcMenu, setPcMenu] = useState(true);
  useEffect(() => {
    try {
      if (sessionStorage.getItem("uv:orders-open-list") === "1") {
        sessionStorage.removeItem("uv:orders-open-list");
        setTab("open");
        setPcMenu(false);
        setMobileListOpen(true);
      }
    } catch {
      /* armazenamento indisponível: segue o fluxo normal */
    }
  }, []);

  useEffect(() => {
    if (!currentCompanyId) return;
    supabase
      .from("companies")
      .select("name, logo_url")
      .eq("id", currentCompanyId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) {
          console.error("[orders] falha ao carregar os dados da empresa:", error.message);
          return;
        }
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
    const run = (cols: string) =>
      supabase
        .from("quotes")
        .select(cols)
        .eq("company_id", currentCompanyId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(500);
    run(SELECT_COLS).then(({ data, error }) => {
      if (!error) {
        setRows((data as unknown as QuoteRow[]) ?? []);
        setLoading(false);
        return;
      }
      // Coluna opcional ausente na base (ex.: colunas do fluxo B2B): tenta a
      // consulta de reserva antes de mostrar erro ao usuário.
      console.warn("[orders] consulta completa falhou, tentando consulta reduzida:", error.message);
      run(SAFE_SELECT_COLS).then(({ data: safeData, error: safeError }) => {
        if (safeError) {
          // Sem este tratamento a lista era zerada silenciosamente a cada
          // erro de rede/RLS, parecendo que os pedidos-sumiram.
          console.error("[orders] falha ao carregar os pedidos:", safeError.message);
          setLoading(false);
          toast.error("Não foi possível carregar os pedidos.");
          return;
        }
        setRows((safeData as unknown as QuoteRow[]) ?? []);
        setLoading(false);
      });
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
        {
          event: "*",
          schema: "public",
          table: "quotes",
          filter: `company_id=eq.${currentCompanyId}`,
        },
        () => load(),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
  const storeCount = useMemo(
    () => filteredByPeriod.filter((r) => (r.origin ?? "CRM") === "STORE").length,
    [filteredByPeriod],
  );
  const b2bCount = useMemo(
    () => filteredByPeriod.filter((r) => (r.origin ?? "CRM") === "B2B").length,
    [filteredByPeriod],
  );
  const crmCount = filteredByPeriod.length - storeCount - b2bCount;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    let out = list;
    if (originFilter !== "all") {
      const want = originFilter === "store" ? "STORE" : originFilter === "b2b" ? "B2B" : "CRM";
      out = out.filter((r) => (r.origin ?? "CRM") === want);
    }
    if (!q) return out;
    return out.filter((r) => {
      const haystack = [
        r.customer_name ?? "",
        r.customer_company ?? "",
        r.number != null ? String(r.number) : "",
        (r.quote_items ?? []).map((i) => i.product_name ?? "").join(" "),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [list, query, originFilter]);

  const sorted = useMemo(() => {
    const arr = [...visible];
    const t = (r: QuoteRow) => new Date(r.created_at).getTime();
    switch (sortKey) {
      case "oldest":
        arr.sort((a, b) => t(a) - t(b));
        break;
      case "highest":
        arr.sort((a, b) => Number(b.total ?? 0) - Number(a.total ?? 0));
        break;
      case "lowest":
        arr.sort((a, b) => Number(a.total ?? 0) - Number(b.total ?? 0));
        break;
      default:
        arr.sort((a, b) => t(b) - t(a));
    }
    return arr;
  }, [visible, sortKey]);

  const openTotal = useMemo(() => open.reduce((s, r) => s + Number(r.total ?? 0), 0), [open]);
  const closedTotal = useMemo(() => closed.reduce((s, r) => s + Number(r.total ?? 0), 0), [closed]);

  const hasFilters = query.trim() !== "" || originFilter !== "all";
  const clearFilters = () => {
    setQuery("");
    setOriginFilter("all");
  };

  // Cards de acesso do PC (mesmo padrão visual de Produtos e Financeiro).
  const pcCardClass =
    "group flex items-start gap-3 rounded-xl border border-border/80 bg-card px-4 py-4 text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:border-primary/40 hover:bg-primary/[0.03]";
  const openSalesList = (t: TabKey) => {
    setTab(t);
    setPcMenu(false);
    setMobileListOpen(true);
  };
  const salesMenu: {
    key: string;
    icon: typeof Plus;
    title: string;
    desc: string;
    iconCls: string;
    to?:
      | "/app/$slug/orders/new"
      | "/app/$slug/customers"
      | "/app/$slug/atendimentos"
      | "/app/$slug/lixeira";
    onClick?: () => void;
  }[] = [
    {
      key: "new",
      icon: Plus,
      title: "Novo orçamento",
      desc: "Cadastre um orçamento manualmente para um cliente.",
      iconCls: "bg-[#0a84ff]/12 text-[#0064d8]",
      to: "/app/$slug/orders/new",
    },
    {
      key: "open",
      icon: Clock,
      title: "Orçamentos",
      desc: "Orçamentos em aberto e pedidos aguardando aprovação.",
      iconCls: "bg-[#30d158]/14 text-[#16803b]",
      onClick: () => openSalesList("open"),
    },
    {
      key: "closed",
      icon: Check,
      title: "Pedidos",
      desc: "Pedidos fechados, concluídos ou cancelados.",
      iconCls: "bg-[#5e5ce6]/14 text-[#4338ca]",
      onClick: () => openSalesList("closed"),
    },
    {
      key: "customers",
      icon: Users,
      title: "Clientes",
      desc: "Cadastro, histórico e dados dos seus clientes.",
      iconCls: "bg-[#bf5af2]/14 text-[#8944ab]",
      to: "/app/$slug/customers",
    },
    {
      key: "schedule",
      icon: CalendarClock,
      title: "Agendamentos",
      desc: "Visitas, retornos e compromissos da equipe.",
      iconCls: "bg-[#ff9f0a]/14 text-[#b25f00]",
      to: "/app/$slug/atendimentos",
    },
    {
      key: "trash",
      icon: Trash2,
      title: "Lixeira",
      desc: "Pedidos excluídos que ainda podem ser recuperados.",
      iconCls: "bg-[#ff453a]/12 text-[#d70015]",
      to: "/app/$slug/lixeira",
    },
  ];

  const toggleExpand = (id: string) => setExpanded((e) => ({ ...e, [id]: !e[id] }));

  const handleWhatsApp = (r: QuoteRow) => {
    const phone = (r.customers?.phone ?? "").replace(/\D/g, "");
    const text = encodeURIComponent(buildWhatsAppText(r));
    const url = phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`;
    window.open(url, "_blank", "noopener");
  };

  const handleApprove = async (r: QuoteRow) => {
    if ((r.origin ?? "CRM") === "B2B") {
      await handleSetStatus(r, b2bNextStatus(r.status) ?? "");
      return;
    }
    if (!canApprove) {
      toast.error("Somente proprietário ou gerente pode aprovar pedidos.");
      return;
    }
    setBusyId(r.id);
    try {
      await approve({ data: { quoteId: r.id } });
      toast.success(`Pedido #${r.number ?? ""} aprovado e fechado.`);
      load();
    } catch (error) {
      toast.error("Não foi possível aprovar.", {
        description: error instanceof Error ? error.message : "Tente novamente.",
      });
    } finally {
      setBusyId(null);
    }
  };

  // Fluxo de status do pedido B2B: apenas a distribuidora do próprio pedido
  // avança o fluxo (o banco valida a permissão e grava o responsável).
  const handleSetStatus = async (r: QuoteRow, status: string) => {
    if (!status) return;
    setBusyId(r.id);
    const { error } = await supabase.rpc("b2b_set_order_status", {
      p_quote_id: r.id,
      p_status: status,
      p_note: null,
    });
    setBusyId(null);
    if (error) {
      toast.error("Não foi possível atualizar o status do pedido.", {
        description: error.message,
      });
      return;
    }
    toast.success(`Pedido #${r.number ?? ""}: status ${b2bStatusLabel(status).toLowerCase()}.`);
    load();
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    if ((pendingDelete.origin ?? "CRM") === "B2B") {
      setPendingDelete(null);
      toast.error("Pedido B2B não pode ser excluído.", {
        description: "O histórico de compras é preservado. Use o cancelamento do pedido.",
      });
      return;
    }
    const id = pendingDelete.id;
    setPendingDelete(null);
    setBusyId(id);
    const { error } = await supabase
      .from("quotes")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id);
    setBusyId(null);
    if (error) {
      toast.error("Não foi possível excluir.", { description: error.message });
      return;
    }
    toast.success("Pedido movido para a lixeira.");
    setRows((rs) => rs.filter((x) => x.id !== id));
  };

  return (
    <>
      {mobileSalesMenuOpen && (
        <div>
          <div className="lg:hidden">
            <SalesSectionMenu slug={slug} onOpenList={() => setMobileSalesMenuOpen(false)} />
          </div>
        </div>
      )}

      {/* PC: menu de acessos em cards no mesmo padrão de Produtos e Financeiro */}
      <div
        className={cn(
          "mx-auto hidden w-full max-w-5xl px-4 pb-10 pt-5 sm:px-6 lg:block",
          !pcMenu && "lg:hidden",
        )}
      >
        <header className="mb-6 flex items-start gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-[13px] bg-primary/10 text-primary shadow-sm">
            <ClipboardList className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-3xl font-semibold leading-tight tracking-[-0.02em]">Vendas</h1>
          </div>
        </header>
        <div className="grid gap-3 sm:grid-cols-2">
          {salesMenu.map((item) => {
            const inner = (
              <>
                <div
                  className={cn(
                    "grid h-10 w-10 shrink-0 place-items-center rounded-xl",
                    item.iconCls,
                  )}
                >
                  <item.icon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="font-semibold">{item.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    {item.desc}
                  </p>
                </div>
              </>
            );
            return item.to ? (
              <Link key={item.key} to={item.to} params={{ slug }} className={pcCardClass}>
                {inner}
              </Link>
            ) : (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                className={pcCardClass}
              >
                {inner}
              </button>
            );
          })}
        </div>
      </div>

      <div
        className={cn(
          "mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8 lg:max-w-7xl lg:px-10 lg:py-12",
          mobileSalesMenuOpen && "hidden lg:block",
          pcMenu && "lg:hidden",
        )}
      >
        {!pcMenu && (
          <button
            type="button"
            onClick={() => setPcMenu(true)}
            aria-label="Voltar para Vendas"
            className="mb-4 hidden items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground lg:inline-flex"
          >
            <ArrowLeft className="h-4 w-4" /> Vendas
          </button>
        )}
        {/* Cabeçalho */}
        <header
          className={cn(
            "flex-wrap items-start justify-between gap-3",
            mobileListOpen ? "hidden lg:flex" : "flex",
          )}
        >
          <div className="flex min-w-0 items-start gap-3">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-[16px] bg-gradient-to-br from-[#0a84ff] to-[#5e5ce6] text-white shadow-[0_10px_24px_rgba(10,132,255,0.35)] lg:h-14 lg:w-14 lg:rounded-[18px]">
              <ClipboardList className="h-5 w-5 lg:h-6 lg:w-6" />
            </div>
            <div className="min-w-0">
              <h1 className="mt-0.5 text-[1.9rem] font-bold leading-tight tracking-[-0.045em] sm:text-3xl lg:text-[30px] lg:font-semibold lg:tracking-[-0.02em]">
                <span className="lg:hidden">Vendas</span>
                <span className="hidden lg:inline">
                  {tab === "open" ? "Orçamentos" : "Pedidos"}
                </span>
              </h1>
            </div>
          </div>
          <div className="hidden items-center gap-2 lg:flex">
            <Button
              variant="outline"
              asChild
              className="lg:h-11 lg:rounded-full lg:border-black/10 lg:bg-white/80 lg:px-5 lg:shadow-sm"
            >
              <Link to="/app/$slug/customers" params={{ slug }}>
                <Users className="h-4 w-4 sm:mr-1" />
                <span className="hidden sm:inline">Clientes</span>
              </Link>
            </Button>
            <Button
              variant="outline"
              asChild
              className="lg:h-11 lg:rounded-full lg:border-black/10 lg:bg-white/80 lg:px-5 lg:shadow-sm"
            >
              <Link to="/app/$slug/atendimentos" params={{ slug }}>
                <CalendarClock className="h-4 w-4 sm:mr-1" />
                <span className="hidden sm:inline">Agendamentos</span>
              </Link>
            </Button>
            <Button
              variant="outline"
              asChild
              className="lg:h-11 lg:rounded-full lg:border-black/10 lg:bg-white/80 lg:px-5 lg:shadow-sm"
            >
              <Link to="/app/$slug/lixeira" params={{ slug }}>
                <Trash2 className="h-4 w-4 sm:mr-1" />
                <span className="hidden sm:inline">Lixeira</span>
              </Link>
            </Button>
            <Button
              asChild
              className="lg:h-11 lg:rounded-full lg:bg-[#0a84ff] lg:px-6 lg:shadow-[0_8px_20px_rgba(10,132,255,0.35)] lg:hover:bg-[#0071e3]"
            >
              <Link to="/app/$slug/orders/new" params={{ slug }}>
                <Plus className="h-4 w-4 sm:mr-1" />
                <span className="hidden sm:inline">Novo orçamento</span>
              </Link>
            </Button>
          </div>
        </header>

        <SettingsStyleShortcuts
          slug={slug}
          hidden={mobileListOpen}
          onOpenTab={(t) => {
            setTab(t);
            setMobileListOpen(true);
          }}
        />

        {/* PC: seletor compacto no lugar dos boxes */}
        <div className="mt-6 hidden w-fit items-center gap-1 rounded-full bg-[#f2f2f7] p-1 lg:mt-8 lg:flex">
          {(
            [
              { k: "open", label: `Orçamentos (${open.length})` },
              { k: "closed", label: `Pedidos (${closed.length})` },
            ] as { k: TabKey; label: string }[]
          ).map((t) => (
            <button
              key={t.k}
              type="button"
              onClick={() => setTab(t.k)}
              aria-pressed={tab === t.k}
              className={cn(
                "rounded-full px-5 py-2 text-sm font-medium transition-colors",
                tab === t.k
                  ? "bg-white text-black shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Resumo — cada cartão também funciona como aba (somente celular/tablet) */}
        <div className="hidden">
          <StatCard
            icon={<Clock className="h-4 w-4" />}
            label="Orçamentos"
            count={open.length}
            total={openTotal}
            active={tab === "open"}
            onClick={() => setTab("open")}
          />
          <StatCard
            icon={<Check className="h-4 w-4" />}
            label="Pedidos"
            count={closed.length}
            total={closedTotal}
            active={tab === "closed"}
            onClick={() => setTab("closed")}
          />
        </div>

        <div className={cn(!mobileListOpen && "hidden lg:block", pcMenu && "lg:hidden")}>
          <div className="mt-5 flex items-center gap-3 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileListOpen(false)}
              aria-label="Voltar"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#0a84ff] text-white shadow-[0_6px_16px_rgba(10,132,255,0.4)] transition active:scale-95 active:bg-[#0071e3]"
            >
              <ChevronRight className="h-6 w-6 rotate-180 stroke-[2.5]" />
            </button>
            <h2 className="text-2xl font-bold tracking-tight">
              {tab === "open" ? "Orçamentos" : "Pedidos"}
            </h2>
          </div>
          {/* Barra de filtros */}
          <div className="mt-4 rounded-[20px] border border-white/70 bg-white/72 p-3 lg:mt-8 lg:rounded-[28px] lg:border-black/[0.05] lg:bg-white/90 lg:p-5 shadow-[0_10px_28px_rgba(0,0,0,0.05)] backdrop-blur-2xl">
            <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar cliente, empresa ou nº do pedido..."
                  className="pl-9 lg:h-12 lg:rounded-full lg:border-transparent lg:bg-[#f2f2f7] lg:pl-11 lg:text-[15px] lg:shadow-none lg:focus-visible:bg-white lg:focus-visible:ring-2 lg:focus-visible:ring-[#0a84ff]/40"
                />
              </div>
              <div className="grid grid-cols-2 gap-2 lg:w-96 lg:shrink-0">
                <Select value={period} onValueChange={(v) => setPeriod(v as PeriodKey)}>
                  <SelectTrigger aria-label="Período">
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
                <Select value={sortKey} onValueChange={(v) => setSortKey(v as SortKey)}>
                  <SelectTrigger aria-label="Ordenação">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
                      <SelectItem key={k} value={k}>
                        {SORT_LABELS[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {(
                [
                  { k: "all", label: `Todos (${filteredByPeriod.length})` },
                  { k: "store", label: `Loja virtual (${storeCount})` },
                  { k: "b2b", label: `Pedidos B2B (${b2bCount})` },
                  { k: "crm", label: `CRM (${crmCount})` },
                ] as { k: OriginKey; label: string }[]
              ).map((o) => (
                <button
                  key={o.k}
                  onClick={() => setOriginFilter(o.k)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-medium transition-colors lg:px-4 lg:py-1.5 lg:text-[13px]",
                    originFilter === o.k
                      ? "border-primary/30 bg-primary/10 text-primary lg:border-transparent lg:bg-[#0a84ff] lg:text-white lg:shadow-sm"
                      : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground lg:border-transparent lg:bg-[#f2f2f7]",
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {/* Contagem */}
          {!loading && sorted.length > 0 && (
            <p className="mt-4 px-1 text-xs text-muted-foreground">
              {sorted.length} {sorted.length === 1 ? "pedido" : "pedidos"} ·{" "}
              {PERIOD_LABELS[period].toLowerCase()}
            </p>
          )}

          {/* Lista */}
          <div className="mt-2">
            {loading ? (
              <ListSkeleton />
            ) : sorted.length === 0 ? (
              <EmptyState
                tab={tab}
                hasFilters={hasFilters}
                onClear={clearFilters}
                newOrderHref={{ to: "/app/$slug/orders/new", params: { slug } }}
              />
            ) : (
              <>
                {/* Mobile: linha com swipe */}
                <ul className="hidden">
                  {sorted.map((r) => (
                    <MobileOrderRow
                      key={r.id}
                      r={r}
                      isClosed={CLOSED_STATUSES.has(r.status ?? "")}
                      busy={busyId === r.id}
                      canApprove={canApprove}
                      onOpen={() => setMobileDetail(r)}
                      onEdit={() =>
                        navigate({
                          to: "/app/$slug/orders/$orderId/edit",
                          params: { slug, orderId: r.id },
                        })
                      }
                      onApprove={() => handleApprove(r)}
                      onDelete={() => setPendingDelete(r)}
                      onWhats={() => handleWhatsApp(r)}
                      onPdf={() => handlePdf(r)}
                    />
                  ))}
                </ul>
                {/* Desktop: linhas expansíveis */}
                <ul className="divide-y divide-black/[0.05] overflow-hidden rounded-[24px] border border-black/[0.05] bg-white/90 shadow-[0_18px_50px_rgba(0,0,0,0.07)] backdrop-blur-2xl lg:rounded-[30px]">
                  {sorted.map((r) => {
                    const items = r.quote_items ?? [];
                    const itemCount = items.length;
                    const qty = items.reduce((s, i) => s + Number(i.quantity ?? 0), 0);
                    const isOpen = expanded[r.id];
                    const isClosed = CLOSED_STATUSES.has(r.status ?? "");
                    const isB2b = (r.origin ?? "CRM") === "B2B";
                    const nextB2b = isB2b ? b2bNextStatus(r.status) : null;
                    return (
                      <li key={r.id} className="group transition-colors hover:bg-[#0a84ff]/[0.04]">
                        <div className="flex items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-4 lg:gap-5 lg:px-8 lg:py-5">
                          <button
                            type="button"
                            onClick={() => toggleExpand(r.id)}
                            aria-expanded={isOpen}
                            aria-label={isOpen ? "Recolher itens do pedido" : "Ver itens do pedido"}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left"
                          >
                            {isOpen ? (
                              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                            ) : (
                              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                            )}
                            <span className="hidden h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#0a84ff]/15 to-[#5e5ce6]/15 text-sm font-bold text-[#0a60d0] lg:grid">
                              {(r.customer_name ?? "?").trim().slice(0, 2).toUpperCase()}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span className="truncate text-sm font-semibold lg:text-base lg:tracking-[-0.015em]">
                                  {r.customer_name ?? "—"}
                                </span>
                                <StatusBadge status={r.status} />
                                {(r.origin ?? "CRM") === "STORE" && (
                                  <span className="shrink-0 rounded-full bg-status-converted/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-status-converted">
                                    Loja virtual
                                  </span>
                                )}
                                {isB2b && (
                                  <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                                    Pedido B2B
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                {r.customer_company ? (
                                  <>
                                    <span className="font-medium text-foreground/80">
                                      {r.customer_company}
                                    </span>{" "}
                                    ·{" "}
                                  </>
                                ) : null}
                                {formatDate(r.created_at)} · Nº {r.number ?? "-"} · {itemCount}{" "}
                                {itemCount === 1 ? "item" : "itens"} · qtde {qty}
                              </p>
                            </div>
                            <span className="shrink-0 text-sm font-bold tabular-nums sm:text-base lg:text-lg lg:tracking-[-0.02em]">
                              {brl.format(Number(r.total ?? 0))}
                            </span>
                          </button>

                          <div className="flex shrink-0 items-center gap-1">
                            {isB2b
                              ? nextB2b && (
                                  <Button
                                    size="sm"
                                    className="h-8 gap-1 rounded-full px-3 lg:h-10 lg:bg-[#30d158] lg:px-5 lg:shadow-[0_6px_16px_rgba(48,209,88,0.35)] lg:hover:bg-[#28b84c]"
                                    onClick={() => void handleSetStatus(r, nextB2b)}
                                    disabled={busyId === r.id}
                                    title={`Avançar para ${b2bStatusLabel(nextB2b)}`}
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                    {b2bStatusLabel(nextB2b)}
                                  </Button>
                                )
                              : !isClosed &&
                                canApprove && (
                                  <Button
                                    size="sm"
                                    className="h-8 gap-1 rounded-full px-3 lg:h-10 lg:bg-[#30d158] lg:px-5 lg:shadow-[0_6px_16px_rgba(48,209,88,0.35)] lg:hover:bg-[#28b84c]"
                                    onClick={() => handleApprove(r)}
                                    disabled={busyId === r.id}
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                    Aprovar
                                  </Button>
                                )}
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <button
                                  type="button"
                                  aria-label="Mais ações do pedido"
                                  className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:h-10 lg:w-10 lg:rounded-full lg:bg-[#f2f2f7]"
                                >
                                  <EllipsisVertical className="h-4 w-4" />
                                </button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-48">
                                {isB2b ? (
                                  <>
                                    {nextB2b && (
                                      <DropdownMenuItem
                                        onClick={() => void handleSetStatus(r, nextB2b)}
                                        disabled={busyId === r.id}
                                      >
                                        <Check className="mr-2 h-4 w-4" /> Avançar para{" "}
                                        {b2bStatusLabel(nextB2b)}
                                      </DropdownMenuItem>
                                    )}
                                    {!isClosed && (
                                      <DropdownMenuItem
                                        onClick={() => void handleSetStatus(r, "CANCELED")}
                                        disabled={busyId === r.id}
                                      >
                                        <XCircle className="mr-2 h-4 w-4" /> Cancelar pedido
                                      </DropdownMenuItem>
                                    )}
                                    <DropdownMenuItem onClick={() => handleWhatsApp(r)}>
                                      <WhatsAppIcon className="mr-2 h-4 w-4" /> Enviar WhatsApp
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => handlePdf(r)}>
                                      <FileText className="mr-2 h-4 w-4" /> Baixar PDF
                                    </DropdownMenuItem>
                                  </>
                                ) : (
                                  <>
                                    <DropdownMenuItem
                                      onClick={() =>
                                        navigate({
                                          to: "/app/$slug/orders/$orderId/edit",
                                          params: { slug, orderId: r.id },
                                        })
                                      }
                                    >
                                      <Pencil className="mr-2 h-4 w-4" /> Editar
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => handleWhatsApp(r)}>
                                      <WhatsAppIcon className="mr-2 h-4 w-4" /> Enviar WhatsApp
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => handlePdf(r)}>
                                      <FileText className="mr-2 h-4 w-4" /> Baixar PDF
                                    </DropdownMenuItem>
                                    {!isClosed && canApprove && (
                                      <DropdownMenuItem
                                        onClick={() => handleApprove(r)}
                                        disabled={busyId === r.id}
                                      >
                                        <Check className="mr-2 h-4 w-4" /> Aprovar e fechar
                                      </DropdownMenuItem>
                                    )}
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      className="text-destructive focus:text-destructive"
                                      onClick={() => setPendingDelete(r)}
                                    >
                                      <Trash2 className="mr-2 h-4 w-4" /> Excluir
                                    </DropdownMenuItem>
                                  </>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </div>

                        {isOpen && (
                          <OrderDetailPanel
                            r={r}
                            isClosed={isClosed}
                            companyId={currentCompanyId ?? null}
                          />
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        </div>

        <AlertDialog open={!!pendingDelete} onOpenChange={(o) => !o && setPendingDelete(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Mover pedido para a lixeira?</AlertDialogTitle>
              <AlertDialogDescription>
                O pedido #{pendingDelete?.number ?? ""} de {pendingDelete?.customer_name ?? ""} será
                movido para a lixeira. Você poderá recuperá-lo ou excluí-lo definitivamente depois.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction onClick={handleDelete}>Mover para a lixeira</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <MobileDetailSheet
          row={mobileDetail}
          canApprove={canApprove}
          onClose={() => setMobileDetail(null)}
          onEdit={(r) => {
            setMobileDetail(null);
            navigate({ to: "/app/$slug/orders/$orderId/edit", params: { slug, orderId: r.id } });
          }}
          onApprove={(r) => {
            setMobileDetail(null);
            handleApprove(r);
          }}
          onDelete={(r) => {
            setMobileDetail(null);
            setPendingDelete(r);
          }}
          onCancel={(r) => {
            setMobileDetail(null);
            void handleSetStatus(r, "CANCELED");
          }}
          onWhats={handleWhatsApp}
          onPdf={handlePdf}
        />

        <OrderPdfPreview
          row={previewRow}
          company={companyInfo}
          onClose={() => setPreviewRow(null)}
        />
      </div>
    </>
  );
}

/* ---------- Cartão de resumo / aba ---------- */

function StatCard({
  icon,
  label,
  count,
  total,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  count: number;
  total: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "rounded-xl border p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:rounded-[28px] lg:p-8 lg:shadow-[0_12px_34px_rgba(0,0,0,0.06)] lg:hover:-translate-y-1 lg:hover:shadow-[0_20px_44px_rgba(0,0,0,0.1)]",
        active
          ? "border-primary/40 bg-primary/5 ring-1 ring-primary/25 lg:border-transparent lg:bg-gradient-to-br lg:from-[#0a84ff]/12 lg:to-[#5e5ce6]/10 lg:ring-2 lg:ring-[#0a84ff]/40"
          : "border-border bg-background hover:bg-muted/40 lg:border-black/[0.05] lg:bg-white/85",
      )}
    >
      <div
        className={cn(
          "flex items-center gap-1.5 text-xs font-medium",
          active ? "text-primary" : "text-muted-foreground",
        )}
      >
        {icon}
        {label}
      </div>
      <div className="mt-2 text-2xl font-semibold tabular-nums leading-none lg:mt-3 lg:text-4xl lg:font-bold lg:tracking-[-0.04em]">
        {count}
      </div>
      <div className="mt-1 text-xs text-muted-foreground tabular-nums">{brl.format(total)}</div>
    </button>
  );
}

/* ---------- Estado vazio ---------- */

function EmptyState({
  tab,
  hasFilters,
  onClear,
  newOrderHref,
}: {
  tab: TabKey;
  hasFilters: boolean;
  onClear: () => void;
  newOrderHref: { to: "/app/$slug/orders/new"; params: { slug: string } };
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-background px-6 py-16 text-center">
      <div className="mb-4 grid h-14 w-14 place-items-center rounded-full bg-muted text-muted-foreground">
        {tab === "open" ? <ClipboardList className="h-6 w-6" /> : <Check className="h-6 w-6" />}
      </div>
      <h3 className="text-base font-semibold">
        {hasFilters
          ? "Nenhum pedido encontrado"
          : tab === "open"
            ? "Nenhum pedido em aberto"
            : "Nenhum pedido fechado"}
      </h3>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">
        {hasFilters
          ? "Ajuste a busca ou os filtros para ver mais resultados."
          : tab === "open"
            ? "Crie um novo orçamento ou aguarde pedidos da loja virtual."
            : "Pedidos fechados, recusados ou cancelados aparecem aqui."}
      </p>
      <div className="mt-4 flex items-center gap-2">
        {hasFilters && (
          <Button variant="outline" size="sm" onClick={onClear}>
            Limpar filtros
          </Button>
        )}
        {tab === "open" && (
          <Button size="sm" asChild>
            <Link {...newOrderHref}>
              <Plus className="mr-1 h-4 w-4" /> Novo orçamento
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}

/* ---------- Carregamento ---------- */

function ListSkeleton() {
  return (
    <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60 bg-background">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-4">
          <div className="h-8 w-8 shrink-0 animate-pulse rounded-md bg-muted" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-3.5 w-1/3 animate-pulse rounded bg-muted" />
            <div className="h-2.5 w-1/2 animate-pulse rounded bg-muted/70" />
          </div>
          <div className="h-3.5 w-24 animate-pulse rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}

/* ---------- Painel de detalhes (desktop) ---------- */

function OrderDetailPanel({
  r,
  isClosed,
  companyId,
}: {
  r: QuoteRow;
  isClosed: boolean;
  companyId: string | null;
}) {
  const items = r.quote_items ?? [];
  const isB2b = (r.origin ?? "CRM") === "B2B";
  return (
    <div className="mx-3 mb-3 rounded-lg border border-border/60 bg-muted/30 p-3 text-sm sm:mx-4">
      <div>
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <p className="text-xs font-semibold uppercase text-muted-foreground">Itens</p>
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground/80">
            {isClosed ? "Pedido" : "Orçamento"} Nº {r.number ?? "-"}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th className="w-12 py-1 pr-3 text-left font-medium">Nº</th>
                <th className="py-1 pr-3 text-left font-medium">Ref</th>
                <th className="py-1 pr-3 text-left font-medium">Produto</th>
                <th className="w-[104px] py-1 pr-3 text-right font-medium">Preço Unit.</th>
                {isB2b && <th className="w-[84px] py-1 pr-3 text-right font-medium">Desconto</th>}
                <th className="w-12 py-1 pr-3 text-center font-medium">Qtd</th>
                <th className="py-1 text-right font-medium">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i, idx) => {
                const q = Number(i.quantity ?? 0);
                const p = Number(i.price ?? 0);
                return (
                  <tr key={i.id ?? idx} className="border-b border-border/50 last:border-0">
                    <td className="w-12 py-2 pr-3 text-left tabular-nums">{idx + 1}</td>
                    <td className="py-2 pr-3 text-left text-xs text-muted-foreground">
                      {i.product_sku ?? "—"}
                    </td>
                    <td className="py-2 pr-3 text-left">{i.product_name ?? "—"}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{brl.format(p)}</td>
                    {isB2b && (
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {Number(i.discount ?? 0) > 0 ? brl.format(Number(i.discount ?? 0)) : "—"}
                      </td>
                    )}
                    <td className="w-12 py-2 pr-3 text-center tabular-nums">{q}</td>
                    <td className="py-2 text-right font-medium tabular-nums">
                      {brl.format(q * p)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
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
                <span className="mr-1 text-muted-foreground">
                  {idx + 1}/{arr.length}
                </span>
              )}
              {d.toLocaleDateString("pt-BR")}
            </li>
          ))}
        </ul>
      </div>

      {r.notes && (
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase text-muted-foreground">Observações</p>
          <p className="mt-1 whitespace-pre-wrap">{r.notes}</p>
        </div>
      )}

      {isB2b && (
        <>
          <div className="mt-4 rounded-md border border-primary/20 bg-primary/5 p-3">
            <p className="text-xs font-semibold uppercase text-muted-foreground">
              Condições comerciais confirmadas
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Pedido B2B com valores congelados no momento da compra: alterações posteriores no
              cadastro do produto não alteram este pedido.
            </p>
            <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
              <div>
                <p className="text-xs text-muted-foreground">Confirmado em</p>
                <p className="font-medium">{formatDate(r.b2b_confirmed_at ?? null)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Desconto total</p>
                <p className="font-medium">
                  {brl.format(Number((r.commercial_terms?.discount_total as number) ?? 0))}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Lista de preços</p>
                <p className="font-medium">{String(r.commercial_terms?.price_list_name ?? "—")}</p>
              </div>
            </div>
          </div>

          <B2bStatusHistory quoteId={r.id} companyId={companyId} />
        </>
      )}
    </div>
  );
}

/* ---------- Histórico de status do pedido B2B ---------- */

interface StatusHistoryRow {
  id: string;
  previous_status: string | null;
  new_status: string;
  changed_by_name: string | null;
  note: string | null;
  created_at: string;
}

function B2bStatusHistory({ quoteId, companyId }: { quoteId: string; companyId: string | null }) {
  const [history, setHistory] = useState<StatusHistoryRow[]>([]);

  useEffect(() => {
    if (!companyId) return;
    let active = true;
    supabase
      .from("quote_status_history")
      .select("id, previous_status, new_status, changed_by_name, note, created_at")
      .eq("quote_id", quoteId)
      .eq("company_id", companyId)
      .order("created_at", { ascending: true })
      .then(({ data }) => {
        if (active) setHistory((data ?? []) as unknown as StatusHistoryRow[]);
      });
    return () => {
      active = false;
    };
  }, [quoteId, companyId]);

  return (
    <div className="mt-4">
      <p className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
        Histórico de status
      </p>
      {history.length === 0 ? (
        <p className="text-xs text-muted-foreground">Sem movimentações registradas.</p>
      ) : (
        <ol className="space-y-1.5">
          {history.map((h) => (
            <li
              key={h.id}
              className="rounded-md border border-border/60 bg-background px-3 py-2 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">
                  {h.previous_status ? `${b2bStatusLabel(h.previous_status)} → ` : ""}
                  {b2bStatusLabel(h.new_status)}
                </span>
                <span className="text-muted-foreground">{formatDate(h.created_at)}</span>
              </div>
              <p className="mt-0.5 text-muted-foreground">
                Responsável: {h.changed_by_name ?? "sistema"}
                {h.note ? ` · ${h.note}` : ""}
              </p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/* ---------- Linha mobile com swipe ---------- */

interface MobileRowProps {
  r: QuoteRow;
  isClosed: boolean;
  busy: boolean;
  canApprove: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onApprove: () => void;
  onDelete: () => void;
  onWhats: () => void;
  onPdf: () => void;
}

function MobileOrderRow({
  r,
  isClosed,
  busy,
  canApprove,
  onOpen,
  onEdit,
  onApprove,
  onDelete,
  onWhats,
  onPdf,
}: MobileRowProps) {
  const ACTIONS_W = canApprove ? 192 : 144; // botões de ação * 48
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
    if (dx !== 0) {
      setDx(0);
      return;
    }
    onOpen();
  };

  const items = r.quote_items ?? [];
  const qty = items.reduce((s, i) => s + Number(i.quantity ?? 0), 0);

  return (
    <li className="relative overflow-hidden bg-background">
      {/* Ações atrás da linha */}
      <div className="absolute inset-y-0 right-0 flex" style={{ width: ACTIONS_W }}>
        <button
          type="button"
          onClick={() => {
            setDx(0);
            onWhats();
          }}
          className="grid w-12 place-items-center bg-[#25D366] text-white"
          aria-label="WhatsApp"
        >
          <WhatsAppIcon className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setDx(0);
            onPdf();
          }}
          className="grid w-12 place-items-center bg-muted-foreground text-background"
          aria-label="PDF"
        >
          <FileText className="h-4 w-4" />
        </button>
        {(canApprove || (r.origin ?? "CRM") === "B2B") && (
          <button
            type="button"
            disabled={isClosed || busy}
            onClick={() => {
              setDx(0);
              onApprove();
            }}
            className="grid w-12 place-items-center bg-primary text-primary-foreground disabled:opacity-40"
            aria-label="Aprovar"
          >
            <Check className="h-5 w-5" />
          </button>
        )}
        <button
          type="button"
          disabled={busy || (r.origin ?? "CRM") === "B2B"}
          onClick={() => {
            setDx(0);
            onDelete();
          }}
          className="grid w-12 place-items-center bg-destructive text-white disabled:opacity-40"
          aria-label="Excluir"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      {/* Linha visível */}
      <button
        type="button"
        onClick={handleClick}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        className="relative flex w-full items-center gap-3 bg-white/72 px-4 py-3.5 text-left transition-transform active:bg-black/[0.04]"
        style={{ transform: `translateX(${dx}px)`, touchAction: "pan-y" }}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate text-sm font-semibold">{r.customer_name ?? "—"}</span>
            <StatusBadge status={r.status} />
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {r.customer_company ? (
              <>
                <span className="font-medium text-foreground/80">{r.customer_company}</span> ·{" "}
              </>
            ) : null}
            {formatDate(r.created_at)} · Nº {r.number ?? "-"} · {items.length}{" "}
            {items.length === 1 ? "item" : "itens"} · {qty}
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
  canApprove: boolean;
  onClose: () => void;
  onEdit: (r: QuoteRow) => void;
  onApprove: (r: QuoteRow) => void;
  onDelete: (r: QuoteRow) => void;
  onCancel: (r: QuoteRow) => void;
  onWhats: (r: QuoteRow) => void;
  onPdf: (r: QuoteRow) => void;
}

function MobileDetailSheet({
  row,
  canApprove,
  onClose,
  onEdit,
  onApprove,
  onDelete,
  onCancel,
  onWhats,
  onPdf,
}: MobileSheetProps) {
  const isClosed = row ? CLOSED_STATUSES.has(row.status ?? "") : false;
  const isB2b = row ? (row.origin ?? "CRM") === "B2B" : false;
  const nextB2b = isB2b ? b2bNextStatus(row?.status ?? "") : null;
  const items = row?.quote_items ?? [];
  return (
    <Sheet open={!!row} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-2xl p-0">
        {row && (
          <>
            <SheetHeader className="border-b border-border px-4 py-3 text-left">
              <SheetTitle className="flex items-center gap-2 text-base">
                <span>
                  {isClosed ? "Pedido" : "Orçamento"} Nº {row.number ?? "-"}
                </span>
                <StatusBadge status={row.status} />
              </SheetTitle>
              <p className="text-sm text-muted-foreground">
                {row.customer_name ?? "—"}
                {row.customer_company ? ` · ${row.customer_company}` : ""}
              </p>
            </SheetHeader>

            <div className="space-y-4 px-4 py-4 text-sm">
              <div>
                <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Itens</p>
                <ul className="divide-y divide-border/60 rounded-lg border border-border/60">
                  {items.map((i, idx) => {
                    const q = Number(i.quantity ?? 0);
                    const p = Number(i.price ?? 0);
                    return (
                      <li
                        key={i.id ?? idx}
                        className="flex items-start justify-between gap-3 px-3 py-2"
                      >
                        <div className="min-w-0 flex gap-2">
                          <span className="shrink-0 pt-0.5 text-xs text-muted-foreground tabular-nums">
                            {idx + 1}.
                          </span>
                          <div className="min-w-0">
                            {i.product_sku && (
                              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                                {i.product_sku}
                              </p>
                            )}
                            <p className="truncate font-medium">{i.product_name ?? "—"}</p>
                            <p className="text-xs text-muted-foreground">
                              {q} × {brl.format(p)}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 font-semibold tabular-nums">
                          {brl.format(q * p)}
                        </span>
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
                        <span className="mr-1 text-muted-foreground">
                          {idx + 1}/{arr.length}
                        </span>
                      )}
                      {d.toLocaleDateString("pt-BR")}
                    </li>
                  ))}
                </ul>
              </div>

              {row.notes && (
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">
                    Observações
                  </p>
                  <p className="mt-1 whitespace-pre-wrap">{row.notes}</p>
                </div>
              )}
            </div>

            <div className="sticky bottom-0 grid grid-cols-2 gap-2 border-t border-border bg-background/95 p-3 backdrop-blur">
              {isB2b ? (
                <>
                  {nextB2b && (
                    <Button onClick={() => onApprove(row)}>
                      <Check className="mr-1 h-4 w-4" /> {b2bStatusLabel(nextB2b)}
                    </Button>
                  )}
                  {!isClosed && (
                    <Button variant="outline" onClick={() => onCancel(row)}>
                      <XCircle className="mr-1 h-4 w-4" /> Cancelar
                    </Button>
                  )}
                  <Button variant="outline" onClick={() => onWhats(row)}>
                    <WhatsAppIcon className="mr-1 h-4 w-4" /> WhatsApp
                  </Button>
                  <Button variant="outline" onClick={() => onPdf(row)}>
                    <FileText className="mr-1 h-4 w-4" /> PDF
                  </Button>
                </>
              ) : (
                <>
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
                    canApprove ? (
                      <Button onClick={() => onApprove(row)}>
                        <Check className="mr-1 h-4 w-4" /> Aprovar
                      </Button>
                    ) : null
                  ) : (
                    <Button
                      variant="outline"
                      className="text-destructive"
                      onClick={() => onDelete(row)}
                    >
                      <Trash2 className="mr-1 h-4 w-4" /> Excluir
                    </Button>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
