import { createFileRoute, Link, useParams } from "@tanstack/react-router";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  BellRing,
  ChevronRight,
  Loader2,
  CheckCircle2,
  XCircle,
  MessageCircle,
  PackageCheck,
  Search,
  Send,
  Copy,
  Clock,
  Store,
  Users,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MoreHorizontal } from "lucide-react";

export const Route = createFileRoute("/app/$slug/estoque/demandas")({
  head: () => ({ meta: [{ title: "Demandas — Uvendedor" }] }),
  component: DemandsPage,
});

type DemandStatus = "open" | "in_progress" | "done" | "dismissed";
type Demand = {
  id: string;
  product_id: string | null;
  product_name: string;
  requested_qty: number;
  source: "crm" | "store";
  requester_name: string | null;
  requester_whatsapp: string | null;
  requester_contact: string | null;
  status: DemandStatus;
  restock_pending: boolean;
  created_at: string;
};

const onlyDigits = (s: string) => s.replace(/\D+/g, "");
const fmtPhone = (d: string | null) => {
  if (!d) return "";
  const x = onlyDigits(d);
  if (x.length === 11) return `(${x.slice(0, 2)}) ${x.slice(2, 7)}-${x.slice(7)}`;
  if (x.length === 10) return `(${x.slice(0, 2)}) ${x.slice(2, 6)}-${x.slice(6)}`;
  return d;
};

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

const STATUS_LABEL: Record<DemandStatus, string> = {
  open: "Pendente",
  in_progress: "Em andamento",
  done: "Notificado",
  dismissed: "Descartada",
};

