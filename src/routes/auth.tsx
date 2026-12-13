import { createFileRoute, Navigate } from "@tanstack/react-router";

/**
 * Rota ANTIGA de login institucional (mantida por compatibilidade de links,
 * OAuth e e-mails). A tela de login institucional agora vive em `/login`
 * (`src/routes/login.tsx`) — exclusiva de distribuidores e colaboradores.
 *
 * O LOJISTA da loja virtual privada nunca é trazido para cá: a loja abre o
 * modal white-label (`StoreAuthDialog`) por cima da própria página.
 */
export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string; mode?: "signin" | "signup" } => ({
    redirect: typeof search.redirect === "string" ? search.redirect : undefined,
    mode: search.mode === "signup" ? "signup" : "signin",
  }),
  head: () => ({
    meta: [
      { title: "Entrar — Uvendedor" },
      { name: "description", content: "Acesse sua conta Uvendedor ou crie uma nova empresa." },
    ],
  }),
  component: LegacyAuthRedirect,
});

function LegacyAuthRedirect() {
  const { redirect, mode } = Route.useSearch();
  return <Navigate to="/login" search={{ redirect, mode }} replace />;
}
