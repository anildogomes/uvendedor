import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  PackageSearch,
  RotateCw,
  Search,
} from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import {
  b2bStatusClass,
  b2bStatusLabel,
  formatBRL,
  formatBRLNumber,
  formatDateTime,
  type B2bOrderDetail,
} from "@/lib/b2b-orders";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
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
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * ETAPA 7 — PORTAL DO LOJISTA ("Meus Pedidos")
 *
 * Histórico CONSOLIDADO de compras: todos os pedidos do lojista, de todas
 * as distribuidoras, com a distribuidora identificada em cada pedido.
 *
 * A leitura é feita por RPC do banco (`b2b_my_orders`, `b2b_my_distributors`,
 * `b2b_my_order_detail`), que filtra SEMPRE pelo perfil global do usuário
 * autenticado, com filtros e paginação aplicados no banco.
 *
 * Este é o MESMO componente usado pela rota `/meus-pedidos` (que redireciona
 * para o portal) e pela rota `/portal/pedidos` — a página não é duplicada.
 */

const PAGE_SIZE = 20;

interface OrderRow {
  id: string;
  number: number;
  company_id: string;
  distributor_name: string;
  distributor_slug: string;
  status: string;
  total: number;
  item_count: number;
  quantity_total: number;
  created_at: string;
  expected_delivery: string | null;
  installments: number;
  interval_days: number;
}

interface DistributorRow {
  company_id: string;
  name: string;
  slug: string;
  order_count: number;
}

const STATUS_OPTIONS = [
  { value: "ALL", label: "Todos os status" },
  { value: "SENT", label: "Enviado" },
  { value: "RECEIVED", label: "Recebido" },
  { value: "IN_ANALYSIS", label: "Em análise" },
  { value: "APPROVED", label: "Aprovado" },
  { value: "SEPARATION", label: "Separação" },
  { value: "INVOICED", label: "Faturado" },
  { value: "OUT_FOR_DELIVERY", label: "Enviado para entrega" },
  { value: "COMPLETED", label: "Concluído" },
  { value: "CANCELED", label: "Cancelado" },
];

