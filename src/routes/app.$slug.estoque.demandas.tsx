import { createFileRoute, Link, useParams } from "@tanstack/react-router";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  BellRing,
  ChevronRight,
  Loader2,
  CheckCircle2,
  XCircle,
  PackageCheck,
  Search,
  Send,
  Copy,
  Clock,
  Store,
  Users,
  Truck,
  Factory,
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

type View = "repor" | "avisar" | "historico";

function DemandsPage() {
  const { slug } = useParams({ from: "/app/$slug/estoque/demandas" });
  const { currentCompanyId } = useAuth();
  const [items, setItems] = useState<Demand[] | null>(null);
  const [stockByProduct, setStockByProduct] = useState<Record<string, number>>({});
  const [brandByProduct, setBrandByProduct] = useState<Record<string, string>>({});
  const [view, setView] = useState<View>("repor");
  const [brandFilter, setBrandFilter] = useState<string>("all");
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
    toast.success("Atualizado.");
    load();
  };

  // Active demands (open/in_progress) – the manager's working set
  const active = useMemo(
    () => (items ?? []).filter((d) => d.status === "open" || d.status === "in_progress"),
    [items],
  );

  // All brands present in active demands
  const brands = useMemo(() => {
    const set = new Set<string>();
    active.forEach((d) => {
      const b = d.product_id ? brandByProduct[d.product_id] : undefined;
      set.add(b || "Sem marca");
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [active, brandByProduct]);

  // Group active demands by product
  type ProductGroup = {
    product_id: string | null;
    product_name: string;
    brand: string;
    stock: number;
    demands: Demand[];
    totalQty: number;
  };
  const productGroups = useMemo<ProductGroup[]>(() => {
    const map = new Map<string, ProductGroup>();
    active.forEach((d) => {
      const key = d.product_id ?? `name:${d.product_name}`;
      const brand = (d.product_id ? brandByProduct[d.product_id] : undefined) || "Sem marca";
      const stock = d.product_id ? stockByProduct[d.product_id] ?? 0 : 0;
      const g =
        map.get(key) ??
        { product_id: d.product_id, product_name: d.product_name, brand, stock, demands: [], totalQty: 0 };
      g.demands.push(d);
      g.totalQty += d.requested_qty || 0;
      map.set(key, g);
    });
    return Array.from(map.values());
  }, [active, brandByProduct, stockByProduct]);

  const matchesSearch = (g: ProductGroup) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const hay = `${g.product_name} ${g.brand}`.toLowerCase();
    if (hay.includes(q)) return true;
    return g.demands.some((d) =>
      `${d.requester_name ?? ""} ${d.requester_whatsapp ?? ""} ${d.requester_contact ?? ""}`
        .toLowerCase()
        .includes(q),
    );
  };

  // VIEW: Para repor — sem estoque, agrupado por marca
  const reporByBrand = useMemo(() => {
    const filtered = productGroups.filter((g) => g.stock <= 0).filter(matchesSearch);
    const byBrand = new Map<string, ProductGroup[]>();
    filtered.forEach((g) => {
      if (brandFilter !== "all" && g.brand !== brandFilter) return;
      const arr = byBrand.get(g.brand) ?? [];
      arr.push(g);
      byBrand.set(g.brand, arr);
    });
    return Array.from(byBrand.entries())
      .map(([brand, groups]) => ({
        brand,
        groups: groups.sort((a, b) => b.demands.length - a.demands.length),
        totalProducts: groups.length,
        totalDemands: groups.reduce((s, g) => s + g.demands.length, 0),
      }))
      .sort((a, b) => a.brand.localeCompare(b.brand, "pt-BR"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productGroups, brandFilter, search]);

  // VIEW: Para avisar — com estoque
  const avisarGroups = useMemo(() => {
    return productGroups
      .filter((g) => g.stock > 0)
      .filter((g) => brandFilter === "all" || g.brand === brandFilter)
      .filter(matchesSearch)
      .sort((a, b) => a.product_name.localeCompare(b.product_name, "pt-BR"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productGroups, brandFilter, search]);

  // VIEW: Histórico — done/dismissed
  const history = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (items ?? [])
      .filter((d) => d.status === "done" || d.status === "dismissed")
      .filter((d) => {
        if (brandFilter !== "all") {
          const b = (d.product_id ? brandByProduct[d.product_id] : undefined) || "Sem marca";
          if (b !== brandFilter) return false;
        }
        if (!q) return true;
        return `${d.product_name} ${d.requester_name ?? ""} ${d.requester_whatsapp ?? ""}`
          .toLowerCase()
          .includes(q);
      });
  }, [items, brandFilter, search, brandByProduct]);

  const counts = {
    repor: productGroups.filter((g) => g.stock <= 0).length,
    avisar: avisarGroups.length,
    historico: (items ?? []).filter((d) => d.status === "done" || d.status === "dismissed").length,
  };

  const bulkGroup = bulkProductId ? avisarGroups.find((g) => g.product_id === bulkProductId) ?? null : null;

  const markBulkNotified = async () => {
    if (!bulkGroup) return;
    const ids = bulkGroup.demands.map((d) => d.id);
    const { error } = await supabase
      .from("product_demands")
      .update({ status: "done", restock_pending: false, restock_notified_at: new Date().toISOString() })
      .in("id", ids);
    if (error) return toast.error(error.message);
    toast.success(`${ids.length} cliente(s) marcados como notificados.`);
    setBulkProductId(null);
    load();
  };

  const copyOrderList = (groups: ProductGroup[], brand: string) => {
    const lines = [`Pedido — ${brand}`, ...groups.map((g) => `• ${g.product_name} — ${g.totalQty} un. (${g.demands.length} cliente${g.demands.length > 1 ? "s" : ""})`)];
    navigator.clipboard?.writeText(lines.join("\n"));
    toast.success("Lista copiada para o pedido.");
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-3 py-4 sm:px-6 sm:py-8">
      {/* Breadcrumb */}
      <nav aria-label="breadcrumb" className="mb-3 flex items-center gap-1 text-xs text-muted-foreground">
        <Link to="/app/$slug/estoque" params={{ slug }} className="hover:text-foreground">Estoque</Link>
        <ChevronRight className="h-3 w-3" />
        <span className="text-foreground">Demandas</span>
      </nav>

      {/* Header */}
      <header className="mb-5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <BellRing className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">Demandas</h1>
            <p className="hidden text-sm text-muted-foreground sm:block">
              Reponha junto ao fornecedor e avise os clientes quando o produto chegar.
            </p>
          </div>
        </div>
      </header>

      {/* Primary view tabs */}
      <Tabs value={view} onValueChange={(v) => setView(v as View)} className="mb-4">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="repor" className="flex items-center gap-2">
            <Factory className="h-4 w-4" />
            <span className="hidden sm:inline">Para repor</span>
            <span className="sm:hidden">Repor</span>
            <Badge variant="secondary" className="ml-1">{counts.repor}</Badge>
          </TabsTrigger>
          <TabsTrigger value="avisar" className="flex items-center gap-2">
            <PackageCheck className="h-4 w-4" />
            <span className="hidden sm:inline">Avisar clientes</span>
            <span className="sm:hidden">Avisar</span>
            <Badge variant="secondary" className="ml-1">{counts.avisar}</Badge>
          </TabsTrigger>
          <TabsTrigger value="historico" className="flex items-center gap-2">
            <Clock className="h-4 w-4" />
            <span>Histórico</span>
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {/* Toolbar: search + brand filter */}
      <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_220px]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar produto, marca ou cliente"
            className="pl-8"
          />
        </div>
        <Select value={brandFilter} onValueChange={setBrandFilter}>
          <SelectTrigger><SelectValue placeholder="Marca" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas as marcas</SelectItem>
            {brands.map((b) => (
              <SelectItem key={b} value={b}>{b}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {items === null ? (
        <EmptyCard><Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" /> Carregando...</EmptyCard>
      ) : view === "repor" ? (
        <ReporView reporByBrand={reporByBrand} onCopy={copyOrderList} />
      ) : view === "avisar" ? (
        <AvisarView groups={avisarGroups} onBulk={setBulkProductId} stockByProduct={stockByProduct} />
      ) : (
        <HistoryView items={history} onReopen={(id) => setStatus(id, "open")} />
      )}

      {/* Bulk notify dialog */}
      <Dialog open={!!bulkProductId} onOpenChange={(o) => !o && setBulkProductId(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="truncate">Avisar — {bulkGroup?.product_name}</DialogTitle>
            <DialogDescription>
              Clique no ícone do WhatsApp de cada cliente. Ao final, marque todos como notificados.
            </DialogDescription>
          </DialogHeader>
          {bulkGroup && (
            <div className="max-h-[55vh] space-y-2 overflow-y-auto">
              {bulkGroup.demands.map((d) => {
                const msg = `Olá${d.requester_name ? ` ${d.requester_name}` : ""}! O produto "${d.product_name}" que você pediu já está disponível. Posso reservar ${d.requested_qty} unidade(s) para você?`;
                const link = d.requester_whatsapp ? waLink(d.requester_whatsapp, msg) : null;
                return (
                  <div key={d.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{d.requester_name ?? "—"}</div>
                      <div className="truncate text-xs text-muted-foreground">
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
          <DialogFooter className="flex-col gap-2 sm:flex-row">
            <Button
              variant="outline"
              className="w-full sm:w-auto"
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
              <Copy className="mr-1 h-4 w-4" /> Copiar contatos
            </Button>
            <Button onClick={markBulkNotified} className="w-full bg-emerald-600 hover:bg-emerald-700 sm:w-auto">
              <CheckCircle2 className="mr-1 h-4 w-4" /> Marcar todos como notificados
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ---------- Views ---------- */

function ReporView({
  reporByBrand,
  onCopy,
}: {
  reporByBrand: { brand: string; groups: { product_id: string | null; product_name: string; brand: string; stock: number; demands: Demand[]; totalQty: number }[]; totalProducts: number; totalDemands: number }[];
  onCopy: (groups: { product_id: string | null; product_name: string; brand: string; stock: number; demands: Demand[]; totalQty: number }[], brand: string) => void;
}) {
  if (reporByBrand.length === 0) {
    return (
      <EmptyCard>
        <Factory className="mx-auto mb-2 h-6 w-6 text-muted-foreground/60" />
        Nenhum produto precisa de reposição agora.
      </EmptyCard>
    );
  }
  return (
    <div className="space-y-4">
      {reporByBrand.map(({ brand, groups, totalProducts, totalDemands }) => (
        <section key={brand} className="overflow-hidden rounded-xl border border-border bg-background">
          <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-border bg-muted/40 px-3 py-2.5 sm:px-4">
            <div className="flex min-w-0 items-center gap-2">
              <Truck className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="truncate font-semibold">{brand}</span>
              <Badge variant="secondary" className="shrink-0">{totalProducts} item(s)</Badge>
              <Badge variant="outline" className="hidden shrink-0 sm:inline-flex">{totalDemands} pedidos</Badge>
            </div>
            <Button size="sm" variant="outline" onClick={() => onCopy(groups, brand)}>
              <Copy className="mr-1 h-4 w-4" />
              <span className="hidden sm:inline">Copiar pedido</span>
              <span className="sm:hidden">Copiar</span>
            </Button>
          </header>
          <ul className="divide-y divide-border">
            {groups.map((g) => (
              <li key={g.product_id ?? g.product_name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-3 sm:px-4">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{g.product_name}</div>
                  <div className="mt-0.5 truncate text-xs text-muted-foreground">
                    {g.demands.length} cliente{g.demands.length > 1 ? "s" : ""} aguardando · {g.totalQty} un. solicitadas
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-muted-foreground">Sugestão</div>
                  <div className="text-base font-semibold tabular-nums">{g.totalQty} un.</div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function AvisarView({
  groups,
  onBulk,
  stockByProduct,
}: {
  groups: { product_id: string | null; product_name: string; brand: string; stock: number; demands: Demand[]; totalQty: number }[];
  onBulk: (id: string) => void;
  stockByProduct: Record<string, number>;
}) {
  if (groups.length === 0) {
    return (
      <EmptyCard>
        <PackageCheck className="mx-auto mb-2 h-6 w-6 text-muted-foreground/60" />
        Nenhum produto com estoque para avisar agora.
      </EmptyCard>
    );
  }
  return (
    <div className="space-y-3">
      {groups.map((g) => {
        const stock = g.product_id ? stockByProduct[g.product_id] ?? g.stock : g.stock;
        return (
          <article key={g.product_id ?? g.product_name} className="overflow-hidden rounded-xl border border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/40 dark:bg-emerald-950/20">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-3 sm:px-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate font-semibold">{g.product_name}</span>
                  <Badge variant="outline" className="shrink-0">{g.brand}</Badge>
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">{stock} em estoque</span>
                  {" · "}
                  {g.demands.length} cliente{g.demands.length > 1 ? "s" : ""} aguardando
                </div>
              </div>
              {g.product_id && (
                <Button
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700"
                  onClick={() => onBulk(g.product_id!)}
                >
                  <Send className="mr-1 h-4 w-4" />
                  <span className="hidden sm:inline">Avisar todos</span>
                  <span className="sm:hidden">Avisar</span>
                </Button>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}

function HistoryView({ items, onReopen }: { items: Demand[]; onReopen: (id: string) => void }) {
  if (items.length === 0) {
    return (
      <EmptyCard>
        <Clock className="mx-auto mb-2 h-6 w-6 text-muted-foreground/60" />
        Sem histórico ainda.
      </EmptyCard>
    );
  }
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-background">
      {items.map((d) => (
        <li key={d.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-3 sm:px-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-sm font-medium">{d.product_name}</span>
              <Badge variant="outline" className="shrink-0 gap-1 text-xs">
                {d.source === "store" ? <Store className="h-3 w-3" /> : <Users className="h-3 w-3" />}
                {d.source === "store" ? "Loja" : "CRM"}
              </Badge>
              {d.status === "done" ? (
                <Badge className="shrink-0 bg-emerald-600 hover:bg-emerald-600">Notificado</Badge>
              ) : (
                <Badge variant="secondary" className="shrink-0">Descartada</Badge>
              )}
            </div>
            <div className="mt-0.5 truncate text-xs text-muted-foreground">
              {d.requester_name ?? "Sem nome"} · {fmtPhone(d.requester_whatsapp) || d.requester_contact || "sem contato"} · {relativeDate(d.created_at)}
            </div>
          </div>
          <Button size="sm" variant="ghost" onClick={() => onReopen(d.id)} title="Reabrir">
            <XCircle className="mr-1 h-4 w-4" /> Reabrir
          </Button>
        </li>
      ))}
    </ul>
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
