import { useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowRight,
  Clock3,
  PackageCheck,
  ShoppingCart,
  Store,
  Wallet,
} from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { DistributorCard } from "@/components/portal/distributor-card";
import { SummaryCard } from "@/components/portal/summary-card";
import {
  formatBRL,
  greetingForHour,
  type B2bCartSummary,
  type B2bPortalSummary,
  type B2bRelationship,
} from "@/lib/b2b-portal";
import { b2bStatusClass, b2bStatusLabel, formatDateTime } from "@/lib/b2b-orders";

/**
 * ETAPA 7 — HOME DO LOJISTA
 *
 * Saudação, distribuidoras autorizadas, solicitações pendentes, carrinhos
 * em aberto, pedidos recentes e resumo das compras.
 *
 * Todos os números vêm do banco (`b2b_my_summary`, `b2b_my_relationships`,
 * `b2b_my_carts`, `b2b_my_orders`), filtrados pelo perfil global do
 * lojista autenticado.
 */

export const Route = createFileRoute("/portal/")({
  head: () => ({
    meta: [
      { title: "Início — Portal do Lojista — Uvendedor" },
      {
        name: "description",
        content: "Resumo das suas distribuidoras, carrinhos, pedidos e compras.",
      },
    ],
  }),
  component: PortalHome,
});

interface RecentOrder {
  id: string;
  number: number;
  distributor_name: string;
  status: string;
  total: number;
  created_at: string;
}

