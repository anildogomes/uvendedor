import { createFileRoute } from "@tanstack/react-router";
import { InstitutionalLogin } from "@/components/institutional-login";

/**
 * Login INSTITUCIONAL do uVendedor (distribuidores e colaboradores).
 *
 * A rota canônica é `/login`. A rota antiga `/auth` continua existindo
 * (links antigos, OAuth, e-mails) e apenas encaminha para `/login`
 * preservando os parâmetros de busca.
 */
export const Route = createFileRoute("/login")({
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
  component: InstitutionalLoginPage,
});

function InstitutionalLoginPage() {
  const { redirect, mode } = Route.useSearch();
  return <InstitutionalLogin redirect={redirect} mode={mode} />;
}
