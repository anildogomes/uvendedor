import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router";
import { useEffect } from "react";

export const Route = createFileRoute("/app/$slug/solicitacoes-cnpj")({
  head: () => ({
    meta: [
      { title: "Solicitações de acesso — Uvendedor" },
      {
        name: "description",
        content: "Analise e decida os pedidos de acesso dos lojistas à sua loja virtual.",
      },
    ],
  }),
  component: AccessRequestsRedirect,
});

/**
 * A fila de solicitações foi UNIFICADA: os pedidos por CNPJ e os vínculos
 * por usuário aparecem na mesma aba "Lojistas" da tela "Personalizar loja".
 * Esta rota existe apenas para não quebrar links antigos: ela redireciona
 * para a tela com a aba correta aberta.
 */
function AccessRequestsRedirect() {
  const { slug } = useParams({ from: "/app/$slug/solicitacoes-cnpj" });
  const navigate = useNavigate();

  useEffect(() => {
    void navigate({
      to: "/app/$slug/storefront",
      params: { slug },
      hash: "lojistas",
      replace: true,
    });
  }, [navigate, slug]);

  return (
    <div className="p-6 text-sm text-muted-foreground">
      Redirecionando para Personalizar loja → Lojistas…
    </div>
  );
}
