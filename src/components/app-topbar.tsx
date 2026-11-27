import { Link, useNavigate } from "@tanstack/react-router";
import { ExternalLink, FileText, Home, LayoutGrid, LifeBuoy, LogOut, Menu, Package, Plus, Settings, Sparkles, Store, Users, Wallet } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/hooks/use-auth";
import { performLogout } from "@/lib/logout";
import { NotificationDot, NotificationIcon, useNotifications } from "@/components/notification-center";

type AppTopbarProps = {
  slug: string;
};

export function AppTopbar({ slug }: AppTopbarProps) {
  const navigate = useNavigate();
  const { memberships, profile, user } = useAuth();
  const membership = memberships.find((item) => item.company?.slug === slug);
  const company = membership?.company;
  const isOwner = membership?.role === "OWNER";
  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const googlePicture = (meta.avatar_url as string | undefined) ?? (meta.picture as string | undefined) ?? null;
  const avatarUrl = profile?.avatar_url ?? googlePicture ?? null;
  const initials = (profile?.name ?? profile?.email ?? "U").split(" ").map((word) => word[0]).slice(0, 2).join("").toUpperCase();
  const firstName = profile?.name?.split(" ")[0] ?? "";
  const { items: notifications, unread, markAllRead } = useNotifications();

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-border bg-background px-3 sm:gap-3 sm:px-6">
      <span className="hidden shrink-0 truncate text-lg font-bold text-foreground xl:inline">
        O que vamos procurar{firstName ? `, ${firstName}` : ""}?
      </span>

      <div id="uv-header-search-slot" className="hidden min-w-0 flex-1 justify-center xl:flex" />

      <div className="hidden shrink-0 items-center gap-2 xl:flex">
        <Button asChild variant="ghost" size="icon" className="h-10 w-10 shrink-0 rounded-full bg-foreground text-background hover:bg-foreground/90 hover:text-background">
          <Link to="/app/$slug/dashboard" params={{ slug }} aria-label="Página inicial">
            <Home className="h-5 w-5" />
          </Link>
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0 rounded-full bg-foreground text-background hover:bg-foreground/90 hover:text-background" aria-label="Acesso rápido">
              <Menu className="h-5 w-5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuLabel>Acesso rápido</DropdownMenuLabel>
            <DropdownMenuItem asChild>
              <Link to="/app/$slug/orders" params={{ slug }} className="flex items-center gap-2">
                <FileText className="h-4 w-4" /> Vendas
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link to="/app/$slug/produtos" params={{ slug }} className="flex items-center gap-2">
                <Package className="h-4 w-4" /> Produtos
              </Link>
            </DropdownMenuItem>
            {isOwner && (
              <DropdownMenuItem asChild>
                <Link to="/app/$slug/finance" params={{ slug }} className="flex items-center gap-2">
                  <Wallet className="h-4 w-4" /> Financeiro
                </Link>
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <a href={`/store/${slug}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2">
                <Store className="h-4 w-4" /> Loja virtual
                <ExternalLink className="ml-auto h-3.5 w-3.5 text-muted-foreground" />
              </a>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0 rounded-full bg-foreground text-background hover:bg-foreground/90 hover:text-background" aria-label="Criar">
              <Plus className="h-6 w-6" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={10} className="w-64 rounded-xl p-2 shadow-lg">
            <DropdownMenuLabel className="px-2 pb-2 pt-1 text-xs text-muted-foreground">Criar</DropdownMenuLabel>
            <DropdownMenuItem asChild className="rounded-lg py-2.5">
              <Link to="/app/$slug/quotes/new" params={{ slug }} className="flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-primary"><FileText className="h-4 w-4" /></span>
                <span className="font-medium">Criar orçamento</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="rounded-lg py-2.5">
              <Link to="/app/$slug/produtos/cadastrar" params={{ slug }} className="flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-primary"><Package className="h-4 w-4" /></span>
                <span className="font-medium">Criar produto</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="rounded-lg py-2.5">
              <Link to="/app/$slug/customers" params={{ slug }} className="flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-primary"><Users className="h-4 w-4" /></span>
                <span className="font-medium">Criar cliente</span>
              </Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-2 xl:ml-0">
        <DropdownMenu onOpenChange={(open) => { if (open) markAllRead(); }}>
          <DropdownMenuTrigger asChild>
            <span className="relative inline-flex">
              <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0 rounded-full bg-foreground p-0 hover:bg-foreground/90" aria-label="Abrir menu da conta">
                <Avatar className="h-10 w-10 rounded-full">
                  {avatarUrl && <AvatarImage src={avatarUrl} alt={profile?.name ?? "Usuário"} />}
                  <AvatarFallback className="rounded-full bg-foreground text-xs font-semibold text-background">{initials}</AvatarFallback>
                </Avatar>
              </Button>
              <NotificationDot count={unread} />
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={10} className="w-72">
            <div className="flex items-center gap-2.5 px-2 py-2">
              <Avatar className="h-9 w-9 rounded-full">
                {avatarUrl && <AvatarImage src={avatarUrl} alt={profile?.name ?? "Usuário"} />}
                <AvatarFallback className="rounded-full bg-muted text-xs font-semibold">{initials}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{profile?.name ?? "Usuário"}</p>
                <p className="truncate text-xs text-muted-foreground">{profile?.email}</p>
              </div>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Notificações</span>
              {unread > 0 && <span className="text-[10px] font-medium text-destructive">{unread} não lida(s)</span>}
            </DropdownMenuLabel>
            {notifications.length === 0 ? (
              <DropdownMenuItem disabled className="text-xs text-muted-foreground">
                Nenhuma notificação por aqui.
              </DropdownMenuItem>
            ) : (
              notifications.slice(0, 6).map((n) => (
                <DropdownMenuItem
                  key={n.id}
                  onSelect={() => navigate({ to: n.to as "/app/$slug/quotes", params: { slug } })}
                  className="flex items-start gap-2"
                >
                  <NotificationIcon kind={n.kind} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{n.title}</span>
                    {n.description && <span className="block truncate text-xs text-muted-foreground">{n.description}</span>}
                  </span>
                </DropdownMenuItem>
              ))
            )}
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground">Empresa atual</DropdownMenuLabel>
            <DropdownMenuItem className="flex items-center gap-2">
              <LayoutGrid className="h-4 w-4 text-muted-foreground" />
              <span className="truncate">{company?.name ?? "Empresa"}</span>
              <span className="ml-auto rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{isOwner ? "Gestor" : "Vendedor"}</span>
            </DropdownMenuItem>
            {memberships.length > 1 && (
              <>
                <DropdownMenuLabel className="text-xs text-muted-foreground">Trocar empresa</DropdownMenuLabel>
                {memberships.filter((item) => item.company?.slug !== slug).map((item) => (
                  <DropdownMenuItem key={item.id} onClick={() => navigate({ to: "/app/$slug/dashboard", params: { slug: item.company!.slug } })} className="flex items-center gap-2">
                    <LayoutGrid className="h-4 w-4 text-muted-foreground" />
                    <span className="truncate">{item.company!.name}</span>
                  </DropdownMenuItem>
                ))}
              </>
            )}
            <DropdownMenuItem onClick={() => navigate({ to: "/select-company" })}>
              <Users className="mr-2 h-4 w-4" /> Adicionar contas
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {isOwner && (
              <>
                <DropdownMenuItem onClick={() => navigate({ to: "/app/$slug/settings", params: { slug } })}>
                  <Sparkles className="mr-2 h-4 w-4" /> Assinatura e faturas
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
            <DropdownMenuItem onClick={() => performLogout()}>
              <LogOut className="mr-2 h-4 w-4" /> Sair
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
