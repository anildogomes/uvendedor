import { createFileRoute, Outlet, Navigate, Link, useNavigate, useParams, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  Search, Bell, LogOut, ChevronsUpDown, Check, Plus, Store, Users, LayoutGrid, Shield, Menu, Settings, Package, PanelLeftClose, PanelLeftOpen, ContactRound, Wallet, CreditCard, UserCog, LifeBuoy, Building2, Sparkles, ImagePlus, UserSquare2, Truck, FileText, ExternalLink, Link2, QrCode, Download,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import logoAsset from "@/assets/logo.png.asset.json";
import { performLogout, isLoggingOut } from "@/lib/logout";
import { BirthdayBell } from "@/components/birthday-bell";
import { Button } from "@/components/ui/button";
import { CrmNavRow } from "@/components/crm-nav-row";

export const Route = createFileRoute("/app/$slug")({
  component: AppLayout,
});

const SIDEBAR_KEY = "uvendedor.sidebarExpanded";

function AppLayout() {
  const { slug } = useParams({ from: "/app/$slug" });
  const { session, loading, memberships, currentCompanyId, switchCompany, signOut, profile, user, refresh } = useAuth();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [sidebarReady, setSidebarReady] = useState(false);
  const sidebarExpanded = expanded || mobileOpen;

  useEffect(() => {
    setExpanded(window.localStorage.getItem(SIDEBAR_KEY) !== "0");
    setSidebarReady(true);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [mobileOpen]);
  const avatarFileRef = useRef<HTMLInputElement>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [storeMenuOpen, setStoreMenuOpen] = useState(false);
  const [qrCodeOpen, setQrCodeOpen] = useState(false);

  useEffect(() => {
    if (sidebarReady) {
      window.localStorage.setItem(SIDEBAR_KEY, expanded ? "1" : "0");
    }
  }, [expanded, sidebarReady]);

  const membership = memberships.find((m) => m.company?.slug === slug);

  useEffect(() => {
    if (membership && membership.company_id !== currentCompanyId) {
      switchCompany(membership.company_id);
    }
  }, [membership, currentCompanyId, switchCompany]);

  if (loading) return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Carregando...</div>;
  if (!session) {
    if (isLoggingOut()) return null;
    return <Navigate to="/auth" search={{ redirect: pathname }} replace />;
  }
  if (memberships.length === 0) return <Navigate to="/onboarding" replace />;
  if (!membership) return <Navigate to="/select-company" replace />;
  if (membership.company_id !== currentCompanyId) {
    return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Carregando empresa...</div>;
  }

  const company = membership.company!;
  if (company.access_blocked && profile?.role !== "admin") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
        <h1 className="text-xl font-semibold">Acesso suspenso</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          O acesso de <strong>{company.name}</strong> está temporariamente bloqueado. Entre em contato com o suporte para reativar.
        </p>
      </div>
    );
  }
  const isOwner = membership.role === "OWNER";
  const initials = (profile?.name ?? profile?.email ?? "?").split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const googlePicture = (meta.avatar_url as string | undefined) ?? (meta.picture as string | undefined) ?? null;
  const avatarUrl = profile?.avatar_url ?? googlePicture ?? null;
  const isGoogleUser =
    (user?.app_metadata as { provider?: string; providers?: string[] } | undefined)?.provider === "google" ||
    ((user?.app_metadata as { providers?: string[] } | undefined)?.providers ?? []).includes("google") ||
    user?.identities?.some((i) => i.provider === "google") === true;

  const greeting = (() => {
    const h = new Date().getHours();
    if (h < 12) return "Bom dia";
    if (h < 18) return "Boa tarde";
    return "Boa noite";
  })();
  const firstName = profile?.name?.split(" ")[0] ?? "";

  const onPickAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !profile) return;
    if (!/^image\//.test(file.type)) { toast.error("Selecione uma imagem"); return; }
    setAvatarBusy(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error);
        reader.onload = () => {
          const img = new Image();
          img.onerror = () => reject(new Error("Imagem inválida"));
          img.onload = () => {
            const max = 256;
            const scale = Math.min(1, max / Math.max(img.width, img.height));
            const w = Math.round(img.width * scale);
            const h = Math.round(img.height * scale);
            const canvas = document.createElement("canvas");
            canvas.width = w; canvas.height = h;
            const ctx = canvas.getContext("2d");
            if (!ctx) return reject(new Error("Canvas indisponível"));
            ctx.drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL("image/jpeg", 0.85));
          };
          img.src = reader.result as string;
        };
        reader.readAsDataURL(file);
      });
      const { error } = await supabase.from("profiles").update({ avatar_url: dataUrl }).eq("id", profile.id);
      if (error) throw error;
      await refresh();
      toast.success("Foto atualizada");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao atualizar foto");
    } finally {
      setAvatarBusy(false);
    }
  };

  const navItems: Array<{
    to: string;
    label: string;
    icon: typeof Search;
    children?: Array<{ to: string; label: string; icon: typeof Search }>;
  }> = [
    { to: "/app/$slug/dashboard", label: "Buscar", icon: Search },
    { to: "/app/$slug/orders", label: "Vendas", icon: FileText, children: [
      { to: "/app/$slug/customers", label: "Clientes", icon: UserSquare2 },
    ] },
    { to: "/app/$slug/produtos", label: "Produtos", icon: Package, children: [
      ...(isOwner ? [{ to: "/app/$slug/suppliers", label: "Fornecedores", icon: Truck }] : []),
    ] },
    ...(isOwner ? [
      { to: "/app/$slug/team", label: "Usuários", icon: Users },
      { to: "/app/$slug/finance", label: "Financeiro", icon: Wallet },
    ] : []),
  ];

  const extraItems = [
    ...(profile?.role === "admin" ? [{ to: "/admin", label: "Admin", icon: Shield, params: {} as Record<string, string> }] : []),
  ];


  const sidebarWidth = expanded ? "w-60" : "w-60 md:w-20";
  const mainPad = expanded ? "md:pl-60" : "md:pl-20";

  const storeUrl = `${typeof window !== "undefined" ? window.location.origin : ""}/store/${slug}`;

  return (
    <TooltipProvider>
      <div className="flex min-h-screen bg-background">
        {/* Sidebar */}
        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-30 flex flex-col bg-sidebar text-sidebar-foreground py-5 transition-[width,transform] duration-200 motion-reduce:transition-none md:translate-x-0",
            sidebarWidth,
            mobileOpen ? "translate-x-0" : "-translate-x-full",
          )}
          aria-label="Navegação principal"
        >
          <div className={cn("flex shrink-0 items-center px-4", sidebarExpanded ? "justify-between" : "justify-center px-0")}>
            {sidebarExpanded ? (
              <>
                <Link to="/app/$slug/dashboard" params={{ slug }} className="flex items-center gap-2 min-w-0">
                  <img src={logoAsset.url} alt="Uvendedor" className="h-10 w-10 shrink-0 rounded-lg bg-background p-1 object-contain" />
                  <span className="truncate text-base font-semibold">uVendedor</span>
                </Link>
                <Tooltip delayDuration={150}>
                  <TooltipTrigger asChild>
                    <Button variant="ghost"
                      onClick={() => mobileOpen ? setMobileOpen(false) : setExpanded(false)}
                      aria-label="Fechar barra lateral"
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-md p-0 text-sidebar-foreground/85 transition hover:bg-sidebar-accent hover:text-sidebar-foreground"
                    >
                      <PanelLeftClose className="h-5 w-5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="right">Fechar barra lateral</TooltipContent>
                </Tooltip>
              </>
            ) : (
              <Tooltip delayDuration={150}>
                <TooltipTrigger asChild>
                  <Button variant="ghost"
                    onClick={() => setExpanded(true)}
                    aria-label="Abrir barra lateral"
                    className="group relative grid h-10 w-10 shrink-0 place-items-center rounded-lg p-0 transition hover:bg-sidebar-accent"
                  >
                    <img src={logoAsset.url} alt="Uvendedor" className="h-10 w-10 object-contain transition group-hover:opacity-0" />
                    <PanelLeftOpen className="absolute h-5 w-5 text-sidebar-foreground/85 opacity-0 transition group-hover:opacity-100" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="right">Abrir barra lateral</TooltipContent>
              </Tooltip>
            )}
          </div>

          <nav className={cn("mt-7 min-h-0 flex flex-1 flex-col gap-1.5 overflow-y-auto overflow-x-hidden pb-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", sidebarExpanded ? "pl-3" : "px-3")}>
            {navItems.map(({ to, label, icon, children }) => {
              const active = pathname.startsWith(to.replace("$slug", slug));
              const childActive = children?.some((c) => pathname.startsWith(c.to.replace("$slug", slug)));
              return (
                <div key={to}>
                  <CrmNavRow expanded={sidebarExpanded} onNavigate={() => setMobileOpen(false)} icon={icon} label={label} active={active || childActive} href={to} params={{ slug }} />
                  {children && sidebarExpanded && (
                    <div className="ml-6 mt-1 flex flex-col gap-1 border-l border-sidebar-border pl-2">
                      {children.map((c) => {
                        const cActive = pathname.startsWith(c.to.replace("$slug", slug));
                        return (
                          <CrmNavRow expanded={sidebarExpanded} onNavigate={() => setMobileOpen(false)} key={c.to} icon={c.icon} label={c.label} active={cActive} href={c.to} params={{ slug }} />
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
            {extraItems.length > 0 && <div className="my-3 mr-4 h-px bg-sidebar-border" />}
            {extraItems.map(({ to, label, icon, params }) => (
              <CrmNavRow expanded={sidebarExpanded} onNavigate={() => setMobileOpen(false)} key={to} icon={icon} label={label} href={to} params={params} active={pathname.startsWith(to.replace("$slug", slug))} />
            ))}
          </nav>

          <div className={cn("flex shrink-0 flex-col gap-1 border-t border-sidebar-border pt-4", sidebarExpanded ? "mx-4" : "mx-3")}>
            <input
              ref={avatarFileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={onPickAvatar}
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                {sidebarExpanded ? (
                  <Button variant="ghost" className="flex h-auto w-full justify-start items-center gap-2.5 rounded-lg px-0 py-2 text-left transition hover:bg-sidebar-accent">
                    <Avatar className="h-9 w-9 shrink-0">
                      {avatarUrl && <AvatarImage src={avatarUrl} alt={profile?.name ?? "Usuário"} />}
                      <AvatarFallback className="bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground">{initials}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium leading-tight text-sidebar-foreground">{profile?.name ?? "Usuário"}</p>
                      <p className="truncate text-xs leading-tight text-sidebar-foreground/85">{isOwner ? "Gestor" : "Vendedor"}</p>
                      <p className="truncate text-xs leading-tight text-sidebar-foreground/85">{company.name}</p>
                    </div>
                    <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-sidebar-foreground/85" />
                  </Button>
                ) : (
                  <Button variant="ghost" aria-label="Conta" className="flex h-auto w-full justify-center px-0 py-2 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                    <Avatar className="h-9 w-9 shrink-0">
                      {avatarUrl && <AvatarImage src={avatarUrl} alt={profile?.name ?? "Usuário"} />}
                      <AvatarFallback className="bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground">{initials}</AvatarFallback>
                    </Avatar>
                  </Button>
                )}
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" sideOffset={8} collisionPadding={8} className="w-[calc(100vw-1rem)] max-w-xs sm:w-64 max-h-[80vh] overflow-y-auto">
                <div className="flex items-center gap-2.5 px-2 py-2">
                  <Avatar className="h-10 w-10 shrink-0">
                    {avatarUrl && <AvatarImage src={avatarUrl} alt={profile?.name ?? "Usuário"} />}
                    <AvatarFallback className="bg-primary/10 text-sm font-semibold text-primary">{initials}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium leading-tight">{profile?.name ?? "Usuário"}</p>
                    <p className="truncate text-xs leading-tight text-muted-foreground">{profile?.email}</p>
                  </div>
                </div>
                {!isGoogleUser && (
                  <DropdownMenuItem
                    onSelect={(e) => { e.preventDefault(); avatarFileRef.current?.click(); }}
                    disabled={avatarBusy}
                  >
                    <ImagePlus className="mr-2 h-4 w-4" />
                    {avatarBusy ? "Enviando..." : avatarUrl ? "Alterar foto" : "Adicionar foto"}
                  </DropdownMenuItem>
                )}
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
                  <Users className="mr-2 h-4 w-4" /> Adicionar contas
                </DropdownMenuItem>
                <DropdownMenuSeparator />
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
                <DropdownMenuItem onClick={() => performLogout()}>
                  <LogOut className="mr-2 h-4 w-4" /> Sair
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </aside>

        {/* Backdrop mobile */}
        {mobileOpen && (
          <div className="fixed inset-0 z-20 bg-foreground/30 md:hidden" onClick={() => setMobileOpen(false)} aria-hidden />
        )}

        {/* Content */}
        <div className={cn("flex min-w-0 flex-1 flex-col transition-[padding] duration-200", mainPad)}>
          {/* Header */}
          <header className="sticky top-0 z-10 flex h-16 items-center justify-between gap-3 border-b border-border bg-background px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <Button
                variant="ghost"
                size="icon"
                aria-expanded={mobileOpen}
                className="text-muted-foreground md:hidden"
                onClick={() => setMobileOpen(true)}
                aria-label="Abrir menu"
              >
                <Menu className="h-5 w-5" />
              </Button>
              <span className="text-sm font-medium text-foreground">
                {greeting}, <span className="font-semibold">{firstName}</span>
              </span>
            </div>
            <div className="flex items-center gap-1">
              <DropdownMenu open={storeMenuOpen} onOpenChange={setStoreMenuOpen}>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Loja virtual"
                    className="flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-foreground"
                  >
                    <Store className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem
                    onClick={() => setStoreMenuOpen(false)}
                    asChild
                  >
                    <a
                      href={`/store/${slug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex cursor-pointer items-center gap-2"
                    >
                      <ExternalLink className="h-4 w-4 text-muted-foreground" />
                      Ver loja
                    </a>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      setStoreMenuOpen(false);
                      void navigator.clipboard.writeText(storeUrl).then(() => toast.success("Link copiado!"));
                    }}
                    className="flex cursor-pointer items-center gap-2"
                  >
                    <Link2 className="h-4 w-4 text-muted-foreground" />
                    Copiar link
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => { setStoreMenuOpen(false); setQrCodeOpen(true); }}
                    className="flex cursor-pointer items-center gap-2"
                  >
                    <QrCode className="h-4 w-4 text-muted-foreground" />
                    QR Code
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild onSelect={() => setStoreMenuOpen(false)}>
                    <Link to="/app/$slug/storefront" params={{ slug }} className="flex cursor-pointer items-center gap-2">
                      <Settings className="h-4 w-4 text-muted-foreground" />
                      Personalizar loja
                    </Link>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <BirthdayBell companyId={currentCompanyId} />
            </div>
          </header>

          <main className="min-w-0 flex-1">
            <Outlet />
          </main>
        </div>
      </div>

      {/* QR Code Dialog */}
      <Dialog open={qrCodeOpen} onOpenChange={setQrCodeOpen}>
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
                id="qrcode-download"
                src={`https://api.qrserver.com/v1/create-qr-code/?size=512x512&data=${encodeURIComponent(storeUrl)}&format=png&bgcolor=ffffff&color=000000`}
                alt="QR Code da loja virtual"
                className="h-44 w-44"
              />
            </div>
            <p className="text-center text-sm text-muted-foreground">
              Escaneie para acessar a loja virtual
            </p>
            <div className="w-full rounded-xl bg-muted/50 px-4 py-2 text-center">
              <p className="truncate text-xs font-mono text-muted-foreground">{storeUrl}</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={() => {
                const img = document.getElementById("qrcode-download") as HTMLImageElement | null;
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
    </TooltipProvider>
  );
}
