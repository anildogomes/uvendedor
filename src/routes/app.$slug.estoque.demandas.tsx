import { createFileRoute, Link, useParams } from "@tanstack/react-router";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { BellRing, ChevronRight, Loader2, CheckCircle2, XCircle, MessageCircle, PackageCheck, Search, Send, Copy } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";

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
  const [statusFilter, setStatusFilter] = useState<"all" | DemandStatus>("open");
  const [sourceFilter, setSourceFilter] = useState<"all" | "store" | "crm">("all");
  const [restockOnly, setRestockOnly] = useState(false);
  const [sortBy, setSortBy] = useState<"date" | "product">("date");
  const [search, setSearch] = useState("");
  const [bulkProductId, setBulkProductId] = useState<string | null>(null);

  const load = async () => {
    if (!currentCompanyId) return;
    const { data, error } = await supabase
      .from("product_demands")
      .select("id, product_id, product_name, requested_qty, source, requester_name, requester_whatsapp, requester_contact, status, restock_pending, created_at")
      .eq("company_id", currentCompanyId)
      .order("created_at", { ascending: false });
    if (error) toast.error(error.message);
    const list = (data as Demand[]) ?? [];
    setItems(list);

    const productIds = Array.from(new Set(list.map((d) => d.product_id).filter(Boolean) as string[]));
    if (productIds.length) {
      const { data: prods } = await supabase
        .from("products")
        .select("id, stock")
        .in("id", productIds);
      const map: Record<string, number> = {};
      (prods ?? []).forEach((p: { id: string; stock: number | null }) => {
        map[p.id] = Number(p.stock ?? 0);
      });
      setStockByProduct(map);
    } else {
      setStockByProduct({});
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

  const filtered = useMemo(() => {
    if (!items) return [];
    const q = search.trim().toLowerCase();
    const out = items.filter((d) => {
      if (statusFilter !== "all" && d.status !== statusFilter) return false;
      if (sourceFilter !== "all" && d.source !== sourceFilter) return false;
      if (restockOnly) {
        if (!d.restock_pending) return false;
        if (!d.product_id || (stockByProduct[d.product_id] ?? 0) <= 0) return false;
      }
      if (q) {
        const hay = `${d.product_name} ${d.requester_name ?? ""} ${d.requester_whatsapp ?? ""} ${d.requester_contact ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (sortBy === "product") {
      out.sort((a, b) => a.product_name.localeCompare(b.product_name, "pt-BR") || b.created_at.localeCompare(a.created_at));
    }
    return out;
  }, [items, statusFilter, sourceFilter, restockOnly, sortBy, search, stockByProduct]);

  const available = useMemo(() => {
    if (!items) return [];
    return items.filter(
      (d) =>
        (d.status === "open" || d.status === "in_progress") &&
        d.product_id &&
        (stockByProduct[d.product_id] ?? 0) > 0,
    );
  }, [items, stockByProduct]);

  // Agrupa disponíveis por produto para envio em lote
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

  const counts = useMemo(() => {
    const c = { open: 0, in_progress: 0, done: 0, dismissed: 0 };
    (items ?? []).forEach((d) => { c[d.status]++; });
    return c;
  }, [items]);

  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-8">
      <nav aria-label="breadcrumb" className="mb-3 flex items-center gap-1 text-xs text-muted-foreground">
        <Link to="/app/$slug/estoque" params={{ slug }} className="hover:text-foreground">Estoque</Link>
        <ChevronRight className="h-3 w-3" />
        <span className="text-foreground">Demandas</span>
      </nav>
      <div className="mb-6 flex items-center gap-3">
        <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <BellRing className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold">Demandas de produtos</h1>
          <p className="text-sm text-muted-foreground">Pedidos "Avise-me" da loja virtual e do CRM. Notifique o cliente quando o estoque voltar.</p>
        </div>
      </div>

      {availableByProduct.length > 0 && (
        <section className="mb-8 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5">
          <div className="mb-3 flex items-center gap-2">
            <PackageCheck className="h-5 w-5 text-emerald-700" />
            <h2 className="text-base font-semibold text-emerald-900">Reposição — disponíveis para avisar</h2>
            <Badge variant="secondary" className="ml-1">{available.length}</Badge>
          </div>
          <p className="mb-4 text-sm text-emerald-900/80">
            Estoque foi reposto. Use o envio em lote por produto para falar com todos os interessados.
          </p>
          <div className="grid gap-2">
            {availableByProduct.map((g) => (
              <div key={g.product_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-background px-3 py-2 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-medium">{g.product_name}</div>
                  <div className="text-xs text-muted-foreground">
                    {g.demands.length} interessado(s) · estoque {stockByProduct[g.product_id] ?? 0} un.
                  </div>
                </div>
                <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700" onClick={() => setBulkProductId(g.product_id)}>
                  <Send className="mr-1 h-4 w-4" /> Avisar todos ({g.demands.length})
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar produto, nome ou WhatsApp" className="pl-8" />
        </div>
        <Button
          size="sm"
          variant={restockOnly ? "default" : "outline"}
          onClick={() => setRestockOnly((v) => !v)}
          className={restockOnly ? "bg-emerald-600 hover:bg-emerald-700" : ""}
        >
          <PackageCheck className="mr-1 h-4 w-4" /> Apenas reposição
        </Button>
        <Select value={sortBy} onValueChange={(v) => setSortBy(v as typeof sortBy)}>
          <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="date">Mais recentes</SelectItem>
            <SelectItem value="product">Por produto</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as typeof statusFilter)}>
          <SelectTrigger className="w-[180px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos status</SelectItem>
            <SelectItem value="open">Pendentes ({counts.open})</SelectItem>
            <SelectItem value="in_progress">Em andamento ({counts.in_progress})</SelectItem>
            <SelectItem value="done">Notificados ({counts.done})</SelectItem>
            <SelectItem value="dismissed">Descartadas ({counts.dismissed})</SelectItem>
          </SelectContent>
        </Select>
        <Select value={sourceFilter} onValueChange={(v) => setSourceFilter(v as typeof sourceFilter)}>
          <SelectTrigger className="w-[150px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas origens</SelectItem>
            <SelectItem value="store">Loja virtual</SelectItem>
            <SelectItem value="crm">CRM</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {items === null ? (
        <div className="rounded-2xl border border-border bg-background p-12 text-center text-sm text-muted-foreground">
          <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" /> Carregando...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-background p-12 text-center text-sm text-muted-foreground">
          Nenhuma demanda encontrada com esses filtros.
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-background">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Produto</th>
                <th className="px-4 py-3">Qtd.</th>
                <th className="px-4 py-3">Cliente</th>
                <th className="px-4 py-3">WhatsApp</th>
                <th className="px-4 py-3">Origem</th>
                <th className="px-4 py-3">Data</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Estoque</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((d) => {
                const stock = d.product_id ? stockByProduct[d.product_id] ?? 0 : 0;
                const phone = fmtPhone(d.requester_whatsapp);
                const msg = `Olá${d.requester_name ? ` ${d.requester_name}` : ""}! Sobre o produto "${d.product_name}" que você pediu aviso...`;
                const link = d.requester_whatsapp ? waLink(d.requester_whatsapp, msg) : null;
                return (
                  <tr key={d.id} className="border-t border-border">
                    <td className="px-4 py-3 font-medium">
                      {d.product_name}
                      {d.restock_pending && stock > 0 && (
                        <Badge className="ml-2 bg-emerald-600 hover:bg-emerald-600">Reposição</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3">{d.requested_qty}</td>
                    <td className="px-4 py-3">{d.requester_name ?? "—"}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {link ? (
                        <a href={link} target="_blank" rel="noreferrer" className="text-primary hover:underline">{phone}</a>
                      ) : (
                        phone || d.requester_contact || "—"
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={d.source === "store" ? "secondary" : "outline"}>
                        {d.source === "store" ? "Loja virtual" : "CRM"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{new Date(d.created_at).toLocaleDateString("pt-BR")}</td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={d.status === "done" ? "default" : d.status === "dismissed" ? "outline" : "secondary"}
                      >
                        {STATUS_LABEL[d.status]}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      {stock > 0 ? (
                        <Badge className="bg-emerald-600 hover:bg-emerald-600">{stock} disp.</Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">Sem estoque</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        {d.status === "open" && (
                          <Button size="sm" variant="ghost" onClick={() => setStatus(d.id, "in_progress")} title="Em andamento">
                            <MessageCircle className="h-4 w-4" />
                          </Button>
                        )}
                        {d.status !== "done" && (
                          <Button size="sm" variant="ghost" onClick={() => setStatus(d.id, "done")} title="Marcar como notificado">
                            <CheckCircle2 className="h-4 w-4" />
                          </Button>
                        )}
                        {d.status !== "dismissed" && (
                          <Button size="sm" variant="ghost" onClick={() => setStatus(d.id, "dismissed")} title="Descartar">
                            <XCircle className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={!!bulkProductId} onOpenChange={(o) => !o && setBulkProductId(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Avisar em lote — {bulkGroup?.product_name}</DialogTitle>
            <DialogDescription>
              Clique em cada WhatsApp para abrir a conversa pré-preenchida. Os navegadores bloqueiam abrir todas de uma vez, então abra uma por uma e depois marque todas como notificadas.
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
                      <Button size="sm" asChild className="bg-emerald-600 hover:bg-emerald-700">
                        <a href={link} target="_blank" rel="noreferrer">
                          <MessageCircle className="mr-1 h-4 w-4" /> WhatsApp
                        </a>
                      </Button>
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
