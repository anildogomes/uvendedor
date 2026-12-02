import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { Bell, ExternalLink, FileText, Home, LayoutGrid, LifeBuoy, LogOut, Package, Plus, Settings, Share2, Sparkles, Store, Users, Wallet, QrCode, Download, Copy, CalendarPlus } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/hooks/use-auth";
import { performLogout } from "@/lib/logout";
import { NotificationDot, NotificationIcon, useNotifications } from "@/components/notification-center";
import { cn } from "@/lib/utils";
import logoAsset from "@/assets/logo.png.asset.json";

type AppTopbarProps = {
  slug: string;
};

export function AppTopbar({ slug }: AppTopbarProps) {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { memberships, profile, user } = useAuth();
  const isQuickAccessActive = pathname.includes("/acesso-rapido");
  const isDashboardActive = pathname.endsWith("/dashboard");
  const isCreateActive = pathname.includes("/quotes/new") || pathname.includes("/produtos/cadastrar") || pathname.includes("/customers");
  const membership = memberships.find((item) => item.company?.slug === slug);
  const company = membership?.company;
  const isOwner = membership?.role === "OWNER";
  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const googlePicture = (meta.avatar_url as string | undefined) ?? (meta.picture as string | undefined) ?? null;
  const avatarUrl = profile?.avatar_url ?? googlePicture ?? null;
  const initials = (profile?.name ?? profile?.email ?? "U").split(" ").map((word) => word[0]).slice(0, 2).join("").toUpperCase();
  const { items: notifications, unread, markAllRead } = useNotifications();
  const [qrOpen, setQrOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const storeUrl = `${typeof window !== "undefined" ? window.location.origin : ""}/store/${slug}`;

  const shareStore = async () => {
    const data = { title: `Loja virtual — ${company?.name ?? "uVendedor"}`, text: "Confira a nossa loja virtual", url: storeUrl };
    try {
      if (typeof navigator !== "undefined" && "share" in navigator) {
        await (navigator as Navigator & { share: (d: ShareData) => Promise<void> }).share(data);
        return;
      }
      throw new Error("share indisponível");
    } catch {
      try {
        await navigator.clipboard.writeText(storeUrl);
        toast.success("Link da loja copiado!");
      } catch {
        toast.error("Não foi possível copiar o link");
      }
    }
  };

  return (
    <>
    <header className="sticky top-0 z-20 hidden h-16 items-center gap-2 border-b border-border bg-background px-3 sm:gap-3 sm:px-6 xl:flex">
      <div className="hidden min-w-0 flex-1 xl:block">
        <Link to="/app/$slug/dashboard" params={{ slug }} className="inline-flex items-center gap-2" aria-label="Uvendedor">
          <img src={logoAsset.url} alt="Uvendedor" className="h-10 w-10 shrink-0 rounded-lg object-contain" />
          <span className="text-base font-semibold">uVendedor</span>
        </Link>
      </div>

      <div className="hidden shrink-0 items-center gap-2 xl:flex">
        <Button asChild variant="ghost" size="icon" className="h-10 w-10 shrink-0 rounded-full bg-foreground text-background hover:bg-foreground/90 hover:text-background">
          <Link to="/app/$slug/dashboard" params={{ slug }} aria-label="Página inicial">
            <Home className="h-5 w-5" />
          </Link>
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0 rounded-full bg-foreground text-background hover:bg-foreground/90 hover:text-background" aria-label="Acesso rápido">
              <LayoutGrid className="h-5 w-5" />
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
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="flex items-center gap-2">
                <Store className="h-4 w-4" /> Loja virtual
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent sideOffset={6} className="w-56">
                <DropdownMenuItem asChild>
                  <a href={`/store/${slug}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2">
                    <ExternalLink className="h-4 w-4" /> Abrir link
                  </a>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={(e) => { e.preventDefault(); void shareStore(); }} className="flex items-center gap-2">
                  <Share2 className="h-4 w-4" /> Compartilhar
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={(e) => { e.preventDefault(); setQrOpen(true); }} className="flex items-center gap-2">
                  <QrCode className="h-4 w-4" /> QR Code
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/app/$slug/storefront" params={{ slug }} className="flex items-center gap-2">
                    <Settings className="h-4 w-4" /> Personalizar loja
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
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
            <DropdownMenuItem asChild className="rounded-lg py-2.5">
              <Link to="/app/$slug/atendimentos" params={{ slug }} className="flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-primary"><CalendarPlus className="h-4 w-4" /></span>
                <span className="font-medium">Novo agendamento</span>
              </Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-2 xl:ml-0">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="hidden h-10 shrink-0 gap-2 rounded-full border border-border bg-background px-4 font-medium shadow-sm hover:bg-muted sm:inline-flex" aria-label="Abrir menu do Meu Site">
              <Store className="h-4 w-4" />
              Meu Site
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={8} className="w-56">
            <DropdownMenuLabel>Meu Site</DropdownMenuLabel>
            <DropdownMenuItem asChild>
              <a href={`/store/${slug}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2">
                <ExternalLink className="h-4 w-4" /> Abrir link
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={(event) => { event.preventDefault(); void shareStore(); }} className="flex items-center gap-2">
              <Share2 className="h-4 w-4" /> Compartilhar
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={(event) => { event.preventDefault(); setQrOpen(true); }} className="flex items-center gap-2">
              <QrCode className="h-4 w-4" /> QR Code
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link to="/app/$slug/storefront" params={{ slug }} className="flex items-center gap-2">
                <Settings className="h-4 w-4" /> Personalizar loja
              </Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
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
            <DropdownMenuItem
              onSelect={(event) => {
                event.preventDefault();
                setNotificationsOpen(true);
              }}
              className="relative"
            >
              <Bell className="mr-2 h-4 w-4 text-muted-foreground" />
              <span>Notificações</span>
              {unread > 0 && (
                <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-destructive px-1.5 text-[10px] font-bold text-destructive-foreground">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </DropdownMenuItem>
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

    <header className="sticky top-0 z-30 flex items-center justify-between gap-3 bg-gradient-to-b from-emerald-500/45 via-emerald-500/15 to-background/90 px-5 pb-4 pt-[max(1rem,env(safe-area-inset-top))] text-foreground backdrop-blur-xl xl:hidden">
      <div className="min-w-0 flex-1">
        <Link to="/app/$slug/dashboard" params={{ slug }} className="inline-flex items-center" aria-label="Uvendedor">
          <img src={logoAsset.url} alt="Uvendedor" className="h-12 w-12 shrink-0 rounded-xl object-contain" />
        </Link>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="h-12 shrink-0 gap-1.5 rounded-full bg-black px-4 text-sm font-semibold text-white hover:bg-black/90 hover:text-white" aria-label="Abrir menu do Meu Site">
            <Store className="h-5 w-5" />
            <span>Meu Site</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={8} className="w-56">
          <DropdownMenuLabel>Meu Site</DropdownMenuLabel>
          <DropdownMenuItem asChild>
            <a href={`/store/${slug}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2">
              <ExternalLink className="h-4 w-4" /> Abrir link
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={(event) => { event.preventDefault(); void shareStore(); }} className="flex items-center gap-2">
            <Share2 className="h-4 w-4" /> Compartilhar
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={(event) => { event.preventDefault(); setQrOpen(true); }} className="flex items-center gap-2">
            <QrCode className="h-4 w-4" /> QR Code
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link to="/app/$slug/storefront" params={{ slug }} className="flex items-center gap-2">
              <Settings className="h-4 w-4" /> Personalizar loja
            </Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="h-12 w-12 shrink-0 rounded-full bg-black p-0 text-white hover:bg-black/90 hover:text-white" aria-label="Abrir menu da conta">
            <Avatar className="h-12 w-12 rounded-full">
              {avatarUrl && <AvatarImage src={avatarUrl} alt={profile?.name ?? "Usuário"} />}
              <AvatarFallback className="rounded-full bg-black text-xs font-semibold text-white">{initials}</AvatarFallback>
            </Avatar>
          </Button>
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
          <DropdownMenuLabel className="text-xs text-muted-foreground">Notificações</DropdownMenuLabel>
          {notifications.length === 0 ? (
            <DropdownMenuItem disabled className="text-xs text-muted-foreground">Nenhuma notificação por aqui.</DropdownMenuItem>
          ) : notifications.slice(0, 6).map((n) => (
            <DropdownMenuItem key={n.id} onSelect={() => navigate({ to: n.to as "/app/$slug/quotes", params: { slug } })} className="flex items-start gap-2">
              <NotificationIcon kind={n.kind} />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{n.title}</span>
                {n.description && <span className="block truncate text-xs text-muted-foreground">{n.description}</span>}
              </span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={(event) => {
              event.preventDefault();
              setNotificationsOpen(true);
            }}
            className="relative"
          >
            <Bell className="mr-2 h-4 w-4 text-muted-foreground" />
            <span>Notificações</span>
            {unread > 0 && (
              <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-destructive px-1.5 text-[10px] font-bold text-destructive-foreground">
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => navigate({ to: "/app/$slug/settings", params: { slug } })}>
            <Settings className="mr-2 h-4 w-4" /> Configurações
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => performLogout()}>
            <LogOut className="mr-2 h-4 w-4" /> Sair
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>

    <nav
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 sm:px-4 sm:pb-[max(0.75rem,env(safe-area-inset-bottom)))] sm:pt-3 md:px-6 xl:hidden"
      aria-label="Navegação principal móvel"
    >
      <div className="pointer-events-auto grid w-full max-w-lg grid-cols-3 gap-0.5 rounded-full border border-black/5 bg-background/85 p-1 shadow-[0_14px_40px_rgba(0,0,0,0.24)] backdrop-blur-2xl backdrop-saturate-150 sm:gap-1 sm:p-1.5 sm:shadow-[0_18px_50px_rgba(0,0,0,0.28)]">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className={cn("h-auto min-h-12 flex-col gap-1 rounded-[1rem] px-0.5 py-1 text-[9px] font-semibold transition-all duration-200 active:scale-95 min-[360px]:min-h-14 min-[360px]:px-1 min-[360px]:py-1.5 min-[360px]:text-[10px] sm:text-xs", isQuickAccessActive ? "bg-primary/10 text-primary" : "text-foreground hover:bg-black/[0.04]")} aria-label="Navegar" aria-current={isQuickAccessActive ? "page" : undefined}>
              <span className="flex h-full w-full flex-col items-center justify-center gap-1">
                <span className={cn("grid h-7 w-7 place-items-center rounded-full transition-all duration-200 min-[360px]:h-8 min-[360px]:w-8", isQuickAccessActive ? "bg-primary text-primary-foreground shadow-[0_4px_12px_color-mix(in_oklch,var(--primary)_30%,transparent)]" : "bg-black text-white")}>
                  <LayoutGrid className="h-[1.05rem] w-[1.05rem]" strokeWidth={2.2} />
                </span>
                <span className="leading-none">Navegar</span>
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center" side="top" sideOffset={12} className="w-64 rounded-2xl p-2">
            <DropdownMenuLabel className="px-2 pb-2 pt-1 text-xs text-muted-foreground">Navegar</DropdownMenuLabel>
            <DropdownMenuItem asChild className="rounded-xl py-2.5">
              <Link to="/app/$slug/orders" params={{ slug }} className="flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-primary"><FileText className="h-4 w-4" /></span>
                <span className="font-medium">Vendas</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="rounded-xl py-2.5">
              <Link to="/app/$slug/produtos" params={{ slug }} className="flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-primary"><Package className="h-4 w-4" /></span>
                <span className="font-medium">Produtos</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="rounded-xl py-2.5">
              <Link to="/app/$slug/finance" params={{ slug }} className="flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-primary"><Wallet className="h-4 w-4" /></span>
                <span className="font-medium">Financeiro</span>
              </Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Button asChild variant="ghost" className={cn("h-auto min-h-12 flex-col gap-1 rounded-[1rem] px-0.5 py-1 text-[9px] font-semibold transition-all duration-200 active:scale-95 min-[360px]:min-h-14 min-[360px]:px-1 min-[360px]:py-1.5 min-[360px]:text-[10px] sm:text-xs", isDashboardActive ? "bg-primary/10 text-primary" : "text-foreground hover:bg-black/[0.04]")} aria-label="Ir para o Início" aria-current={isDashboardActive ? "page" : undefined}>
          <Link to="/app/$slug/dashboard" params={{ slug }} className="flex h-full w-full flex-col items-center justify-center gap-1">
            <span className={cn("grid h-7 w-7 place-items-center rounded-full transition-all duration-200 min-[360px]:h-8 min-[360px]:w-8", isDashboardActive ? "bg-primary text-primary-foreground shadow-[0_4px_12px_color-mix(in_oklch,var(--primary)_30%,transparent)]" : "bg-black text-white")}>
              <Home className="h-[1.05rem] w-[1.05rem]" strokeWidth={2.2} />
            </span>
            <span className="leading-none">Início</span>
          </Link>
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className={cn("h-auto min-h-12 flex-col gap-1 rounded-[1rem] px-0.5 py-1 text-[9px] font-semibold transition-all duration-200 active:scale-95 min-[360px]:min-h-14 min-[360px]:px-1 min-[360px]:py-1.5 min-[360px]:text-[10px] sm:text-xs", isCreateActive ? "bg-primary/10 text-primary" : "text-foreground hover:bg-black/[0.04]")} aria-label="Novo">
              <span className="flex h-full w-full flex-col items-center justify-center gap-1">
                <span className={cn("grid h-7 w-7 place-items-center rounded-full transition-all duration-200 min-[360px]:h-8 min-[360px]:w-8", isCreateActive ? "bg-primary text-primary-foreground shadow-[0_4px_12px_color-mix(in_oklch,var(--primary)_30%,transparent)]" : "bg-black text-white")}>
                  <Plus className="h-[1.15rem] w-[1.15rem]" strokeWidth={2.4} />
                </span>
                <span className="leading-none">Novo</span>
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center" side="top" sideOffset={12} className="w-64 rounded-2xl p-2">
            <DropdownMenuLabel className="px-2 pb-2 pt-1 text-xs text-muted-foreground">Novo</DropdownMenuLabel>
            <DropdownMenuItem asChild className="rounded-xl py-2.5">
              <Link to="/app/$slug/quotes/new" params={{ slug }} className="flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-primary"><FileText className="h-4 w-4" /></span>
                <span className="font-medium">Novo orçamento</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="rounded-xl py-2.5">
              <Link to="/app/$slug/produtos/cadastrar" params={{ slug }} className="flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-primary"><Package className="h-4 w-4" /></span>
                <span className="font-medium">Novo produto</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="rounded-xl py-2.5">
              <Link to="/app/$slug/customers" params={{ slug }} className="flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-primary"><Users className="h-4 w-4" /></span>
                <span className="font-medium">Novo Cliente</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="rounded-xl py-2.5">
              <Link to="/app/$slug/atendimentos" params={{ slug }} className="flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-primary"><CalendarPlus className="h-4 w-4" /></span>
                <span className="font-medium">Novo agendamento</span>
              </Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </nav>

    <Dialog open={notificationsOpen} onOpenChange={setNotificationsOpen}>
      <DialogContent className="max-w-md rounded-2xl p-0">
        <DialogHeader className="border-b px-5 py-4">
          <DialogTitle className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-primary" />
            Notificações
            {unread > 0 && (
              <span className="rounded-full bg-destructive px-2 py-0.5 text-[10px] font-bold text-destructive-foreground">
                {unread > 99 ? "99+" : unread} novas
              </span>
            )}
          </DialogTitle>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto">
          {notifications.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <Bell className="mx-auto mb-3 h-8 w-8 text-muted-foreground/50" />
              <p className="text-sm font-medium">Tudo em dia</p>
              <p className="mt-1 text-xs text-muted-foreground">Não há pedidos da loja virtual ou aniversariantes para mostrar.</p>
            </div>
          ) : (
            <div className="divide-y">
              {notifications.map((notification) => (
                <button
                  key={notification.id}
                  type="button"
                  onClick={() => {
                    setNotificationsOpen(false);
                    navigate({ to: notification.to as "/app/$slug/quotes", params: { slug } });
                  }}
                  className="flex w-full items-start gap-3 px-5 py-4 text-left transition hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
                    <NotificationIcon kind={notification.kind} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-foreground">{notification.title}</span>
                    {notification.description && (
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">{notification.description}</span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>

    <Dialog open={qrOpen} onOpenChange={setQrOpen}>
      <DialogContent className="max-w-sm rounded-[20px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <QrCode className="h-5 w-5" />
            QR Code da Loja
          </DialogTitle>
        </DialogHeader>
        <div className="flex flex-col items-center gap-4 py-4">
          <div className="rounded-2xl border border-border bg-white p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              id="qrcode-download-topbar"
              src={`https://api.qrserver.com/v1/create-qr-code/?size=512x512&data=${encodeURIComponent(storeUrl)}&format=png&bgcolor=ffffff&color=000000`}
              alt="QR Code da loja virtual"
              className="h-44 w-44"
            />
          </div>
          <p className="text-center text-sm text-muted-foreground">Escaneie para acessar a loja virtual</p>
          <div className="w-full rounded-xl bg-muted/50 px-4 py-2 text-center">
            <p className="truncate text-xs font-mono text-muted-foreground">{storeUrl}</p>
          </div>
          <div className="flex w-full gap-2">
            <Button variant="outline" size="sm" className="flex-1 gap-2" onClick={() => void shareStore()}>
              <Share2 className="h-4 w-4" /> Compartilhar
            </Button>
            <Button variant="outline" size="sm" className="flex-1 gap-2" onClick={() => void navigator.clipboard.writeText(storeUrl).then(() => toast.success("Link copiado!")).catch(() => toast.error("Não foi possível copiar o link"))}>
              <Copy className="h-4 w-4" /> Copiar link
            </Button>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={() => {
              const img = document.getElementById("qrcode-download-topbar") as HTMLImageElement | null;
              if (!img?.src) return;
              fetch(img.src)
                .then((r) => r.blob())
                .then((blob) => {
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `qrcode-${slug}.png`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                  toast.success("QR Code salvo!");
                })
                .catch(() => toast.error("Erro ao salvar imagem."));
            }}
          >
            <Download className="h-4 w-4" />
            Salvar imagem
          </Button>
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
}
