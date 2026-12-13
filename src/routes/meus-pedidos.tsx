import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useAuth } from "@/hooks/use-auth";

/**
 * ETAPA 7 — compatibilidade.
 *
 * A página de pedidos migrou para o PORTAL do lojista (`/portal/pedidos`),
 * que é o mesmo componente (`MyOrdersView`). Esta rota legada continua
 * existindo para não quebrar links/bookmarks antigos e redireciona para
 * o portal — a página NÃO é duplicada.
 */
export const Route = createFileRoute("/meus-pedidos")({
  head: () => ({
    meta: [
      { title: "Meus Pedidos — Portal do Lojista" },
      {
        name: "description",
        content: "Histórico consolidado das suas compras, por distribuidora.",
      },
    ],
  }),
  component: LegacyMyOrdersRedirect,
});

function LegacyMyOrdersRedirect() {
  const { session, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-muted-foreground">
        Carregando...
      </div>
    );
  }

  if (!session) return <Navigate to="/login" replace />;

  return <Navigate to="/portal/pedidos" replace />;
}
