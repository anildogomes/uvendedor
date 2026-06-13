import { createFileRoute, Outlet, Navigate, Link, useNavigate, useParams, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Search, Bell, LogOut, ChevronsUpDown, Check, Plus, Store, Users, LayoutGrid, Shield, Menu, Settings, Package, PanelLeftClose, PanelLeftOpen, ShoppingCart, ContactRound, Wallet, CreditCard, UserCog, LifeBuoy, Building2, Trash2, Sparkles,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/$slug")({
  component: AppLayout,
});

const SIDEBAR_KEY = "uvendedor.sidebarExpanded";

function AppLayout() {
  const { slug } = useParams({ from: "/app/$slug" });
  const { session, loading, memberships, currentCompanyId, switchCompany, signOut, profile } = useAuth();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [expanded, setExpanded] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    const v = window.localStorage.getItem(SIDEBAR_KEY);
    return v === null ? true : v === "1";
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(SIDEBAR_KEY, expanded ? "1" : "0");
    }
  }, [expanded]);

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
          { to: "/app/$slug/orders", label: "Pedidos", icon: ShoppingCart },
          { to: "/app/$slug/contacts", label: "Cadastros", icon: ContactRound },
          { to: "/app/$slug/finance", label: "Financeiro", icon: Wallet },
          { to: "/app/$slug/settings", label: "Configurações", icon: Settings },
        ]
      : []),
  ];

  const extraItems = [
    { to: "/store/$slug", label: "Loja Virtual", icon: Store, params: { slug } as Record<string, string> },
    ...(profile?.role === "admin" ? [{ to: "/admin", label: "Admin", icon: Shield, params: {} as Record<string, string> }] : []),
  ];

  const sidebarWidth = expanded ? "w-56" : "w-16";
  const mainPad = expanded ? "md:pl-56" : "md:pl-16";

  const NavRow = ({
    icon: Icon, label, active, onClick, href, params,
  }: {
    icon: typeof Search; label: string; active?: boolean; onClick?: () => void; href?: string; params?: Record<string, string>;
  }) => {
    const inner = (
      <span
        className={cn(
          "flex h-10 items-center gap-3 rounded-lg px-3 text-muted-foreground transition hover:bg-accent hover:text-foreground",
          !expanded && "justify-center px-0",
          active && "bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary",
        )}
      >
        <Icon className="h-5 w-5 shrink-0" />
        {expanded && <span className="truncate text-sm font-medium">{label}</span>}
      </span>
    );

    const wrapped = href ? (
      <Link to={href as never} params={params as never} aria-label={label} className="block">
        {inner}
      </Link>
    ) : (
      <button onClick={onClick} aria-label={label} className="block w-full text-left">
        {inner}
      </button>
    );

    if (expanded) return wrapped;
    return (
      <Tooltip delayDuration={150}>
        <TooltipTrigger asChild>{wrapped}</TooltipTrigger>
        <TooltipContent side="right">{label}</TooltipContent>
      </Tooltip>
    );
  };

  return (
    <TooltipProvider>
      <div className="flex min-h-screen bg-[#F8F9FB]">
        {/* Sidebar */}
        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-30 flex flex-col border-r border-border bg-[#F8F9FB] py-3 transition-[width,transform] duration-200 md:translate-x-0",
            sidebarWidth,
            mobileOpen ? "translate-x-0" : "-translate-x-full",
          )}
          aria-label="Navegação principal"
        >
          <div className={cn("flex items-center px-3", expanded ? "justify-between" : "justify-center px-0")}>
            {expanded ? (
              <>
                <Link to="/app/$slug/dashboard" params={{ slug }} className="flex items-center gap-2 min-w-0">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground font-bold shadow-sm">U</span>
                  <span className="truncate text-sm font-semibold">uVendedor</span>
                </Link>
                <Tooltip delayDuration={150}>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => setExpanded(false)}
                      aria-label="Fechar barra lateral"
                      className="grid h-9 w-9 place-items-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-foreground"
                    >
                      <PanelLeftClose className="h-5 w-5" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right">Fechar barra lateral</TooltipContent>
                </Tooltip>
              </>
            ) : (
              <Tooltip delayDuration={150}>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => setExpanded(true)}
                    aria-label="Abrir barra lateral"
                    className="group relative grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground font-bold shadow-sm transition hover:bg-primary/90"
                  >
                    <span className="transition group-hover:opacity-0">U</span>
                    <PanelLeftOpen className="absolute h-5 w-5 opacity-0 transition group-hover:opacity-100" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right">Abrir barra lateral</TooltipContent>
              </Tooltip>
            )}
          </div>

          <nav className={cn("mt-4 flex flex-1 flex-col gap-1", expanded ? "px-2" : "px-3")}>
            {navItems.map(({ to, label, icon }) => {
              const active = pathname.startsWith(to.replace("$slug", slug));
              return (
                <NavRow key={to} icon={icon} label={label} active={active} href={to} params={{ slug }} />
              );
            })}
            <div className="my-2 h-px bg-border/60" />
            {extraItems.map(({ to, label, icon, params }) => (
              <NavRow key={to} icon={icon} label={label} href={to} params={params} />
            ))}
          </nav>

          <div className={cn("flex flex-col gap-1", expanded ? "px-2" : "px-3")}>
            <NavRow icon={LogOut} label="Sair" onClick={signOut} />
            <div className="my-2 h-px bg-border/60" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                {expanded ? (
                  <button className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition hover:bg-accent">
                    <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                      {initials}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium leading-tight text-foreground">{profile?.name ?? "Usuário"}</p>
                      <p className="truncate text-xs leading-tight text-muted-foreground">
                        {isOwner ? "Gestor" : "Vendedor"} · Plano Free
                      </p>
                    </div>
                    <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  </button>
                ) : (
                  <button aria-label="Conta" className="flex w-full justify-center py-2">
                    <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary transition hover:bg-primary/15">
                      {initials}
                    </div>
                  </button>
                )}
              </DropdownMenuTrigger>
              <DropdownMenuContent side="right" align="end" className="w-64">
                <div className="flex items-center gap-2.5 px-2 py-2">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                    {initials}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium leading-tight">{profile?.name ?? "Usuário"}</p>
                    <p className="truncate text-xs leading-tight text-muted-foreground">{profile?.email}</p>
                  </div>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs text-muted-foreground">Empresa atual</DropdownMenuLabel>
                <DropdownMenuItem className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-muted-foreground" />
                  <span className="truncate">{company.name}</span>
                  <span className="ml-auto rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                    {isOwner ? "Gestor" : "Vendedor"}
                  </span>
                </DropdownMenuItem>
                {memberships.length > 1 && (
                  <>
                    <DropdownMenuLabel className="text-xs text-muted-foreground">Trocar empresa</DropdownMenuLabel>
                    {memberships.filter((m) => m.company?.slug !== slug).map((m) => (
                      <DropdownMenuItem
                        key={m.id}
                        onClick={() => navigate({ to: "/app/$slug/dashboard", params: { slug: m.company!.slug } })}
                        className="flex items-center gap-2"
                      >
                        <LayoutGrid className="h-4 w-4 text-muted-foreground" />
                        <span className="truncate">{m.company!.name}</span>
                      </DropdownMenuItem>
                    ))}
                  </>
                )}
                <DropdownMenuItem onClick={() => navigate({ to: "/select-company" })}>
                  <Users className="mr-2 h-4 w-4" /> Outras contas / Vincular
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate({ to: "/onboarding" })}>
                  <Plus className="mr-2 h-4 w-4" /> Criar nova empresa
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigate({ to: "/app/$slug/settings", params: { slug } })}>
                  <UserCog className="mr-2 h-4 w-4" /> Perfil e preferências
                </DropdownMenuItem>
                {isOwner && (
                  <>
                    <DropdownMenuItem onClick={() => navigate({ to: "/app/$slug/settings", params: { slug } })}>
                      <CreditCard className="mr-2 h-4 w-4" /> Assinatura e faturas
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => navigate({ to: "/app/$slug/settings", params: { slug } })}>
                      <Sparkles className="mr-2 h-4 w-4" /> Mudar de plano
                    </DropdownMenuItem>
                  </>
                )}
                <DropdownMenuItem onClick={() => navigate({ to: "/app/$slug/settings", params: { slug } })}>
                  <Settings className="mr-2 h-4 w-4" /> Configurações
                </DropdownMenuItem>
                <DropdownMenuItem>
                  <LifeBuoy className="mr-2 h-4 w-4" /> Ajuda e suporte
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={signOut}>
                  <LogOut className="mr-2 h-4 w-4" /> Sair
                </DropdownMenuItem>
                {isOwner && (
                  <DropdownMenuItem
                    onClick={() => navigate({ to: "/app/$slug/settings", params: { slug } })}
                    className="text-destructive focus:text-destructive"
                  >
                    <Trash2 className="mr-2 h-4 w-4" /> Cancelar conta
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </aside>

        {/* Backdrop mobile */}
        {mobileOpen && (
          <div className="fixed inset-0 z-20 bg-black/30 md:hidden" onClick={() => setMobileOpen(false)} aria-hidden />
        )}

        {/* Content */}
        <div className={cn("flex min-w-0 flex-1 flex-col transition-[padding] duration-200", mainPad)}>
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
            </div>
          </header>

          <main className="flex-1">
            <Outlet />
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
}