export function MyOrdersView() {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [distributors, setDistributors] = useState<DistributorRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [distributor, setDistributor] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<B2bOrderDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadDistributors = useCallback(async () => {
    const { data, error: err } = await supabase.rpc("b2b_my_distributors");
    if (err) return;
    setDistributors((data ?? []) as unknown as DistributorRow[]);
  }, []);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);

    const { data, error: err } = await supabase.rpc("b2b_my_orders", {
      p_company_id: distributor === "ALL" ? null : distributor,
      p_status: status === "ALL" ? null : status,
      p_from: from ? from : null,
      p_to: to ? to : null,
      p_search: search.trim() ? search.trim() : null,
      p_limit: PAGE_SIZE,
      p_offset: page * PAGE_SIZE,
    });

    setLoading(false);

    if (err) {
      setError(err.message || "Não foi possível carregar seus pedidos.");
      setOrders([]);
      return;
    }

    setOrders((data ?? []) as unknown as OrderRow[]);
  }, [distributor, status, from, to, search, page]);

  useEffect(() => {
    void loadDistributors();
  }, [loadDistributors]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const openDetail = useCallback(async (id: string) => {
    setDetailId(id);
    setDetail(null);
    setDetailLoading(true);
    const { data, error: err } = await supabase.rpc("b2b_my_order_detail", { p_quote_id: id });
    setDetailLoading(false);
    if (err) {
      setError(err.message || "Não foi possível carregar o pedido.");
      setDetailId(null);
      return;
    }
    setDetail((data ?? null) as unknown as B2bOrderDetail | null);
  }, []);

  const hasFilters = useMemo(
    () => distributor !== "ALL" || status !== "ALL" || !!from || !!to || !!search.trim(),
    [distributor, status, from, to, search],
  );

  return (
    <div className="space-y-5">
      <section className="rounded-xl border bg-card p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="filtro-numero">
              Número do pedido
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="filtro-numero"
                value={search}
                inputMode="numeric"
                placeholder="Ex.: 123"
                className="pl-8"
                onChange={(e) => {
                  setSearch(e.target.value.replace(/[^\d]/g, ""));
                  setPage(0);
                }}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              className="text-xs font-medium text-muted-foreground"
              htmlFor="filtro-distribuidora"
            >
              Distribuidora
            </label>
            <Select
              value={distributor}
              onValueChange={(v) => {
                setDistributor(v);
                setPage(0);
              }}
            >
              <SelectTrigger id="filtro-distribuidora">
                <SelectValue placeholder="Todas as distribuidoras" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Todas as distribuidoras</SelectItem>
                {distributors.map((d) => (
                  <SelectItem key={d.company_id} value={d.company_id}>
                    {d.name} ({d.order_count})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="filtro-status">
              Status
            </label>
            <Select
              value={status}
              onValueChange={(v) => {
                setStatus(v);
                setPage(0);
              }}
            >
              <SelectTrigger id="filtro-status">
                <SelectValue placeholder="Todos os status" />
              </SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">Período</span>
            <div className="flex items-center gap-2">
              <Input
                type="date"
                aria-label="Data inicial"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setPage(0);
                }}
              />
              <Input
                type="date"
                aria-label="Data final"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setPage(0);
                }}
              />
            </div>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {loading ? "Consultando..." : `${orders.length} pedido(s) nesta página`}
          </p>
          <div className="flex gap-2">
            {hasFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setDistributor("ALL");
                  setStatus("ALL");
                  setFrom("");
                  setTo("");
                  setSearch("");
                  setPage(0);
                }}
              >
                Limpar filtros
              </Button>
            )}
            <Button variant="outline" size="sm" className="gap-2" onClick={() => void loadOrders()}>
              <RotateCw className="h-4 w-4" aria-hidden="true" />
              Atualizar
            </Button>
          </div>
        </div>
      </section>

      {error && (
        <div className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-medium">Não foi possível carregar seus pedidos.</p>
            <p className="mt-1 text-destructive/90">{error}</p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-16 text-center">
          <PackageSearch className="mb-3 h-10 w-10 text-muted-foreground" aria-hidden="true" />
          <p className="font-medium">Nenhum pedido encontrado</p>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            {hasFilters
              ? "Nenhum pedido corresponde aos filtros aplicados."
              : "Seus pedidos das distribuidoras aparecem aqui assim que a primeira compra for finalizada."}
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {orders.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                onClick={() => void openDetail(o.id)}
                className="w-full rounded-xl border bg-card p-4 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">Pedido #{o.number}</p>
                    <p className="truncate text-sm text-muted-foreground">{o.distributor_name}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatDateTime(o.created_at)}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <span className="text-base font-semibold">{formatBRL(o.total)}</span>
                    <Badge className={b2bStatusClass(o.status)} variant="outline">
                      {b2bStatusLabel(o.status)}
                    </Badge>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
                  <span>
                    {o.item_count} {o.item_count === 1 ? "item" : "itens"}
                  </span>
                  <span>{Number(o.quantity_total ?? 0)} unidade(s)</span>
                  {o.installments > 1 && (
                    <span>
                      {o.installments}x de {formatBRL(Number(o.total) / o.installments)}
                    </span>
                  )}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center justify-between gap-3">
        <Button
          variant="outline"
          size="sm"
          disabled={page === 0}
          onClick={() => setPage((p) => Math.max(0, p - 1))}
        >
          <ChevronLeft className="mr-1 h-4 w-4" aria-hidden="true" />
          Anterior
        </Button>
        <span className="text-sm text-muted-foreground">Página {page + 1}</span>
        <Button
          variant="outline"
          size="sm"
          disabled={orders.length < PAGE_SIZE}
          onClick={() => setPage((p) => p + 1)}
        >
          Próxima
          <ChevronRight className="ml-1 h-4 w-4" aria-hidden="true" />
        </Button>
      </div>

      <Dialog open={!!detailId} onOpenChange={(open) => !open && setDetailId(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{detail ? `Pedido #${detail.number}` : "Pedido"}</DialogTitle>
            <DialogDescription>
              {detail
                ? `${detail.distributor_name} — ${formatDateTime(detail.created_at)}`
                : "Carregando os detalhes do pedido..."}
            </DialogDescription>
          </DialogHeader>

          {detailLoading && <Skeleton className="h-40 w-full" />}

          {detail && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-3">
                <Badge className={b2bStatusClass(detail.status)} variant="outline">
                  {b2bStatusLabel(detail.status)}
                </Badge>
                <span className="text-lg font-semibold">{formatBRL(detail.total)}</span>
                {detail.installments > 1 && (
                  <span className="text-sm text-muted-foreground">
                    {detail.installments}x de{" "}
                    {formatBRL(Number(detail.total) / detail.installments)} (a cada{" "}
                    {detail.interval_days} dias)
                  </span>
                )}
              </div>

              <div>
                <h3 className="mb-2 text-sm font-semibold">Itens do pedido</h3>
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">Produto</th>
                        <th className="px-3 py-2 font-medium">SKU</th>
                        <th className="px-3 py-2 text-right font-medium">Qtd.</th>
                        <th className="px-3 py-2 text-right font-medium">Preço unit.</th>
                        <th className="px-3 py-2 text-right font-medium">Desconto</th>
                        <th className="px-3 py-2 text-right font-medium">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.items.map((item, idx) => (
                        <tr key={`${item.product_id ?? "sem-produto"}-${idx}`} className="border-t">
                          <td className="px-3 py-2">{item.name}</td>
                          <td className="px-3 py-2 text-muted-foreground">{item.sku || "—"}</td>
                          <td className="px-3 py-2 text-right">{Number(item.quantity)}</td>
                          <td className="px-3 py-2 text-right">{formatBRLNumber(item.price)}</td>
                          <td className="px-3 py-2 text-right">
                            {Number(item.discount ?? 0) > 0 ? formatBRLNumber(item.discount) : "—"}
                          </td>
                          <td className="px-3 py-2 text-right font-medium">
                            {formatBRL(
                              Number(item.subtotal ?? Number(item.price) * Number(item.quantity)),
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {detail.commercial_terms && (
                <div>
                  <h3 className="mb-2 text-sm font-semibold">Condições comerciais confirmadas</h3>
                  <dl className="grid gap-2 rounded-lg border p-3 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-xs text-muted-foreground">Lista de preços</dt>
                      <dd>{String(detail.commercial_terms.price_list_name ?? "—")}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Desconto total</dt>
                      <dd>{formatBRL(Number(detail.commercial_terms.discount_total ?? 0))}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Condição de pagamento</dt>
                      <dd>
                        {Number(detail.installments)}x de{" "}
                        {formatBRL(Number(detail.total) / (Number(detail.installments) || 1))}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Confirmado em</dt>
                      <dd>{formatDateTime(detail.confirmed_at)}</dd>
                    </div>
                  </dl>
                </div>
              )}

              <div>
                <h3 className="mb-2 text-sm font-semibold">Histórico do pedido</h3>
                {detail.history.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Sem movimentações registradas.</p>
                ) : (
                  <ol className="space-y-2">
                    {detail.history.map((h, idx) => (
                      <li key={`${h.at}-${idx}`} className="rounded-lg border p-3 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium">
                            {b2bStatusLabel(h.from) || "—"} → {b2bStatusLabel(h.to)}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {formatDateTime(h.at)}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Responsável: {h.by || "sistema"}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              <div className="flex justify-end">
                <Button variant="outline" asChild>
                  <Link to="/portal">Voltar ao início</Link>
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
