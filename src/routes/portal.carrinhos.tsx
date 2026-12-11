import { useCallback, useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowRight, ShoppingCart } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PortalPageHeader, PortalRefreshButton } from "@/components/portal/distributor-card";
import { formatBRL, type B2bCartSummary } from "@/lib/b2b-portal";
import { formatDateTime } from "@/lib/b2b-orders";

/**
 * ETAPA 7 — MEUS CARRINHOS
 *
 * Um carrinho por distribuidora (nada é misturado). Cada cartão abre a
 * loja correspondente para CONTINUAR A COMPRA — a finalização continua
 * sendo feita na loja virtual existente.
 *
 * Os totais são calculados no servidor (`b2b_my_carts`), com o preço
 * protegido resolvido no banco.
 */

export const Route = createFileRoute("/portal/carrinhos")({
  head: () => ({
    meta: [
      { title: "Meus Carrinhos — Portal do Lojista" },
      {
        name: "description",
        content: "Seus carrinhos de compra, separados por distribuidora.",
      },
    ],
  }),
  component: MyCartsPage,
});

function initialsOf(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function MyCartsPage() {
  const [carts, setCarts] = useState<B2bCartSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase.rpc("b2b_my_carts");
    setLoading(false);
    if (err) {
      setError(err.message || "Não foi possível carregar seus carrinhos.");
      setCarts([]);
      return;
    }
    setCarts((data ?? []) as unknown as B2bCartSummary[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const totalItems = carts.reduce((sum, cart) => sum + Number(cart.quantity_total ?? 0), 0);
  const totalValue = carts.reduce((sum, cart) => sum + Number(cart.total ?? 0), 0);

  return (
    <div>
      <PortalPageHeader
        title="Meus Carrinhos"
        description="Cada distribuidora tem o seu próprio carrinho. Abra o carrinho para continuar a compra na loja."
        action={<PortalRefreshButton onClick={() => void load()} busy={loading} />}
      />

      <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-5 sm:px-6 sm:py-8">
        {error && (
          <div className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="flex-1">
              <p className="font-medium">Não foi possível carregar seus carrinhos.</p>
              <p className="mt-1 text-destructive/90">{error}</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => void load()}>
              Tentar novamente
            </Button>
          </div>
        )}

        {!loading && !error && carts.length > 0 ? (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-xl border bg-card px-4 py-3 text-sm">
            <span className="text-muted-foreground">
              {carts.length} {carts.length === 1 ? "carrinho" : "carrinhos"}
            </span>
            <span className="text-muted-foreground">
              {totalItems} {totalItems === 1 ? "item" : "itens"}
            </span>
            <span className="font-semibold">{formatBRL(totalValue)}</span>
          </div>
        ) : null}

        {loading ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-40 w-full" />
            ))}
          </div>
        ) : carts.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-16 text-center">
            <ShoppingCart className="mb-3 h-10 w-10 text-muted-foreground" aria-hidden="true" />
            <p className="font-medium">Nenhum carrinho em aberto</p>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              Ao adicionar itens em uma loja virtual aprovada, o carrinho aparece aqui para você
              continuar a compra quando quiser.
            </p>
            <Button asChild size="sm" className="mt-4">
              <Link to="/portal/distribuidoras">Ver minhas distribuidoras</Link>
            </Button>
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {carts.map((cart) => (
              <li
                key={cart.cart_id}
                className="flex flex-col gap-4 rounded-xl border bg-card p-4 shadow-sm sm:p-5"
              >
                <div className="flex items-start gap-3">
                  {cart.logo_url ? (
                    <img
                      src={cart.logo_url}
                      alt=""
                      className="h-12 w-12 shrink-0 rounded-lg border bg-white object-contain p-1"
                    />
                  ) : (
                    <span
                      className="grid h-12 w-12 shrink-0 place-items-center rounded-lg border bg-muted text-sm font-semibold text-muted-foreground"
                      aria-hidden="true"
                    >
                      {initialsOf(cart.name)}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold leading-tight">{cart.name}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {cart.item_count} {cart.item_count === 1 ? "item" : "itens"} —{" "}
                      {cart.quantity_total} unidade(s)
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Atualizado em {formatDateTime(cart.updated_at)}
                    </p>
                  </div>
                  <span className="shrink-0 text-base font-semibold">{formatBRL(cart.total)}</span>
                </div>

                <div className="mt-auto flex flex-wrap gap-2">
                  <Button asChild size="sm">
                    <Link
                      to="/store/$slug/carrinho"
                      params={{ slug: cart.slug }}
                      search={{ q: "", brand: "__all", stock: "all" }}
                    >
                      Continuar compra
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </Button>
                  <Button asChild size="sm" variant="outline">
                    <Link
                      to="/store/$slug"
                      params={{ slug: cart.slug }}
                      search={{ q: "", brand: "__all", stock: "all" }}
                    >
                      Abrir loja
                    </Link>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
