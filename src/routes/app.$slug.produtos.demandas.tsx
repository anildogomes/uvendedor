import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  BellRing,
  ChevronRight,
  ArrowLeft,
  Loader2,
  CheckCircle2,
  PackageCheck,
  Search,
  Send,
  Copy,
  Clock,
  Users,
  Factory,
  FileDown,
  FileSpreadsheet,
  AlertTriangle,
  TrendingUp,
  DollarSign,
  Tag,
  List as ListIcon,
  LayoutGrid,
  Settings2,
  Eye,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/app/$slug/produtos/demandas")({
  head: () => ({ meta: [
    { title: "Avise-me — Uvendedor" },
    { name: "description", content: "Acompanhe pedidos de reposição de produtos e clientes aguardando no CRM Uvendedor." },
    { property: "og:title", content: "Avise-me — Uvendedor" },
    { property: "og:description", content: "Pedidos de reposição e clientes aguardando no CRM Uvendedor." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: DemandsPage,
});

type DemandStatus = "open" | "in_progress" | "done" | "dismissed";
type Demand = {
  id: string;
  product_id: string | null;
  product_name: string;
  requested_qty: number;
  source: "crm" | "store" | "suggestion";
  requester_name: string | null;
  requester_whatsapp: string | null;
  requester_contact: string | null;
  status: DemandStatus;
  restock_pending: boolean;
  created_at: string;
  updated_at: string;
  suggested_reference: string | null;
  suggested_brand: string | null;
  suggested_details: string | null;
  image_urls: string[] | null;
};
type Product = { id: string; stock: number; brand: string | null; price: number | null; sku: string | null };

const onlyDigits = (s: string) => s.replace(/\D+/g, "");
const fmtPhone = (d: string | null) => {
  if (!d) return "";
  const x = onlyDigits(d);
  if (x.length === 11) return `(${x.slice(0, 2)}) ${x.slice(2, 7)}-${x.slice(7)}`;
  if (x.length === 10) return `(${x.slice(0, 2)}) ${x.slice(2, 6)}-${x.slice(6)}`;
  return d;
};
const fmtBRL = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function waLink(whatsapp: string, message: string) {
  const digits = onlyDigits(whatsapp);
  if (!digits) return null;
  const phone = digits.length <= 11 ? `55${digits}` : digits;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

function relativeDate(iso: string) {
  const d = new Date(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return "agora";
  if (diff < 3600) return `${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h`;
  if (diff < 604800) return `${Math.floor(diff / 86400)} d`;
  return d.toLocaleDateString("pt-BR");
}

type ViewMode = "list" | "brand";
type SortKey = "demands" | "recent" | "value";

const STATUS_META: Record<DemandStatus, { label: string; cls: string }> = {
  open: { label: "Novo", cls: "bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300" },
  in_progress: { label: "Em análise", cls: "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300" },
  done: { label: "Reabastecido", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" },
  dismissed: { label: "Descartada", cls: "bg-muted text-muted-foreground" },
};

const DEFAULT_TEMPLATE =
  "Olá {nome}! O produto *{produto}* ({marca}) já está disponível novamente por {preco}. Posso reservar para você?";

type ProductGroup = {
  product_id: string | null;
  product_name: string;
  sku: string | null;
  brand: string;
  stock: number;
  price: number;
  demands: Demand[];
  uniqueClients: number;
  totalQty: number;
  lastInStockISO: string | null;
  daysSinceCreated: number;
  priority: "Alta" | "Média" | "Baixa";
  status: DemandStatus;
  potentialValue: number;
};

function DemandsPage() {
  const { slug } = useParams({ from: "/app/$slug/produtos/demandas" });
  const { currentCompanyId } = useAuth();

  const [items, setItems] = useState<Demand[] | null>(null);
  const [productMap, setProductMap] = useState<Record<string, Product>>({});

  // Filters
  const [search, setSearch] = useState("");
  const [brandFilter, setBrandFilter] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<"all" | DemandStatus | "restock">("all");
  const [minDemands, setMinDemands] = useState<string>("");
  const [minDays, setMinDays] = useState<string>("");
  const [sort, setSort] = useState<SortKey>("demands");
  const [viewMode, setViewMode] = useState<ViewMode>("list");

  // Selection / modals
  const [selected, setSelected] = useState<Set<string>>(new Set()); // by group key
  const [orderOpen, setOrderOpen] = useState(false);
  const [customersOf, setCustomersOf] = useState<ProductGroup | null>(null);
  const [notifyOf, setNotifyOf] = useState<ProductGroup | null>(null);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [template, setTemplate] = useState<string>(() => {
    if (typeof window === "undefined") return DEFAULT_TEMPLATE;
    return localStorage.getItem("demands.template") || DEFAULT_TEMPLATE;
  });

  const load = async () => {
    if (!currentCompanyId) return;
    const { data, error } = await supabase
      .from("product_demands")
      .select(
        "id, product_id, product_name, requested_qty, source, requester_name, requester_whatsapp, requester_contact, status, restock_pending, created_at, updated_at, suggested_reference, suggested_brand, suggested_details, image_urls" as any,
      )
      .eq("company_id", currentCompanyId)
      .order("created_at", { ascending: false });
    if (error) toast.error(error.message);
    const list = ((data as unknown) as Demand[]) ?? [];
    setItems(list);

    const ids = Array.from(new Set(list.map((d) => d.product_id).filter(Boolean) as string[]));
    if (ids.length) {
      const { data: prods } = await supabase
        .from("products")
        .select("id, stock, brand, price, sku")
        .in("id", ids);
      const m: Record<string, Product> = {};
      (prods ?? []).forEach((p: any) => {
        m[p.id] = { id: p.id, stock: Number(p.stock ?? 0), brand: p.brand, price: Number(p.price ?? 0), sku: p.sku };
      });
      setProductMap(m);
    } else setProductMap({});
  };

  useEffect(() => {
    void load();
    // `load` é recriado a cada render e depende apenas de `currentCompanyId`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentCompanyId]);

  const updateMany = async (ids: string[], patch: Partial<Demand>) => {
    if (!ids.length) return;
    const { error } = await supabase.from("product_demands").update(patch as any).in("id", ids);
    if (error) return toast.error(error.message);
    toast.success("Atualizado.");
    load();
  };

  /* ---------- Aggregations ---------- */

  const groups = useMemo<ProductGroup[]>(() => {
    const map = new Map<string, ProductGroup>();
    (items ?? [])
      .filter((d) => d.status !== "dismissed")
      .forEach((d) => {
        const key = d.product_id ?? `name:${d.product_name}`;
        const prod = d.product_id ? productMap[d.product_id] : undefined;
        const brand = prod?.brand || "Sem marca";
        const stock = prod?.stock ?? 0;
        const price = prod?.price ?? 0;
        const g =
          map.get(key) ??
          ({
            product_id: d.product_id,
            product_name: d.product_name,
            sku: prod?.sku ?? null,
            brand,
            stock,
            price,
            demands: [],
            uniqueClients: 0,
            totalQty: 0,
            lastInStockISO: null,
            daysSinceCreated: 0,
            priority: "Baixa",
            status: d.status,
            potentialValue: 0,
          } as ProductGroup);
        g.demands.push(d);
        map.set(key, g);
      });

    return Array.from(map.values()).map((g) => {
      const clients = new Set(
        g.demands.map((d) => d.requester_whatsapp || d.requester_contact || d.requester_name || d.id),
      );
      const totalQty = g.demands.reduce((s, d) => s + (d.requested_qty || 0), 0);
      const oldest = g.demands.reduce(
        (min, d) => Math.min(min, new Date(d.created_at).getTime()),
        Date.now(),
      );
      const days = Math.floor((Date.now() - oldest) / 86400000);
      const priority: ProductGroup["priority"] =
        g.demands.length >= 5 || days > 14 ? "Alta" : g.demands.length >= 2 || days > 7 ? "Média" : "Baixa";
      const hasInProgress = g.demands.some((d) => d.status === "in_progress");
      const hasDone = g.demands.some((d) => d.status === "done");
      const status: DemandStatus = g.stock > 0 && hasDone ? "done" : hasInProgress ? "in_progress" : "open";
      return {
        ...g,
        uniqueClients: clients.size,
        totalQty,
        daysSinceCreated: days,
        priority,
        status,
        potentialValue: totalQty * g.price,
      };
    });
  }, [items, productMap]);

  /* ---------- KPIs ---------- */

  const kpis = useMemo(() => {
    const totalProducts = groups.length;
    const totalClients = new Set(
      groups.flatMap((g) => g.demands.map((d) => d.requester_whatsapp || d.requester_contact || d.requester_name || d.id)),
    ).size;
    const potentialValue = groups.reduce((s, g) => s + g.potentialValue, 0);
    const brandTally = new Map<string, number>();
    groups.forEach((g) => brandTally.set(g.brand, (brandTally.get(g.brand) ?? 0) + g.demands.length));
    const topBrand = Array.from(brandTally.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "—";
    const critical = groups.filter((g) => g.stock <= 0 && g.daysSinceCreated > 7).length;
    return { totalProducts, totalClients, potentialValue, topBrand, critical };
  }, [groups]);

  /* ---------- Filtering / sort ---------- */

  const allBrands = useMemo(
    () => Array.from(new Set(groups.map((g) => g.brand))).sort((a, b) => a.localeCompare(b, "pt-BR")),
    [groups],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minD = Number(minDemands) || 0;
    const minDD = Number(minDays) || 0;
    return groups
      .filter((g) => {
        if (brandFilter.length && !brandFilter.includes(g.brand)) return false;
        if (statusFilter === "restock") {
          if (!(g.stock > 0 && g.demands.some((d) => d.status !== "done"))) return false;
        } else if (statusFilter !== "all" && g.status !== statusFilter) return false;
        if (g.demands.length < minD) return false;
        if (g.daysSinceCreated < minDD) return false;
        if (!q) return true;
        const hay = `${g.product_name} ${g.sku ?? ""} ${g.brand}`.toLowerCase();
        if (hay.includes(q)) return true;
        return g.demands.some((d) =>
          `${d.requester_name ?? ""} ${d.requester_whatsapp ?? ""} ${d.requester_contact ?? ""}`
            .toLowerCase()
            .includes(q),
        );
      })
      .sort((a, b) => {
        if (sort === "demands") return b.demands.length - a.demands.length;
        if (sort === "value") return b.potentialValue - a.potentialValue;
        const aMax = Math.max(...a.demands.map((d) => new Date(d.created_at).getTime()));
        const bMax = Math.max(...b.demands.map((d) => new Date(d.created_at).getTime()));
        return bMax - aMax;
      });
  }, [groups, brandFilter, statusFilter, minDemands, minDays, search, sort]);

  const groupedByBrand = useMemo(() => {
    const m = new Map<string, ProductGroup[]>();
    filtered.forEach((g) => {
      const arr = m.get(g.brand) ?? [];
      arr.push(g);
      m.set(g.brand, arr);
    });
    return Array.from(m.entries()).sort((a, b) => b[1].length - a[1].length);
  }, [filtered]);

  /* ---------- Selection ---------- */

  const groupKey = (g: ProductGroup) => g.product_id ?? `name:${g.product_name}`;
  const toggleSel = (k: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  const selectAll = () => setSelected(new Set(filtered.map(groupKey)));
  const clearSel = () => setSelected(new Set());
  const selectedGroups = filtered.filter((g) => selected.has(groupKey(g)));

  /* ---------- Bulk actions ---------- */

  const bulkSetStatus = async (status: DemandStatus) => {
    const ids = selectedGroups.flatMap((g) => g.demands.map((d) => d.id));
    if (!ids.length) return toast.error("Selecione ao menos um produto.");
    await updateMany(ids, {
      status,
      ...(status === "done" ? { restock_pending: false } : {}),
    } as any);
    clearSel();
  };

  const deleteDemandIds = async (ids: string[]) => {
    if (!ids.length) return;
    if (!confirm(`Excluir ${ids.length} demanda(s)? Esta ação não pode ser desfeita.`)) return;
    const { error } = await supabase.from("product_demands").delete().in("id", ids);
    if (error) return toast.error(error.message);
    toast.success("Demanda(s) excluída(s).");
    clearSel();
    load();
  };

  const deleteGroup = (g: ProductGroup) => deleteDemandIds(g.demands.map((d) => d.id));
  const bulkDelete = () => deleteDemandIds(selectedGroups.flatMap((g) => g.demands.map((d) => d.id)));

  // Neutraliza fórmulas de planilha: textos iniciados por = + - @ (ou tab/CR) viram texto puro.
  const csvCell = (value: string): string => {
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return `"${safe.replace(/"/g, '""')}"`;
  };

  const exportOrderCSV = (gs: ProductGroup[]) => {
    const rows = [
      ["Marca", "SKU", "Produto", "Qtd. sugerida", "Clientes", "Valor potencial"],
      ...gs.map((g) => [g.brand, g.sku ?? "", g.product_name, String(g.totalQty), String(g.uniqueClients), fmtBRL(g.potentialValue)]),
    ];
    const csv = rows.map((r) => r.map(csvCell).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pedido-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("CSV exportado.");
  };

  const printOrderPDF = (gs: ProductGroup[]) => {
    // Escapa textos cadastrados para que nunca sejam interpretados como HTML.
    const esc = (v: unknown) =>
      String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] as string);
    const w = window.open("", "_blank", "width=900,height=700");
    if (!w) return toast.error("Bloqueio de pop-up impediu a impressão.");
    const byBrand = new Map<string, ProductGroup[]>();
    gs.forEach((g) => {
      const a = byBrand.get(g.brand) ?? [];
      a.push(g);
      byBrand.set(g.brand, a);
    });
    const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Pedido de reposição</title>
      <style>body{font:13px -apple-system,Segoe UI,Roboto,sans-serif;color:#111;padding:24px}h1{font-size:18px;margin:0 0 12px}h2{font-size:14px;margin:18px 0 6px;color:#444}table{width:100%;border-collapse:collapse;margin-bottom:8px}th,td{border:1px solid #ddd;padding:6px 8px;text-align:left}th{background:#f5f5f5}tfoot td{font-weight:600}</style>
    </head><body><h1>Pedido de reposição — ${new Date().toLocaleDateString("pt-BR")}</h1>
    ${Array.from(byBrand.entries())
      .map(
        ([brand, arr]) => `<h2>${esc(brand)}</h2><table><thead><tr><th>SKU</th><th>Produto</th><th>Qtd.</th><th>Clientes</th><th>Valor potencial</th></tr></thead><tbody>
        ${arr.map((g) => `<tr><td>${esc(g.sku ?? "-")}</td><td>${esc(g.product_name)}</td><td>${g.totalQty}</td><td>${g.uniqueClients}</td><td>${fmtBRL(g.potentialValue)}</td></tr>`).join("")}
        </tbody></table>`,
      )
      .join("")}
    <script>window.onload=()=>window.print()</script></body></html>`;
    w.document.write(html);
    w.document.close();
  };

  const copyOrderText = (gs: ProductGroup[]) => {
    const byBrand = new Map<string, ProductGroup[]>();
    gs.forEach((g) => {
      const a = byBrand.get(g.brand) ?? [];
      a.push(g);
      byBrand.set(g.brand, a);
    });
    const text = Array.from(byBrand.entries())
      .map(
        ([brand, arr]) =>
          `*${brand}*\n` +
          arr.map((g) => `• ${g.product_name}${g.sku ? ` (${g.sku})` : ""} — ${g.totalQty} un.`).join("\n"),
      )
      .join("\n\n");
    navigator.clipboard?.writeText(text);
    toast.success("Pedido copiado.");
  };

  /* ---------- Notify ---------- */

  const renderTemplate = (tpl: string, d: Demand, g: ProductGroup) =>
    tpl
      .replaceAll("{nome}", d.requester_name ?? "")
      .replaceAll("{produto}", g.product_name)
      .replaceAll("{marca}", g.brand)
      .replaceAll("{preco}", g.price ? fmtBRL(g.price) : "—");

  const saveTemplate = () => {
    localStorage.setItem("demands.template", template);
    toast.success("Template salvo.");
    setTemplateOpen(false);
  };

  /* ---------- Render ---------- */

  return (
    <div className="mx-auto w-full max-w-7xl px-3 py-4 sm:px-6 sm:py-6">
      {/* Back to Produtos */}
      <Link
        to="/app/$slug/produtos"
        params={{ slug }}
        aria-label="Voltar para Produtos"
        className="mb-3 hidden items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground xl:inline-flex"
      >
        <ArrowLeft className="h-4 w-4" /> Produtos
      </Link>

      {/* Header */}
      <header className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/app/$slug/produtos"
            params={{ slug }}
            aria-label="Voltar para Produtos"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#0a84ff] text-white shadow-[0_6px_16px_rgba(10,132,255,0.4)] transition active:scale-95 active:bg-[#0071e3] xl:hidden"
          >
            <ArrowLeft className="h-6 w-6 stroke-[2.5]" />
          </Link>
          <span className="truncate text-[26px] font-bold leading-tight tracking-[-0.04em] xl:hidden">Avise-me</span>
          <div className="hidden h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary xl:grid">
            <BellRing className="h-5 w-5" />
          </div>
          <div className="hidden min-w-0 xl:block">
            <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">Avise-me</h1>
            <p className="text-sm text-muted-foreground">
              Acompanhe produtos solicitados e clientes aguardando reposição
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => setTemplateOpen(true)}>
          <Settings2 className="mr-1 h-4 w-4" />
          <span className="hidden sm:inline">Template de mensagem</span>
          <span className="sm:hidden">Template</span>
        </Button>
      </header>

      {/* KPIs */}
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <Kpi icon={<TrendingUp className="h-4 w-4" />} label="Produtos em demanda" value={String(kpis.totalProducts)} />
        <Kpi icon={<Users className="h-4 w-4" />} label="Clientes aguardando" value={String(kpis.totalClients)} />
        <Kpi icon={<DollarSign className="h-4 w-4" />} label="Valor potencial" value={fmtBRL(kpis.potentialValue)} />
        <Kpi icon={<Tag className="h-4 w-4" />} label="Marca top" value={kpis.topBrand} />
        <Kpi
          icon={<AlertTriangle className="h-4 w-4" />}
          label="Críticos (>7 dias)"
          value={String(kpis.critical)}
          tone={kpis.critical > 0 ? "danger" : "default"}
        />
      </div>

      {/* Filters */}
      <div className="mb-3 rounded-xl border border-border bg-background p-3">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-[1fr_auto_auto_auto_auto_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar SKU, produto, marca ou cliente"
              className="pl-8"
            />
          </div>
          <BrandMultiSelect brands={allBrands} value={brandFilter} onChange={setBrandFilter} />
          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as any)}>
            <SelectTrigger className="min-w-[140px]"><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos status</SelectItem>
              <SelectItem value="open">Novo</SelectItem>
              <SelectItem value="in_progress">Em análise</SelectItem>
              <SelectItem value="done">Reabastecido</SelectItem>
              <SelectItem value="restock">Pronto p/ avisar</SelectItem>
            </SelectContent>
          </Select>
          <Input
            value={minDemands}
            onChange={(e) => setMinDemands(e.target.value.replace(/\D/g, ""))}
            placeholder="Min. demandas"
            className="w-[120px]"
            inputMode="numeric"
          />
          <Input
            value={minDays}
            onChange={(e) => setMinDays(e.target.value.replace(/\D/g, ""))}
            placeholder="Min. dias"
            className="w-[110px]"
            inputMode="numeric"
          />
          <Select value={sort} onValueChange={(v) => setSort(v as SortKey)}>
            <SelectTrigger className="min-w-[160px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="demands">Mais demandados</SelectItem>
              <SelectItem value="recent">Mais recentes</SelectItem>
              <SelectItem value="value">Maior valor</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-border p-0.5">
            <button
              onClick={() => setViewMode("list")}
              className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium ${viewMode === "list" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
            >
              <ListIcon className="h-3.5 w-3.5" /> Lista
            </button>
            <button
              onClick={() => setViewMode("brand")}
              className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium ${viewMode === "brand" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
            >
              <LayoutGrid className="h-3.5 w-3.5" /> Por marca
            </button>
          </div>

          {selected.size > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">{selected.size} selecionado(s)</span>
              <Button size="sm" variant="outline" onClick={() => setOrderOpen(true)}>
                <FileDown className="mr-1 h-4 w-4" /> Gerar pedido
              </Button>
              <Button size="sm" variant="outline" onClick={() => bulkSetStatus("in_progress")}>
                Marcar em análise
              </Button>
              <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" onClick={bulkDelete}>
                <Trash2 className="mr-1 h-4 w-4" /> Excluir
              </Button>
              <Button size="sm" variant="ghost" onClick={clearSel}>Limpar</Button>
            </div>
          )}
        </div>
      </div>

      {/* Content */}
      {items === null ? (
        <EmptyCard><Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" /> Carregando...</EmptyCard>
      ) : filtered.length === 0 ? (
        <EmptyCard>
          <Factory className="mx-auto mb-2 h-6 w-6 text-muted-foreground/60" />
          Nenhuma demanda encontrada com os filtros atuais.
        </EmptyCard>
      ) : viewMode === "list" ? (
        <ListView
          groups={filtered}
          selected={selected}
          onToggle={toggleSel}
          onSelectAll={selectAll}
          onClearAll={clearSel}
          onOpenCustomers={setCustomersOf}
          onNotify={setNotifyOf}
          onDelete={deleteGroup}
        />
      ) : (
        <BrandView
          grouped={groupedByBrand}
          onOpenCustomers={setCustomersOf}
          onCopyBrand={(arr) => copyOrderText(arr)}
        />
      )}

      {/* Order modal */}
      <OrderDialog
        open={orderOpen}
        onClose={() => setOrderOpen(false)}
        groups={selectedGroups}
        onCSV={() => exportOrderCSV(selectedGroups)}
        onPDF={() => printOrderPDF(selectedGroups)}
        onCopy={() => copyOrderText(selectedGroups)}
        onMarkOrdered={async () => {
          const ids = selectedGroups.flatMap((g) => g.demands.map((d) => d.id));
          await updateMany(ids, { status: "in_progress" } as any);
          setOrderOpen(false);
          clearSel();
        }}
      />

      {/* Customers modal */}
      <CustomersDialog
        group={customersOf}
        template={template}
        onClose={() => setCustomersOf(null)}
        onMarkNotified={async (id) => {
          await updateMany([id], { status: "done", restock_pending: false } as any);
        }}
        render={renderTemplate}
      />

      {/* Notify dialog */}
      <NotifyDialog
        group={notifyOf}
        template={template}
        onClose={() => setNotifyOf(null)}
        onMarkAllNotified={async () => {
          if (!notifyOf) return;
          await updateMany(
            notifyOf.demands.map((d) => d.id),
            { status: "done", restock_pending: false } as any,
          );
          setNotifyOf(null);
        }}
        render={renderTemplate}
      />

      {/* Template editor */}
      <Dialog open={templateOpen} onOpenChange={setTemplateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Template de mensagem</DialogTitle>
            <DialogDescription>
              Variáveis: <code>{"{nome}"}</code>, <code>{"{produto}"}</code>, <code>{"{marca}"}</code>, <code>{"{preco}"}</code>
            </DialogDescription>
          </DialogHeader>
          <Textarea rows={5} value={template} onChange={(e) => setTemplate(e.target.value)} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setTemplate(DEFAULT_TEMPLATE)}>Restaurar padrão</Button>
            <Button onClick={saveTemplate}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ---------- Subcomponents ---------- */

function Kpi({
  icon,
  label,
  value,
  tone = "default",
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  tone?: "default" | "danger";
}) {
  return (
    <div
      className={`rounded-xl border p-3 ${
        tone === "danger" ? "border-red-200 bg-red-50/60 dark:border-red-900/50 dark:bg-red-950/20" : "border-border bg-background"
      }`}
    >
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-1 truncate text-lg font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function BrandMultiSelect({
  brands,
  value,
  onChange,
}: {
  brands: string[];
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <Button
        variant="outline"
        className="w-full justify-between md:min-w-[180px]"
        onClick={() => setOpen((o) => !o)}
        type="button"
      >
        <span className="truncate">
          {value.length === 0 ? "Todas as marcas" : value.length === 1 ? value[0] : `${value.length} marcas`}
        </span>
        <ChevronRight className={`h-4 w-4 transition ${open ? "rotate-90" : ""}`} />
      </Button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute left-0 right-0 z-20 mt-1 max-h-64 overflow-y-auto rounded-lg border border-border bg-popover p-2 shadow-lg">
            {brands.length === 0 ? (
              <div className="px-2 py-1 text-xs text-muted-foreground">Sem marcas</div>
            ) : (
              brands.map((b) => {
                const checked = value.includes(b);
                return (
                  <label key={b} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted">
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() =>
                        onChange(checked ? value.filter((x) => x !== b) : [...value, b])
                      }
                    />
                    <span className="truncate text-sm">{b}</span>
                  </label>
                );
              })
            )}
            {value.length > 0 && (
              <button
                className="mt-1 w-full rounded-md px-2 py-1 text-left text-xs text-muted-foreground hover:bg-muted"
                onClick={() => onChange([])}
              >
                Limpar
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function PriorityBadge({ p }: { p: ProductGroup["priority"] }) {
  const cls =
    p === "Alta"
      ? "bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300"
      : p === "Média"
        ? "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
        : "bg-muted text-muted-foreground";
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${cls}`}>{p}</span>;
}

function StatusBadge({ s }: { s: DemandStatus }) {
  const m = STATUS_META[s];
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${m.cls}`}>{m.label}</span>;
}

function ListView({
  groups,
  selected,
  onToggle,
  onSelectAll,
  onClearAll,
  onOpenCustomers,
  onNotify,
  onDelete,
}: {
  groups: ProductGroup[];
  selected: Set<string>;
  onToggle: (k: string) => void;
  onSelectAll: () => void;
  onClearAll: () => void;
  onOpenCustomers: (g: ProductGroup) => void;
  onNotify: (g: ProductGroup) => void;
  onDelete: (g: ProductGroup) => void;
}) {
  const key = (g: ProductGroup) => g.product_id ?? `name:${g.product_name}`;
  const allChecked = groups.length > 0 && groups.every((g) => selected.has(key(g)));
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-background">
      {/* Desktop table */}
      <div className="hidden md:block">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="w-10 px-3 py-2">
                <Checkbox checked={allChecked} onCheckedChange={() => (allChecked ? onClearAll() : onSelectAll())} />
              </th>
              <th className="px-3 py-2 text-left">Produto</th>
              <th className="px-3 py-2 text-left">Marca</th>
              <th className="px-3 py-2 text-right">Demandas</th>
              <th className="px-3 py-2 text-right">Clientes</th>
              <th className="px-3 py-2 text-right">Dias</th>
              <th className="px-3 py-2 text-left">Prioridade</th>
              <th className="px-3 py-2 text-left">Status</th>
              <th className="px-3 py-2 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {groups.map((g) => {
              const k = key(g);
              const canNotify = g.stock > 0 && g.demands.some((d) => d.status !== "done");
              return (
                <tr key={k} className="hover:bg-muted/30">
                  <td className="px-3 py-2">
                    <Checkbox checked={selected.has(k)} onCheckedChange={() => onToggle(k)} />
                  </td>
                  <td className="px-3 py-2">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{g.product_name}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {g.sku ? `SKU ${g.sku} · ` : ""}Estoque: {g.stock}
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{g.brand}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{g.demands.length}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{g.uniqueClients}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{g.daysSinceCreated}d</td>
                  <td className="px-3 py-2"><PriorityBadge p={g.priority} /></td>
                  <td className="px-3 py-2"><StatusBadge s={g.status} /></td>
                  <td className="px-3 py-2">
                    <div className="flex items-center justify-end gap-1">
                      <Button size="sm" variant="ghost" onClick={() => onOpenCustomers(g)} title="Ver clientes">
                        <Eye className="h-4 w-4" />
                      </Button>
                      {canNotify && (
                        <Button
                          size="sm"
                          className="bg-emerald-600 hover:bg-emerald-700"
                          onClick={() => onNotify(g)}
                        >
                          <Send className="mr-1 h-3.5 w-3.5" /> Avisar
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => onDelete(g)} title="Excluir demandas" className="text-destructive hover:text-destructive">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <ul className="divide-y divide-border md:hidden">
        {groups.map((g) => {
          const k = key(g);
          const canNotify = g.stock > 0 && g.demands.some((d) => d.status !== "done");
          return (
            <li key={k} className="p-3">
              <div className="flex items-start gap-2">
                <Checkbox checked={selected.has(k)} onCheckedChange={() => onToggle(k)} className="mt-1" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-medium">{g.product_name}</span>
                    <PriorityBadge p={g.priority} />
                    <StatusBadge s={g.status} />
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {g.brand} · {g.demands.length} demandas · {g.uniqueClients} clientes · {g.daysSinceCreated}d · Estoque {g.stock}
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <Button size="sm" variant="outline" onClick={() => onOpenCustomers(g)}>
                      <Eye className="mr-1 h-3.5 w-3.5" /> Clientes
                    </Button>
                    {canNotify && (
                      <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700" onClick={() => onNotify(g)}>
                        <Send className="mr-1 h-3.5 w-3.5" /> Avisar
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => onDelete(g)} className="text-destructive hover:text-destructive">
                      <Trash2 className="mr-1 h-3.5 w-3.5" /> Excluir
                    </Button>
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function BrandView({
  grouped,
  onOpenCustomers,
  onCopyBrand,
}: {
  grouped: [string, ProductGroup[]][];
  onOpenCustomers: (g: ProductGroup) => void;
  onCopyBrand: (gs: ProductGroup[]) => void;
}) {
  return (
    <div className="space-y-3">
      {grouped.map(([brand, arr]) => {
        const totalClients = new Set(
          arr.flatMap((g) => g.demands.map((d) => d.requester_whatsapp || d.requester_contact || d.requester_name || d.id)),
        ).size;
        return (
          <section key={brand} className="overflow-hidden rounded-xl border border-border bg-background">
            <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-border bg-muted/40 px-3 py-2.5 sm:px-4">
              <div className="flex min-w-0 items-center gap-2">
                <Tag className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="truncate font-semibold">{brand}</span>
                <Badge variant="secondary" className="shrink-0">{arr.length} produtos</Badge>
                <Badge variant="outline" className="hidden shrink-0 sm:inline-flex">{totalClients} clientes</Badge>
              </div>
              <Button size="sm" variant="outline" onClick={() => onCopyBrand(arr)}>
                <Copy className="mr-1 h-4 w-4" /> <span className="hidden sm:inline">Copiar pedido</span><span className="sm:hidden">Copiar</span>
              </Button>
            </header>
            <ul className="divide-y divide-border">
              {arr.map((g) => (
                <li
                  key={g.product_id ?? g.product_name}
                  className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 hover:bg-muted/30 sm:px-4"
                  onClick={() => onOpenCustomers(g)}
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{g.product_name}</div>
                    <div className="mt-0.5 truncate text-xs text-muted-foreground">
                      {g.uniqueClients} cliente{g.uniqueClients > 1 ? "s" : ""} · {g.totalQty} un. · {g.daysSinceCreated}d
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <PriorityBadge p={g.priority} />
                    <span className="text-sm font-semibold tabular-nums">{g.demands.length}</span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function OrderDialog({
  open,
  onClose,
  groups,
  onCSV,
  onPDF,
  onCopy,
  onMarkOrdered,
}: {
  open: boolean;
  onClose: () => void;
  groups: ProductGroup[];
  onCSV: () => void;
  onPDF: () => void;
  onCopy: () => void;
  onMarkOrdered: () => void;
}) {
  const [qtys, setQtys] = useState<Record<string, number>>({});
  useEffect(() => {
    if (open) {
      const init: Record<string, number> = {};
      groups.forEach((g) => (init[g.product_id ?? g.product_name] = g.totalQty));
      setQtys(init);
    }
  }, [open, groups]);

  const total = groups.reduce((s, g) => {
    const q = qtys[g.product_id ?? g.product_name] ?? g.totalQty;
    return s + q * g.price;
  }, 0);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Gerar pedido para fornecedor</DialogTitle>
          <DialogDescription>
            Ajuste as quantidades sugeridas e exporte para enviar ao fornecedor.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[55vh] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-2 py-2 text-left">Produto</th>
                <th className="px-2 py-2 text-left">Marca</th>
                <th className="px-2 py-2 text-right">Qtd.</th>
                <th className="px-2 py-2 text-right">Valor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {groups.map((g) => {
                const k = g.product_id ?? g.product_name;
                const q = qtys[k] ?? g.totalQty;
                return (
                  <tr key={k}>
                    <td className="px-2 py-2">
                      <div className="truncate font-medium">{g.product_name}</div>
                      <div className="truncate text-xs text-muted-foreground">{g.sku ?? ""}</div>
                    </td>
                    <td className="px-2 py-2 text-muted-foreground">{g.brand}</td>
                    <td className="px-2 py-2 text-right">
                      <Input
                        value={String(q)}
                        onChange={(e) => setQtys((p) => ({ ...p, [k]: Number(e.target.value.replace(/\D/g, "")) || 0 }))}
                        className="ml-auto w-20 text-right"
                        inputMode="numeric"
                      />
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{fmtBRL(q * g.price)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3} className="px-2 py-2 text-right font-semibold">Total estimado</td>
                <td className="px-2 py-2 text-right font-semibold tabular-nums">{fmtBRL(total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <DialogFooter className="flex-col gap-2 sm:flex-row">
          <Button variant="outline" onClick={onCopy}><Copy className="mr-1 h-4 w-4" />Copiar</Button>
          <Button variant="outline" onClick={onCSV}><FileSpreadsheet className="mr-1 h-4 w-4" />Excel/CSV</Button>
          <Button variant="outline" onClick={onPDF}><FileDown className="mr-1 h-4 w-4" />PDF</Button>
          <Button onClick={onMarkOrdered}><CheckCircle2 className="mr-1 h-4 w-4" />Marcar como pedido gerado</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CustomersDialog({
  group,
  template,
  onClose,
  onMarkNotified,
  render,
}: {
  group: ProductGroup | null;
  template: string;
  onClose: () => void;
  onMarkNotified: (id: string) => void;
  render: (tpl: string, d: Demand, g: ProductGroup) => string;
}) {
  return (
    <Dialog open={!!group} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="truncate">{group?.product_name}</DialogTitle>
          <DialogDescription>
            {group?.uniqueClients} cliente(s) aguardando · Estoque: {group?.stock ?? 0}
          </DialogDescription>
        </DialogHeader>
        {group && (
          <div className="max-h-[55vh] space-y-2 overflow-y-auto">
            {group.demands.map((d) => {
              const link = d.requester_whatsapp ? waLink(d.requester_whatsapp, render(template, d, group)) : null;
              return (
                <div
                  key={d.id}
                  className="space-y-2 rounded-lg border border-border bg-background px-3 py-2"
                >
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <div className="truncate text-sm font-medium">{d.requester_name ?? "—"}</div>
                        {d.source === "suggestion" && (
                          <Badge variant="outline" className="shrink-0 border-amber-300 text-amber-700 dark:text-amber-300">Sugestão</Badge>
                        )}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {fmtPhone(d.requester_whatsapp) || d.requester_contact || "sem contato"} · {relativeDate(d.created_at)} · {d.requested_qty} un.
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      {d.status === "done" ? (
                        <Badge className="bg-emerald-600 hover:bg-emerald-600">Notificado</Badge>
                      ) : link ? (
                        <a
                          href={link}
                          target="_blank"
                          rel="noreferrer"
                          title="Enviar pelo WhatsApp"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
                        >
                          <WhatsAppIcon className="h-5 w-5" />
                        </a>
                      ) : (
                        <Badge variant="outline">Sem contato</Badge>
                      )}
                      {d.status !== "done" && (
                        <Button size="sm" variant="ghost" onClick={() => onMarkNotified(d.id)} title="Marcar como notificado">
                          <CheckCircle2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                  {(d.suggested_reference || d.suggested_brand || d.suggested_details || (d.image_urls && d.image_urls.length > 0)) && (
                    <div className="space-y-1 rounded-md bg-muted/40 p-2 text-xs">
                      {(d.suggested_reference || d.suggested_brand) && (
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
                          {d.suggested_reference && <span><b className="text-foreground">Ref:</b> {d.suggested_reference}</span>}
                          {d.suggested_brand && <span><b className="text-foreground">Marca:</b> {d.suggested_brand}</span>}
                        </div>
                      )}
                      {d.suggested_details && (
                        <p className="whitespace-pre-wrap text-muted-foreground">{d.suggested_details}</p>
                      )}
                      {d.image_urls && d.image_urls.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {d.image_urls.map((u) => (
                            <a key={u} href={u} target="_blank" rel="noreferrer">
                              <img src={u} alt="" className="h-14 w-14 rounded object-cover" />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function NotifyDialog({
  group,
  template,
  onClose,
  onMarkAllNotified,
  render,
}: {
  group: ProductGroup | null;
  template: string;
  onClose: () => void;
  onMarkAllNotified: () => void;
  render: (tpl: string, d: Demand, g: ProductGroup) => string;
}) {
  return (
    <Dialog open={!!group} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="truncate">Avisar — {group?.product_name}</DialogTitle>
          <DialogDescription>
            Clique no WhatsApp de cada cliente. Ao final, marque todos como notificados.
          </DialogDescription>
        </DialogHeader>
        {group && (
          <div className="max-h-[55vh] space-y-2 overflow-y-auto">
            {group.demands.map((d) => {
              const link = d.requester_whatsapp ? waLink(d.requester_whatsapp, render(template, d, group)) : null;
              return (
                <div
                  key={d.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{d.requester_name ?? "—"}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {fmtPhone(d.requester_whatsapp) || d.requester_contact || "sem contato"}
                    </div>
                  </div>
                  {link ? (
                    <a
                      href={link}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      <WhatsAppIcon className="h-5 w-5" />
                    </a>
                  ) : (
                    <Badge variant="outline" className="shrink-0">Sem contato</Badge>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <DialogFooter>
          <Button onClick={onMarkAllNotified} className="bg-emerald-600 hover:bg-emerald-700">
            <CheckCircle2 className="mr-1 h-4 w-4" /> Marcar todos como notificados
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EmptyCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-background p-10 text-center text-sm text-muted-foreground sm:p-12">
      {children}
    </div>
  );
}

function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M19.11 4.91A10.05 10.05 0 0 0 12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.27-1.38a9.93 9.93 0 0 0 4.76 1.21h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.84-7.01zm-7.07 15.24h-.01a8.23 8.23 0 0 1-4.2-1.15l-.3-.18-3.13.82.84-3.05-.2-.31a8.21 8.21 0 0 1-1.26-4.37c0-4.54 3.7-8.24 8.25-8.24 2.2 0 4.27.86 5.83 2.42a8.19 8.19 0 0 1 2.41 5.83c0 4.54-3.7 8.23-8.23 8.23zm4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.12-.16.25-.64.81-.78.97-.14.16-.29.18-.54.06-.25-.12-1.05-.39-2-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.02-.38.11-.5.11-.11.25-.29.37-.43.12-.14.16-.25.25-.41.08-.16.04-.31-.02-.43-.06-.12-.56-1.34-.76-1.84-.2-.48-.4-.41-.56-.42l-.48-.01c-.16 0-.43.06-.66.31-.23.25-.86.84-.86 2.05 0 1.21.88 2.38 1 2.55.12.16 1.73 2.64 4.19 3.7.59.25 1.04.4 1.4.51.59.19 1.12.16 1.55.1.47-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.14-1.18-.06-.11-.22-.17-.47-.29z"/>
    </svg>
  );
}
