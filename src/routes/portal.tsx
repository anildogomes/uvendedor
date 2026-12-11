import { createFileRoute } from "@tanstack/react-router";

import { PortalShell } from "@/components/portal/portal-shell";

/**
 * ETAPA 7 — Layout do portal do lojista.
 *
 * A casca (navegação + guarda de sessão) é compartilhada por todas as
 * telas do portal: Início, Minhas Distribuidoras, Meus Carrinhos, Meus
 * Pedidos e Meu Cadastro.
 */
export const Route = createFileRoute("/portal")({
  head: () => ({
    meta: [
      { title: "Portal do Lojista — Uvendedor" },
      {
        name: "description",
        content:
          "Portal do lojista: suas distribuidoras, carrinhos, pedidos e cadastro em um só lugar.",
      },
    ],
  }),
  component: PortalShell,
});
