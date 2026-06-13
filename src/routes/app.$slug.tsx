import { createFileRoute, Outlet, Navigate, Link, useNavigate, useParams, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Search, Bell, LogOut, ChevronsUpDown, Check, Plus, Store, Users, LayoutGrid, Shield, Menu, Settings, Package,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/$slug")({
  component: AppLayout,
});

function AppLayout() {
  const { slug } = useParams({ from: "/app/$slug" });
  const { session, loading, memberships, currentCompanyId, switchCompany, signOut, profile } = useAuth();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [mobileOpen, setMobileOpen] = useState(false);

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
  const isOwner = membership.role === "OWNER";
  const initials = (profile?.name ?? profile?.email ?? "?").split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();

  const navItems = [
    { to: "/app/$slug/dashboard", label: "Buscar", icon: Search },
    ...(isOwner
      ? [
          { to: "/app/$slug/products", label: "Produtos", icon: Package },
          { to: "/app/$slug/team", label: "Equipe", icon: Users },
          { to: "/app/$slug/settings", label: "Configurações", icon: Settings },
        ]
      : []),
  ];

  return (
    <div className="flex min-h-screen bg-[#F8F9FB]">
      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-30 flex w-16 flex-col items-center justify-between border-r border-border bg-[#F8F9FB] py-4 transition-transform md:translate-x-0",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
        aria-label="Navegação principal"
      >
        <div className="flex flex-col items-center gap-2">
          <Link to="/app/$slug/dashboard" params={{ slug }} className="grid h-10 w-10 place-items-center rounded-xl bg-primary text-primary-foreground font-bold shadow-sm">
            U
          </Link>
          <div className="mt-3 flex flex-col items-center gap-1">
            {navItems.map(({ to, label, icon: Icon }) => {
              const active = pathname.startsWith(to.replace("$slug", slug));
              return (
                <Link
                  key={to}
                  to={to as never}
                  params={{ slug } as never}
                  aria-label={label}
                  title={label}
                  className={cn(
                    "grid h-10 w-10 place-items-center rounded-lg text-muted-foreground transition hover:bg-accent hover:text-foreground",
                    active && "bg-primary/10 text-primary",
                  )}
                >
                  <Icon className="h-5 w-5" />
                </Link>
              );
            })}
            <Link
              to="/store/$slug"
              params={{ slug }}
              aria-label="Loja pública"
              title="Loja pública"
              className="grid h-10 w-10 place-items-center rounded-lg text-muted-foreground transition hover:bg-accent hover:text-foreground"
            >
              <Store className="h-5 w-5" />
            </Link>
            {profile?.role === "admin" && (
              <Link
                to="/admin"
                aria-label="Admin"
                title="Admin"
                className="grid h-10 w-10 place-items-center rounded-lg text-muted-foreground transition hover:bg-accent hover:text-foreground"
              >
                <Shield className="h-5 w-5" />
              </Link>
            )}
          </div>
        </div>

        <button
          onClick={signOut}
          aria-label="Sair"
          title="Sair"
          className="grid h-10 w-10 place-items-center rounded-lg text-destructive transition hover:bg-destructive/10"
        >
          <LogOut className="h-5 w-5" />
        </button>
      </aside>

      {/* Backdrop mobile */}
      {mobileOpen && (
        <div className="fixed inset-0 z-20 bg-black/30 md:hidden" onClick={() => setMobileOpen(false)} aria-hidden />
      )}

      {/* Content */}
      <div className="flex min-w-0 flex-1 flex-col md:pl-16">
        {/* Header */}
        <header className="sticky top-0 z-10 flex h-16 items-center justify-between gap-3 border-b border-border bg-background px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              className="grid h-9 w-9 place-items-center rounded-md text-muted-foreground hover:bg-accent md:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Abrir menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-sm transition hover:bg-accent">
                  <div className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-primary/10 text-[11px] font-semibold text-primary">
                    {company.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
                  </div>
                  <span className="truncate font-medium">{company.name}</span>
                  <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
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
                      <div className="flex min-w-0 items-center gap-2">
                        <LayoutGrid className="h-4 w-4 shrink-0 text-muted-foreground" />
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
          </div>

          <div className="flex items-center gap-3">
            <button
              aria-label="Notificações"
              className="grid h-9 w-9 place-items-center rounded-full text-muted-foreground transition hover:bg-accent"
            >
              <Bell className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2.5">
              <div className="grid h-9 w-9 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                {initials}
              </div>
              <div className="hidden text-right sm:block">
                <p className="text-sm font-medium leading-tight text-foreground">{profile?.name ?? "Usuário"}</p>
                <p className="text-xs leading-tight text-muted-foreground">
                  {isOwner ? "Proprietário" : "Vendedor"}
                </p>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
