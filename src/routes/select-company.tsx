import { createFileRoute, Link, Navigate, useNavigate } from "@tanstack/react-router";
import { Building2, Plus, LogOut } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/select-company")({
  head: () => ({ meta: [{ title: "Selecione a empresa — Uvendedor" }] }),
  component: SelectCompanyPage,
});

function SelectCompanyPage() {
  const { session, loading, memberships, switchCompany, signOut } = useAuth();
  const navigate = useNavigate();

  if (loading) return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Carregando...</div>;
  if (!session) return <Navigate to="/login" replace />;
  if (memberships.length === 0) return <Navigate to="/onboarding" replace />;

  const pick = (companyId: string, slug: string) => {
    switchCompany(companyId);
    navigate({ to: "/app/$slug/dashboard", params: { slug }, replace: true });
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 px-4 py-10">
      <div className="w-full max-w-lg">
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-bold tracking-tight">Selecione uma empresa</h1>
          <p className="mt-1 text-sm text-muted-foreground">Escolha o espaço de trabalho para continuar</p>
        </div>

        <div className="space-y-2 rounded-xl border bg-card p-3 shadow-sm">
          {memberships.map((m) => {
            const c = m.company;
            if (!c) return null;
            const initials = c.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
            return (
              <button
                key={m.id}
                onClick={() => pick(m.company_id, c.slug)}
                className="flex w-full items-center gap-3 rounded-lg border bg-background p-4 text-left transition hover:border-primary/40 hover:bg-primary/5"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-sm font-semibold text-primary">
                  {initials || "?"}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{c.name}</p>
                  <p className="truncate text-xs text-muted-foreground">/{c.slug} · {m.role === "OWNER" ? "Proprietário" : "Vendedor"}</p>
                </div>
                <Building2 className="h-4 w-4 text-muted-foreground" />
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex items-center justify-between">
          <Link to="/onboarding">
            <Button variant="outline" size="sm" className="gap-1.5"><Plus className="h-4 w-4" />Criar nova empresa</Button>
          </Link>
          <Button variant="ghost" size="sm" onClick={signOut} className="gap-1.5"><LogOut className="h-4 w-4" />Sair</Button>
        </div>
      </div>
    </div>
  );
}
