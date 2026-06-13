import { createFileRoute, Outlet, Navigate, Link, useNavigate, useParams } from "@tanstack/react-router";
import { useEffect } from "react";
import { Building2, ChevronDown, LogOut, Check, Plus } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export const Route = createFileRoute("/app/$slug")({
  component: AppLayout,
});

function AppLayout() {
  const { slug } = useParams({ from: "/app/$slug" });
  const { session, loading, memberships, currentCompanyId, switchCompany, signOut, profile } = useAuth();
  const navigate = useNavigate();

  const membership = memberships.find((m) => m.company?.slug === slug);

  useEffect(() => {
    if (membership && membership.company_id !== currentCompanyId) {
      switchCompany(membership.company_id);
    }
  }, [membership, currentCompanyId, switchCompany]);

  if (loading) return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Carregando...</div>;
  if (!session) return <Navigate to="/auth" replace />;
  if (memberships.length === 0) return <Navigate to="/onboarding" replace />;
  if (!membership) return <Navigate to="/select-company" replace />;

  const company = membership.company!;
  const initials = company.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();

  return (
    <div className="min-h-screen bg-muted/20">
      <header className="sticky top-0 z-20 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-6 py-3">
          <div className="flex items-center gap-3">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2 rounded-lg border bg-card px-3 py-1.5 text-sm transition hover:bg-accent">
                  <div className="flex h-6 w-6 items-center justify-center rounded-md bg-primary/10 text-[10px] font-semibold text-primary">
                    {initials || "?"}
                  </div>
                  <span className="font-medium">{company.name}</span>
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                    {membership.role === "OWNER" ? "Proprietário" : "Vendedor"}
                  </span>
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-64">
                <DropdownMenuLabel>Suas empresas</DropdownMenuLabel>
                {memberships.map((m) => {
                  const c = m.company!;
                  const isCurrent = c.slug === slug;
                  return (
                    <DropdownMenuItem
                      key={m.id}
                      onClick={() => navigate({ to: "/app/$slug/dashboard", params: { slug: c.slug } })}
                      className="flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Building2 className="h-4 w-4 text-muted-foreground shrink-0" />
                        <div className="min-w-0">
                          <p className="truncate text-sm">{c.name}</p>
                          <p className="truncate text-[10px] text-muted-foreground">/{c.slug}</p>
                        </div>
                      </div>
                      {isCurrent && <Check className="h-4 w-4 text-primary" />}
                    </DropdownMenuItem>
                  );
                })}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigate({ to: "/onboarding" })}>
                  <Plus className="mr-2 h-4 w-4" /> Criar nova empresa
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <nav className="hidden items-center gap-1 md:flex">
              <NavLink to="/app/$slug/dashboard" params={{ slug }}>Painel</NavLink>
              {membership.role === "OWNER" && <NavLink to="/app/$slug/team" params={{ slug }}>Equipe</NavLink>}
              <Link to="/store/$slug" params={{ slug }} className="rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
                Loja pública
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {profile?.role === "admin" && (
              <Link to="/admin"><Button variant="ghost" size="sm">Admin SaaS</Button></Link>
            )}
            <span className="hidden text-xs text-muted-foreground sm:inline">{profile?.email}</span>
            <Button variant="outline" size="sm" className="gap-1.5" onClick={signOut}>
              <LogOut className="h-4 w-4" /> Sair
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-8">
        <Outlet />
      </main>
    </div>
  );
}

function NavLink({ to, params, children }: { to: string; params: { slug: string }; children: React.ReactNode }) {
  return (
    <Link
      to={to as never}
      params={params as never}
      className="rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
      activeProps={{ className: "rounded-md px-3 py-1.5 text-sm bg-primary/10 text-primary font-medium" }}
    >
      {children}
    </Link>
  );
}
