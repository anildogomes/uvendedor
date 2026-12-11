import { createFileRoute } from "@tanstack/react-router";

import { MyOrdersView } from "@/components/portal/my-orders-view";
import { PortalPageHeader } from "@/components/portal/distributor-card";

/**
 * ETAPA 7 — MEUS PEDIDOS
 *
 * Histórico consolidado de compras do lojista, com a distribuidora
 * identificada em cada pedido. Reutiliza o MESMO componente da rota
 * legada `/meus-pedidos` (que redireciona para cá) — a página não é
 * duplicada.
 */

export const Route = createFileRoute("/portal/pedidos")({
  head: () => ({
    meta: [
      { title: "Meus Pedidos — Portal do Lojista" },
      {
        name: "description",
        content: "Histórico consolidado das suas compras, por distribuidora.",
      },
    ],
  }),
  component: MyOrdersPage,
});

function MyOrdersPage() {
  return (
    <div>
      <PortalPageHeader
        title="Meus Pedidos"
        description="Todo o seu histórico de compras, com a distribuidora de cada pedido identificada."
      />

      <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-5 sm:px-6 sm:py-8">
        <MyOrdersView />
      </div>
    </div>
  );
}
