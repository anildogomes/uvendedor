import { Link, Navigate, Outlet, useRouterState } from "@tanstack/react-router";
import { Home, LogOut, ReceiptText, ShoppingCart, Store, UserRound } from "lucide-react";

import { useAuth } from "@/hooks/use-auth";
import { performLogout } from "@/lib/logout";
import { cn } from "@/lib/utils";
import logoAsset from "@/assets/logo.png.asset.json";

/**
 * ETAPA 7 — PORTAL DO LOJISTA
 *
 * Casca (layout) do portal: navegação entre Início, Minhas Distribuidoras,
 * Meus Carrinhos, Meus Pedidos e Meu Cadastro, além da saída da conta.
 *
 * Mobile-first:
 *   - celular/tablet: barra superior fixa + navegação inferior;
 *   - desktop: menu lateral fixo.
 *
 * O portal NÃO duplica autenticação (usa o `useAuth` existente) nem o CRM.
 */

const NAV_ITEMS = [
  { to: "/portal", label: "Início", short: "Início", icon: Home, exact: true },
  {
    to: "/portal/distribuidoras",
    label: "Minhas Distribuidoras",
    short: "Distribuidoras",
    icon: Store,
    exact: false,
  },
  {
    to: "/portal/carrinhos",
    label: "Meus Carrinhos",
    short: "Carrinhos",
    icon: ShoppingCart,
    exact: false,
  },
  {
    to: "/portal/pedidos",
    label: "Meus Pedidos",
    short: "Pedidos",
    icon: ReceiptText,
    exact: false,
  },
  {
    to: "/portal/cadastro",
    label: "Meu Cadastro",
    short: "Cadastro",
    icon: UserRound,
    exact: false,
  },
] as const;

function isActive(pathname: string, to: string, exact: boolean): boolean {
  if (exact) return pathname === to;
  return pathname === to || pathname.startsWith(`${to}/`);
}

export function PortalShell() {
  const { session, loading } = useAuth();
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
        Carregando...
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/login" search={{ redirect: pathname }} replace />;
  }

  return (
    <div className="flex min-h-screen flex-col bg-background lg:flex-row">
      {/* Navegação lateral (desktop) */}
      <aside className="hidden w-64 shrink-0 flex-col border-r bg-card lg:flex">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <img src={logoAsset.url} alt="Uvendedor" className="h-9 w-9 object-contain" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold leading-tight">Uvendedor</p>
            <p className="truncate text-xs leading-tight text-muted-foreground">
              Portal do lojista
            </p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-3" aria-label="Navegação do portal">
          {NAV_ITEMS.map((item) => {
            const active = isActive(pathname, item.to, item.exact);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors",
                  active
                    ? "bg-primary/10 font-medium text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <item.icon className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t p-3">
          <button
            type="button"
            onClick={() => void performLogout()}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <LogOut className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
            Sair
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Barra superior (celular e tablet) */}
        <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur lg:hidden">
          <div className="flex items-center gap-3 px-4 py-3">
            <img src={logoAsset.url} alt="" className="h-8 w-8 object-contain" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold leading-tight">Portal do Lojista</p>
              <p className="truncate text-xs leading-tight text-muted-foreground">Uvendedor</p>
            </div>
            <button
              type="button"
              onClick={() => void performLogout()}
              className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sair
            </button>
          </div>
        </header>

        <main className="min-w-0 flex-1 pb-24 lg:pb-10">
          <Outlet />
        </main>

        {/* Navegação inferior (celular e tablet) */}
        <nav
          className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
          aria-label="Navegação do portal"
        >
          <ul className="grid grid-cols-5">
            {NAV_ITEMS.map((item) => {
              const active = isActive(pathname, item.to, item.exact);
              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex flex-col items-center gap-1 px-1 py-2.5 text-[11px] leading-tight transition-colors",
                      active ? "font-medium text-primary" : "text-muted-foreground",
                    )}
                  >
                    <item.icon
                      className={cn("h-5 w-5", active && "text-primary")}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.short}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </div>
  );
}