function PortalHome() {
  const { profile } = useAuth();
  const [summary, setSummary] = useState<B2bPortalSummary | null>(null);
  const [relationships, setRelationships] = useState<B2bRelationship[]>([]);
  const [carts, setCarts] = useState<B2bCartSummary[]>([]);
  const [recentOrders, setRecentOrders] = useState<RecentOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);

    const [summaryRes, relationshipsRes, cartsRes, ordersRes] = await Promise.all([
      supabase.rpc("b2b_my_summary"),
      supabase.rpc("b2b_my_relationships"),
      supabase.rpc("b2b_my_carts"),
      supabase.rpc("b2b_my_orders", {
        p_company_id: null,
        p_status: null,
        p_from: null,
        p_to: null,
        p_search: null,
        p_limit: 5,
        p_offset: 0,
      }),
    ]);

    setLoading(false);

    const failure = summaryRes.error ?? relationshipsRes.error ?? cartsRes.error ?? ordersRes.error;
    if (failure) {
      setError(failure.message || "Não foi possível carregar o resumo do portal.");
      return;
    }

    setSummary((summaryRes.data ?? null) as B2bPortalSummary | null);
    setRelationships((relationshipsRes.data ?? []) as unknown as B2bRelationship[]);
    setCarts((cartsRes.data ?? []) as unknown as B2bCartSummary[]);
    setRecentOrders((ordersRes.data ?? []) as unknown as RecentOrder[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const approved = useMemo(
    () => relationships.filter((item) => item.status === "approved"),
    [relationships],
  );
  const pending = useMemo(
    () => relationships.filter((item) => item.status === "pending"),
    [relationships],
  );

  const firstName = profile?.name?.split(" ")[0] ?? "";
  const greeting = greetingForHour(new Date().getHours());

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-8">
      <header className="mb-5">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
          {greeting}
          {firstName ? `, ${firstName}` : ""}!
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Acompanhe suas distribuidoras, carrinhos e pedidos em um só lugar.
        </p>
      </header>

      {error && (
        <div className="mb-5 flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="flex-1">
            <p className="font-medium">Não foi possível carregar o portal.</p>
            <p className="mt-1 text-destructive/90">{error}</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            Tentar novamente
          </Button>
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-24 w-full" />
            ))}
          </div>
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <div className="space-y-8">
          {/* Resumo das compras */}
          <section aria-label="Resumo das compras" className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Resumo das compras
              </h2>
              <Button variant="ghost" size="sm" className="gap-1" asChild>
                <Link to="/portal/pedidos">
                  Ver pedidos
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <SummaryCard
                label="Distribuidoras aprovadas"
                value={String(summary?.distributors.approved ?? 0)}
                hint={`${summary?.distributors.total ?? 0} vínculo(s) no total`}
                icon={Store}
              />
              <SummaryCard
                label="Solicitações pendentes"
                value={String(summary?.distributors.pending ?? 0)}
                hint="Aguardando decisão da distribuidora"
                icon={Clock3}
              />
              <SummaryCard
                label="Carrinhos em aberto"
                value={String(summary?.carts.count ?? 0)}
                hint={`${summary?.carts.items ?? 0} item(ns) reservado(s)`}
                icon={ShoppingCart}
              />
              <SummaryCard
                label="Pedidos em andamento"
                value={String(summary?.orders.in_progress ?? 0)}
                hint={`${summary?.orders.total ?? 0} pedido(s) no total`}
                icon={PackageCheck}
              />
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <SummaryCard
                label="Valor em compras"
                value={formatBRL(summary?.orders.total_value ?? 0)}
                hint="Soma dos pedidos não cancelados"
                icon={Wallet}
              />
              <SummaryCard
                label="Valor concluído"
                value={formatBRL(summary?.orders.completed_value ?? 0)}
                hint={`${summary?.orders.completed ?? 0} pedido(s) concluído(s)`}
              />
              <SummaryCard
                label="Em carrinhos"
                value={formatBRL(summary?.carts.total ?? 0)}
                hint="Total dos itens nos seus carrinhos"
              />
              <SummaryCard
                label="Última compra"
                value={
                  summary?.orders.last_order_at ? formatDateTime(summary.orders.last_order_at) : "—"
                }
                hint="Data do pedido mais recente"
              />
            </div>
          </section>

          {/* Distribuidoras autorizadas */}
          <section aria-label="Distribuidoras autorizadas" className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Distribuidoras autorizadas
              </h2>
              <Button variant="ghost" size="sm" className="gap-1" asChild>
                <Link to="/portal/distribuidoras">
                  Ver todas
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>

            {approved.length === 0 ? (
              <div className="rounded-xl border border-dashed px-6 py-10 text-center">
                <Store className="mx-auto mb-2 h-8 w-8 text-muted-foreground" aria-hidden="true" />
                <p className="font-medium">Nenhuma distribuidora aprovada ainda</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Solicite acesso às distribuidoras para ver preços e comprar.
                </p>
                <Button asChild size="sm" className="mt-4">
                  <Link to="/portal/distribuidoras">Minhas distribuidoras</Link>
                </Button>
              </div>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {approved.slice(0, 4).map((relationship) => (
                  <DistributorCard
                    key={relationship.company_id}
                    relationship={relationship}
                    onChanged={() => void load()}
                  />
                ))}
              </ul>
            )}
          </section>

          {/* Solicitações pendentes */}
          <section aria-label="Solicitações pendentes" className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Solicitações pendentes
              </h2>
              <Button variant="ghost" size="sm" className="gap-1" asChild>
                <Link to="/portal/distribuidoras">
                  Ver todas
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>

            {pending.length === 0 ? (
              <p className="rounded-xl border border-dashed px-6 py-8 text-center text-sm text-muted-foreground">
                Nenhuma solicitação aguardando resposta.
              </p>
            ) : (
              <ul className="space-y-2">
                {pending.map((item) => (
                  <li
                    key={item.company_id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{item.name}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Solicitada em {formatDateTime(item.requested_at)}
                      </p>
                    </div>
                    <Badge
                      variant="outline"
                      className="bg-amber-500/10 text-amber-700 border-amber-500/25"
                    >
                      Aguardando aprovação
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Carrinhos em aberto */}
          <section aria-label="Carrinhos em aberto" className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Carrinhos em aberto
              </h2>
              <Button variant="ghost" size="sm" className="gap-1" asChild>
                <Link to="/portal/carrinhos">
                  Ver todos
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>

            {carts.length === 0 ? (
              <p className="rounded-xl border border-dashed px-6 py-8 text-center text-sm text-muted-foreground">
                Você não tem carrinhos em aberto no momento.
              </p>
            ) : (
              <ul className="space-y-2">
                {carts.map((cart) => (
                  <li
                    key={cart.cart_id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{cart.name}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {cart.item_count} {cart.item_count === 1 ? "item" : "itens"} —{" "}
                        {formatBRL(cart.total)}
                      </p>
                    </div>
                    <Button asChild size="sm" variant="outline">
                      <Link
                        to="/store/$slug/carrinho"
                        params={{ slug: cart.slug }}
                        search={{ q: "", brand: "__all", stock: "all" }}
                      >
                        Continuar compra
                      </Link>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Pedidos recentes */}
          <section aria-label="Pedidos recentes" className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Pedidos recentes
              </h2>
              <Button variant="ghost" size="sm" className="gap-1" asChild>
                <Link to="/portal/pedidos">
                  Ver todos
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>

            {recentOrders.length === 0 ? (
              <p className="rounded-xl border border-dashed px-6 py-8 text-center text-sm text-muted-foreground">
                Nenhum pedido por aqui ainda.
              </p>
            ) : (
              <ul className="space-y-2">
                {recentOrders.map((order) => (
                  <li
                    key={order.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">Pedido #{order.number}</p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {order.distributor_name} — {formatDateTime(order.created_at)}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-semibold">{formatBRL(order.total)}</span>
                      <Badge variant="outline" className={b2bStatusClass(order.status)}>
                        {b2bStatusLabel(order.status)}
                      </Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