function DemandsPage() {
  const { slug } = useParams({ from: "/app/$slug/estoque/demandas" });
  const { currentCompanyId } = useAuth();
  const [items, setItems] = useState<Demand[] | null>(null);
  const [stockByProduct, setStockByProduct] = useState<Record<string, number>>({});
  const [brandByProduct, setBrandByProduct] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<"open" | "in_progress" | "done" | "dismissed" | "all">("open");
  const [sourceFilter, setSourceFilter] = useState<"all" | "store" | "crm">("all");
  const [brandFilter, setBrandFilter] = useState<string>("all");
  const [restockOnly, setRestockOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [bulkProductId, setBulkProductId] = useState<string | null>(null);

  const load = async () => {
    if (!currentCompanyId) return;
    const { data, error } = await supabase
      .from("product_demands")
      .select(
        "id, product_id, product_name, requested_qty, source, requester_name, requester_whatsapp, requester_contact, status, restock_pending, created_at",
      )
      .eq("company_id", currentCompanyId)
      .order("created_at", { ascending: false });
    if (error) toast.error(error.message);
    const list = (data as Demand[]) ?? [];
    setItems(list);

    const productIds = Array.from(new Set(list.map((d) => d.product_id).filter(Boolean) as string[]));
    if (productIds.length) {
      const { data: prods } = await supabase
        .from("products")
        .select("id, stock, brand")
        .in("id", productIds);
      const map: Record<string, number> = {};
      const bmap: Record<string, string> = {};
      (prods ?? []).forEach((p: { id: string; stock: number | null; brand: string | null }) => {
        map[p.id] = Number(p.stock ?? 0);
        if (p.brand) bmap[p.id] = p.brand;
      });
      setStockByProduct(map);
      setBrandByProduct(bmap);
    } else {
      setStockByProduct({});
      setBrandByProduct({});
    }
  };

  useEffect(() => { load(); }, [currentCompanyId]);

  const setStatus = async (id: string, status: DemandStatus) => {
    const patch: { status: DemandStatus; restock_pending?: boolean; restock_notified_at?: string } = { status };
    if (status === "done") {
      patch.restock_pending = false;
      patch.restock_notified_at = new Date().toISOString();
    }
    const { error } = await supabase.from("product_demands").update(patch).eq("id", id);
    if (error) return toast.error(error.message);
    toast.success(status === "done" ? "Marcada como notificada." : "Status atualizado.");
    load();
  };

  const counts = useMemo(() => {
    const c = { open: 0, in_progress: 0, done: 0, dismissed: 0, total: 0 };
    (items ?? []).forEach((d) => { c[d.status]++; c.total++; });
    return c;
  }, [items]);

  const available = useMemo(() => {
    if (!items) return [];
    return items.filter(
      (d) =>
        (d.status === "open" || d.status === "in_progress") &&
        d.product_id &&
        (stockByProduct[d.product_id] ?? 0) > 0,
    );
  }, [items, stockByProduct]);

  const availableByProduct = useMemo(() => {
    const groups = new Map<string, { product_id: string; product_name: string; demands: Demand[] }>();
    available.forEach((d) => {
      if (!d.product_id) return;
      const g = groups.get(d.product_id) ?? { product_id: d.product_id, product_name: d.product_name, demands: [] };
      g.demands.push(d);
      groups.set(d.product_id, g);
    });
    return Array.from(groups.values()).sort((a, b) => a.product_name.localeCompare(b.product_name, "pt-BR"));
  }, [available]);

  const brandsAvailable = useMemo(() => {
    const set = new Set<string>();
    (items ?? []).forEach((d) => {
      const b = d.product_id ? brandByProduct[d.product_id] : undefined;
      if (b) set.add(b);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [items, brandByProduct]);

  const filtered = useMemo(() => {
    if (!items) return [];
    const q = search.trim().toLowerCase();
    return items.filter((d) => {
      if (tab !== "all" && d.status !== tab) return false;
      if (sourceFilter !== "all" && d.source !== sourceFilter) return false;
      if (brandFilter !== "all") {
        const b = d.product_id ? brandByProduct[d.product_id] : undefined;
        if ((b ?? "") !== brandFilter) return false;
      }
      if (restockOnly) {
        if (!d.product_id || (stockByProduct[d.product_id] ?? 0) <= 0) return false;
      }
      if (q) {
        const brand = d.product_id ? brandByProduct[d.product_id] ?? "" : "";
        const hay = `${d.product_name} ${brand} ${d.requester_name ?? ""} ${d.requester_whatsapp ?? ""} ${d.requester_contact ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, tab, sourceFilter, brandFilter, restockOnly, search, stockByProduct, brandByProduct]);

  // Group filtered by product for cleaner reading
  const groupedFiltered = useMemo(() => {
    const groups = new Map<string, { key: string; product_id: string | null; product_name: string; demands: Demand[] }>();
    filtered.forEach((d) => {
      const key = d.product_id ?? `name:${d.product_name}`;
      const g = groups.get(key) ?? { key, product_id: d.product_id, product_name: d.product_name, demands: [] };
      g.demands.push(d);
      groups.set(key, g);
    });
    return Array.from(groups.values()).sort(
      (a, b) =>
        b.demands[0].created_at.localeCompare(a.demands[0].created_at) ||
        a.product_name.localeCompare(b.product_name, "pt-BR"),
    );
  }, [filtered]);

  const bulkGroup = bulkProductId ? availableByProduct.find((g) => g.product_id === bulkProductId) ?? null : null;

  const markBulkNotified = async () => {
    if (!bulkGroup) return;
    const ids = bulkGroup.demands.map((d) => d.id);
    const { error } = await supabase
      .from("product_demands")
      .update({ status: "done", restock_pending: false, restock_notified_at: new Date().toISOString() })
      .in("id", ids);
    if (error) return toast.error(error.message);
    toast.success(`${ids.length} demanda(s) marcadas como notificadas.`);
    setBulkProductId(null);
    load();
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      {/* Breadcrumb + header */}
      <nav aria-label="breadcrumb" className="mb-3 flex items-center gap-1 text-xs text-muted-foreground">
        <Link to="/app/$slug/estoque" params={{ slug }} className="hover:text-foreground">Estoque</Link>
        <ChevronRight className="h-3 w-3" />
        <span className="text-foreground">Demandas</span>
      </nav>

      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary">
            <BellRing className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Demandas</h1>
            <p className="text-sm text-muted-foreground">Itens com demanda — filtre por marca para fazer pedido com o fornecedor e avise os clientes via WhatsApp quando chegar.</p>
          </div>
        </div>
      </header>

      {/* KPI cards */}
      <section className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiCard icon={<Clock className="h-4 w-4" />} label="Pendentes" value={counts.open} tone="default" active={tab === "open"} onClick={() => setTab("open")} />
        <KpiCard icon={<MessageCircle className="h-4 w-4" />} label="Em andamento" value={counts.in_progress} tone="default" active={tab === "in_progress"} onClick={() => setTab("in_progress")} />
        <KpiCard icon={<PackageCheck className="h-4 w-4" />} label="Prontas p/ avisar" value={available.length} tone="success" active={restockOnly} onClick={() => setRestockOnly((v) => !v)} />
        <KpiCard icon={<CheckCircle2 className="h-4 w-4" />} label="Notificadas" value={counts.done} tone="default" active={tab === "done"} onClick={() => setTab("done")} />
      </section>

      {/* Restock highlight */}
      {availableByProduct.length > 0 && (
        <section className="mb-6 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 dark:border-emerald-900/40 dark:bg-emerald-950/30">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <PackageCheck className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-emerald-900 dark:text-emerald-100">
                Reposição disponível
              </h2>
              <Badge variant="secondary">{availableByProduct.length} produto(s)</Badge>
            </div>
            <span className="text-xs text-emerald-900/70 dark:text-emerald-200/70">
              Estoque voltou — avise os interessados em lote.
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {availableByProduct.map((g) => (
              <div key={g.product_id} className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200/70 bg-background px-3 py-2 text-sm dark:border-emerald-900/40">
                <div className="min-w-0">
                  <div className="truncate font-medium">{g.product_name}</div>
                  <div className="text-xs text-muted-foreground">
                    {g.demands.length} interessado(s) · {stockByProduct[g.product_id] ?? 0} em estoque
                  </div>
                </div>
                <Button size="sm" className="shrink-0 bg-emerald-600 hover:bg-emerald-700" onClick={() => setBulkProductId(g.product_id)}>
                  <Send className="mr-1 h-4 w-4" /> Avisar todos
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Toolbar */}
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
          <TabsList>
            <TabsTrigger value="open">Pendentes</TabsTrigger>
            <TabsTrigger value="in_progress">Em andamento</TabsTrigger>
            <TabsTrigger value="done">Notificadas</TabsTrigger>
            <TabsTrigger value="dismissed">Descartadas</TabsTrigger>
            <TabsTrigger value="all">Todas</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 sm:flex-initial">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar produto ou cliente" className="pl-8" />
          </div>
          <Select value={sourceFilter} onValueChange={(v) => setSourceFilter(v as typeof sourceFilter)}>
            <SelectTrigger className="w-[140px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas origens</SelectItem>
              <SelectItem value="store">Loja virtual</SelectItem>
              <SelectItem value="crm">CRM</SelectItem>
            </SelectContent>
          </Select>
          <Select value={brandFilter} onValueChange={setBrandFilter}>
            <SelectTrigger className="w-[180px]"><SelectValue placeholder="Marca" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as marcas</SelectItem>
              {brandsAvailable.map((b) => (
                <SelectItem key={b} value={b}>{b}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* List */}
      {items === null ? (
        <EmptyCard>
          <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" /> Carregando...
        </EmptyCard>
      ) : filtered.length === 0 ? (
        <EmptyCard>
          <BellRing className="mx-auto mb-2 h-6 w-6 text-muted-foreground/60" />
          Nenhuma demanda nesta visualização.
        </EmptyCard>
      ) : (
        <div className="space-y-3">
          {groupedFiltered.map((group) => {
            const stock = group.product_id ? stockByProduct[group.product_id] ?? 0 : 0;
            const brand = group.product_id ? brandByProduct[group.product_id] : undefined;
            return (
              <article key={group.key} className="overflow-hidden rounded-xl border border-border bg-background">
                <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium">{group.product_name}</span>
                    {brand && <Badge variant="outline" className="shrink-0">{brand}</Badge>}
                    <Badge variant="outline" className="shrink-0">{group.demands.length} pedidos</Badge>
                    {stock > 0 ? (
                      <Badge className="shrink-0 bg-emerald-600 hover:bg-emerald-600">{stock} disp.</Badge>
                    ) : (
                      <Badge variant="secondary" className="shrink-0">Sem estoque</Badge>
                    )}
                  </div>
                  {stock > 0 && group.product_id && (
                    <Button size="sm" variant="outline" onClick={() => setBulkProductId(group.product_id!)}>
                      <Send className="mr-1 h-4 w-4" /> Avisar todos
                    </Button>
                  )}
                </header>
                <ul className="divide-y divide-border">
                  {group.demands.map((d) => {
                    const phone = fmtPhone(d.requester_whatsapp);
                    const msg = `Olá${d.requester_name ? ` ${d.requester_name}` : ""}! Sobre o produto "${d.product_name}" que você pediu aviso...`;
                    const link = d.requester_whatsapp ? waLink(d.requester_whatsapp, msg) : null;
                    return (
                      <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{d.requester_name ?? "Sem nome"}</span>
                            <Badge variant="outline" className="gap-1 text-xs">
                              {d.source === "store" ? <Store className="h-3 w-3" /> : <Users className="h-3 w-3" />}
                              {d.source === "store" ? "Loja" : "CRM"}
                            </Badge>
                            <StatusBadge status={d.status} />
                          </div>
                          <div className="mt-0.5 text-xs text-muted-foreground">
                            {phone || d.requester_contact || "sem contato"} · {d.requested_qty} un. · {relativeDate(d.created_at)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          {link && (
                            <Button size="sm" asChild variant="outline">
                              <a href={link} target="_blank" rel="noreferrer">
                                <MessageCircle className="mr-1 h-4 w-4" /> WhatsApp
                              </a>
                            </Button>
                          )}
                          {d.status !== "done" && (
                            <Button size="sm" variant="ghost" onClick={() => setStatus(d.id, "done")} title="Marcar como notificada">
                              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                            </Button>
                          )}
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button size="sm" variant="ghost" title="Mais ações">
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {d.status !== "in_progress" && d.status !== "done" && (
                                <DropdownMenuItem onClick={() => setStatus(d.id, "in_progress")}>
                                  <MessageCircle className="mr-2 h-4 w-4" /> Em andamento
                                </DropdownMenuItem>
                              )}
                              {d.status !== "open" && (
                                <DropdownMenuItem onClick={() => setStatus(d.id, "open")}>
                                  <Clock className="mr-2 h-4 w-4" /> Reabrir
                                </DropdownMenuItem>
                              )}
                              {d.status !== "dismissed" && (
                                <DropdownMenuItem onClick={() => setStatus(d.id, "dismissed")}>
                                  <XCircle className="mr-2 h-4 w-4" /> Descartar
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </article>
            );
          })}
        </div>
      )}

      {/* Bulk dialog */}
      <Dialog open={!!bulkProductId} onOpenChange={(o) => !o && setBulkProductId(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Avisar em lote — {bulkGroup?.product_name}</DialogTitle>
            <DialogDescription>
              Abra cada WhatsApp pré-preenchido e, ao final, marque todos como notificados.
            </DialogDescription>
          </DialogHeader>
          {bulkGroup && (
            <div className="max-h-[50vh] space-y-2 overflow-y-auto">
              {bulkGroup.demands.map((d) => {
                const msg = `Olá${d.requester_name ? ` ${d.requester_name}` : ""}! O produto "${d.product_name}" que você pediu já está disponível. Posso reservar ${d.requested_qty} unidade(s) para você?`;
                const link = d.requester_whatsapp ? waLink(d.requester_whatsapp, msg) : null;
                return (
                  <div key={d.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{d.requester_name ?? "—"}</div>
                      <div className="text-xs text-muted-foreground">
                        {fmtPhone(d.requester_whatsapp) || d.requester_contact || "sem contato"} · {d.requested_qty} un.
                      </div>
                    </div>
                    {link ? (
                      <a
                        href={link}
                        target="_blank"
                        rel="noreferrer"
                        title="Abrir no WhatsApp"
                        aria-label="Abrir no WhatsApp"
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white transition hover:bg-emerald-700"
                      >
                        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
                          <path d="M19.11 4.91A10.05 10.05 0 0 0 12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.27-1.38a9.93 9.93 0 0 0 4.76 1.21h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.84-7.01zm-7.07 15.24h-.01a8.23 8.23 0 0 1-4.2-1.15l-.3-.18-3.13.82.84-3.05-.2-.31a8.21 8.21 0 0 1-1.26-4.37c0-4.54 3.7-8.24 8.25-8.24 2.2 0 4.27.86 5.83 2.42a8.19 8.19 0 0 1 2.41 5.83c0 4.54-3.7 8.23-8.23 8.23zm4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.12-.16.25-.64.81-.78.97-.14.16-.29.18-.54.06-.25-.12-1.05-.39-2-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.02-.38.11-.5.11-.11.25-.29.37-.43.12-.14.16-.25.25-.41.08-.16.04-.31-.02-.43-.06-.12-.56-1.34-.76-1.84-.2-.48-.4-.41-.56-.42l-.48-.01c-.16 0-.43.06-.66.31-.23.25-.86.84-.86 2.05 0 1.21.88 2.38 1 2.55.12.16 1.73 2.64 4.19 3.7.59.25 1.04.4 1.4.51.59.19 1.12.16 1.55.1.47-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.14-1.18-.06-.11-.22-.17-.47-.29z"/>
                        </svg>
                      </a>
                    ) : (
                      <Badge variant="outline">Sem contato</Badge>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              variant="outline"
              onClick={() => {
                if (!bulkGroup) return;
                const list = bulkGroup.demands
                  .map((d) => `${d.requester_name ?? ""} ${fmtPhone(d.requester_whatsapp) || d.requester_contact || ""}`.trim())
                  .filter(Boolean)
                  .join("\n");
                navigator.clipboard?.writeText(list);
                toast.success("Contatos copiados.");
              }}
            >
              <Copy className="mr-1 h-4 w-4" /> Copiar lista
            </Button>
            <Button onClick={markBulkNotified} className="bg-emerald-600 hover:bg-emerald-700">
              <CheckCircle2 className="mr-1 h-4 w-4" /> Marcar todos como notificados
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function KpiCard({
  icon,
  label,
  value,
  tone,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  tone: "default" | "success";
  active?: boolean;
  onClick?: () => void;
}) {
  const toneCls =
    tone === "success"
      ? "text-emerald-700 dark:text-emerald-400"
      : "text-foreground";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl border bg-background p-3 text-left transition hover:border-foreground/30 ${active ? "border-foreground/40 ring-1 ring-foreground/10" : "border-border"}`}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className={`grid h-7 w-7 place-items-center rounded-md bg-muted/60 ${toneCls}`}>{icon}</span>
      </div>
      <div className={`mt-1 text-2xl font-semibold ${toneCls}`}>{value}</div>
    </button>
  );
}

function EmptyCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-background p-12 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

function StatusBadge({ status }: { status: DemandStatus }) {
  const map: Record<DemandStatus, { label: string; cls: string }> = {
    open: { label: STATUS_LABEL.open, cls: "bg-amber-100 text-amber-900 dark:bg-amber-900/30 dark:text-amber-200" },
    in_progress: { label: STATUS_LABEL.in_progress, cls: "bg-blue-100 text-blue-900 dark:bg-blue-900/30 dark:text-blue-200" },
    done: { label: STATUS_LABEL.done, cls: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/30 dark:text-emerald-200" },
    dismissed: { label: STATUS_LABEL.dismissed, cls: "bg-muted text-muted-foreground" },
  };
  const s = map[status];
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${s.cls}`}>{s.label}</span>;
}
