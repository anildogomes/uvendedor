import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Building2,
  Users,
  TrendingUp,
  Store,
  Search,
  ExternalLink,
  Trash2,
  Ban,
  CheckCircle2,
  LogOut,
  Shield,
  Pencil,
  UserX,
  UserCheck,
  LayoutDashboard,
  ChevronsUpDown,
  Menu,
  Plus,
  Building2 as Building2Icon,
} from "lucide-react";
import { BarChart3, CalendarPlus, FileText, LayoutGrid, Package, Wallet } from "lucide-react";
import { ProtectedRoute } from "@/components/protected-route";
import { useAuth } from "@/hooks/use-auth";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import logoAsset from "@/assets/logo.png.asset.json";
import AdminStorageMonitor from "@/components/admin-storage-monitor";
import AdminCompanyUsage from "@/components/admin-company-usage";
import AdminRevendaBusca from "@/components/admin-revenda-busca";
import { useServerFn } from "@tanstack/react-start";
import { listSubscribers, updateSubscriber, deleteSubscriber, PLANS } from "@/lib/subscribers.functions";
import {
  listClientAccounts, updateClientAccount, deleteClientAccount, setAccountSuspension,
  ACCOUNT_ROLES, MEMBERSHIP_ROLES, MEMBERSHIP_STATUSES,
  type AccountRow, type AdminCompany,
} from "@/lib/admin-accounts.functions";

const PLAN_LABELS: Record<(typeof PLANS)[number], string> = {
  free: "Free", premium: "Premium", special: "Special", vip: "Vip", supreme: "Supreme", vitalicio: "Vitalício",
};

const ROLE_LABELS: Record<string, string> = {
  admin: "Administrador",
  owner: "Gestor",
  seller: "Vendedor",
};

const MEMBERSHIP_ROLE_LABELS: Record<string, string> = {
  OWNER: "Gestor",
  SELLER: "Vendedor",
};

const MEMBERSHIP_STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Ativo",
  INVITED: "Convite pendente",
};

// Títulos das cópias das telas do CRM das distribuidoras usadas na aba Revenda.
const REVENDA_TITULOS: Record<string, string> = {
  buscar: "Buscar",
  vendas: "Vendas",
  produtos: "Produtos",
  financeiro: "Financeiro",
  analytics: "Analytics",
  orcamento: "Criar orçamento",
  "novo-produto": "Criar produto",
  clientes: "Criar cliente",
  agendamentos: "Novo agendamento",
  personalizar: "Personalizar loja",
};


export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Admin SaaS — Uvendedor" }] }),
  component: () => (
    <ProtectedRoute roles={["admin"]}>
      <AdminPage />
    </ProtectedRoute>
  ),
});

interface Company {
  id: string;
  name: string;
  slug: string;
  whatsapp_number: string | null;
  created_at: string;
  plan: string;
  access_blocked: boolean;
}
interface Membership {
  id: string;
  company_id: string;
  role: string;
  status: string;
}

function AdminPage() {
  const { profile, signOut } = useAuth();
  const [section, setSection] = useState<"visao-geral" | "revenda">("visao-geral");
  const [mobileOpen, setMobileOpen] = useState(false);
  const sidebarExpanded = true;
  const initials = (profile?.name ?? profile?.email ?? "?")
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const avatarUrl = profile?.avatar_url ?? null;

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
  const [companies, setCompanies] = useState<Company[]>([]);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [accountQuery, setAccountQuery] = useState("");

  const listFn = useServerFn(listSubscribers);
  const updateFn = useServerFn(updateSubscriber);
  const deleteFn = useServerFn(deleteSubscriber);

  const accountsFn = useServerFn(listClientAccounts);
  const updateAccountFn = useServerFn(updateClientAccount);
  const deleteAccountFn = useServerFn(deleteClientAccount);
  const suspensionFn = useServerFn(setAccountSuspension);

  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [adminCompanies, setAdminCompanies] = useState<AdminCompany[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(true);

  const [toDelete, setToDelete] = useState<Company | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const [editing, setEditing] = useState<AccountRow | null>(null);
  const [accountToDelete, setAccountToDelete] = useState<AccountRow | null>(null);
  const [accountConfirmText, setAccountConfirmText] = useState("");
  const [savingAccount, setSavingAccount] = useState(false);

  const loadAccounts = () => {
    setAccountsLoading(true);
    accountsFn()
      .then((r) => {
        setAccounts(r.accounts as AccountRow[]);
        setAdminCompanies(r.companies as AdminCompany[]);
      })
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Erro ao carregar contas"))
      .finally(() => setAccountsLoading(false));
  };

  useEffect(() => {
    listFn()
      .then((r) => {
        setCompanies(r.companies as Company[]);
        setMemberships(r.memberships as Membership[]);
      })
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Erro ao carregar assinantes"))
      .finally(() => setLoading(false));
    loadAccounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listFn, accountsFn]);

  const patchCompany = async (c: Company, patch: { plan?: (typeof PLANS)[number]; accessBlocked?: boolean }) => {
    setBusyId(c.id);
    try {
      await updateFn({ data: { companyId: c.id, ...patch } });
      setCompanies((list) => list.map((x) => x.id === c.id ? {
        ...x,
        plan: patch.plan ?? x.plan,
        access_blocked: patch.accessBlocked ?? x.access_blocked,
      } : x));
      toast.success(patch.plan ? "Plano atualizado" : patch.accessBlocked ? "Acesso bloqueado" : "Acesso ativado");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao atualizar");
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    const c = toDelete;
    setBusyId(c.id);
    try {
      await deleteFn({ data: { companyId: c.id } });
      setCompanies((list) => list.filter((x) => x.id !== c.id));
      setMemberships((list) => list.filter((m) => m.company_id !== c.id));
      toast.success(`${c.name} excluída definitivamente`);
      loadAccounts();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao excluir");
    } finally {
      setBusyId(null);
      setToDelete(null);
      setConfirmText("");
    }
  };

  const stats = useMemo(() => {
    const now = Date.now();
    const thirtyDays = 1000 * 60 * 60 * 24 * 30;
    const newCompanies = companies.filter((c) => now - new Date(c.created_at).getTime() < thirtyDays).length;
    const newAccounts = accounts.filter((a) => a.created_at && now - new Date(a.created_at).getTime() < thirtyDays).length;
    return {
      total: companies.length,
      users: memberships.length,
      sellers: memberships.filter((m) => m.role === "SELLER").length,
      newCompanies,
      accounts: accounts.length,
      activeAccounts: accounts.filter((a) => a.membership_status === "ACTIVE" && !a.banned).length,
      suspended: accounts.filter((a) => a.banned).length,
      newAccounts,
    };
  }, [companies, memberships, accounts]);

  const usersByCompany = useMemo(() => {
    const m = new Map<string, number>();
    memberships.forEach((x) => m.set(x.company_id, (m.get(x.company_id) ?? 0) + 1));
    return m;
  }, [memberships]);

  const filtered = useMemo(() => {
    if (!query.trim()) return companies;
    const q = query.toLowerCase();
    return companies.filter(
      (c) => c.name.toLowerCase().includes(q) || c.slug.toLowerCase().includes(q),
    );
  }, [companies, query]);

  // Distribuidora em foco: usada pelos atalhos da aba Revenda (Meu site,
  // Criar, Navegar e Buscar) que replicam os botões do CRM das distribuidoras.
  const revendaEmpresas = useMemo(
    () =>
      (adminCompanies.length > 0 ? adminCompanies : companies).map((empresa) => ({
        id: empresa.id,
        name: empresa.name,
        slug: empresa.slug,
      })),
    [adminCompanies, companies],
  );
  const [revendaCompanyId, setRevendaCompanyId] = useState<string | null>(null);
  const revendaEmpresa = useMemo(
    () => revendaEmpresas.find((empresa) => empresa.id === revendaCompanyId) ?? revendaEmpresas[0] ?? null,
    [revendaEmpresas, revendaCompanyId],
  );
  const revendaSlug = revendaEmpresa?.slug ?? null;

  // Aba Revenda: cada botão do cabeçalho abre, dentro do próprio gerenciador,
  // uma cópia da tela equivalente do CRM das distribuidoras.
  const [revendaView, setRevendaView] = useState<
    "buscar" | "vendas" | "produtos" | "financeiro" | "analytics" | "orcamento" |
    "novo-produto" | "clientes" | "agendamentos" | "personalizar"
  >("buscar");

  const revendaPaths: Record<typeof revendaView, string> = {
    buscar: "/dashboard",
    vendas: "/orders",
    produtos: "/produtos",
    financeiro: "/finance",
    analytics: "/analytics",
    orcamento: "/orders/new",
    "novo-produto": "/produtos/cadastrar",
    clientes: "/customers",
    agendamentos: "/atendimentos",
    personalizar: "/storefront",
  };

  // Abre a mesma tela do CRM das distribuidoras (cópia fiel) em nova aba.
  const openCrm = (path: string) => {
    if (!revendaSlug) {
      toast.info("Nenhuma distribuidora disponível para abrir.");
      return;
    }
    window.open(`/app/${revendaSlug}${path}`, "_blank", "noopener,noreferrer");
  };

  const filteredAccounts = useMemo(() => {
    if (!accountQuery.trim()) return accounts;
    const q = accountQuery.toLowerCase();
    return accounts.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        (a.company_name ?? "").toLowerCase().includes(q),
    );
  }, [accounts, accountQuery]);

  const toggleSuspension = async (account: AccountRow) => {
    setBusyId(account.id);
    try {
      await suspensionFn({ data: { userId: account.id, suspended: !account.banned } });
      toast.success(account.banned ? "Conta reativada" : "Conta suspensa");
      loadAccounts();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao alterar o status da conta");
    } finally {
      setBusyId(null);
    }
  };

  const confirmAccountDelete = async () => {
    if (!accountToDelete) return;
    setSavingAccount(true);
    try {
      await deleteAccountFn({ data: { userId: accountToDelete.id } });
      toast.success(`Conta de ${accountToDelete.name} excluída`);
      setAccountToDelete(null);
      setAccountConfirmText("");
      loadAccounts();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao excluir a conta");
    } finally {
      setSavingAccount(false);
    }
  };

  return (
    <TooltipProvider>
    <div className="flex min-h-screen bg-muted/30">
      {/* Barra lateral — mesmo padrão do CRM das distribuidoras */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-60 flex-col bg-sidebar py-5 text-sidebar-foreground transition-transform duration-200 motion-reduce:transition-none md:hidden",
          mobileOpen ? "translate-x-0 shadow-xl" : "-translate-x-full",
        )}
        aria-label="Navegação principal"
      >
        <div className={cn("flex shrink-0 items-center px-4", sidebarExpanded ? "justify-between" : "justify-center px-0")}>
          <Link to="/admin" className="flex min-w-0 items-center gap-2">
            <img src={logoAsset.url} alt="Uvendedor" className="h-10 w-10 shrink-0 rounded-lg bg-background p-1 object-contain" />
            <span className="truncate text-base font-semibold">uVendedor</span>
          </Link>
        </div>

        <nav className={cn("mt-7 min-h-0 flex flex-1 flex-col gap-1.5 overflow-y-auto overflow-x-hidden pb-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", sidebarExpanded ? "pl-3" : "px-3")}>
          <AdminNavRow expanded={sidebarExpanded} icon={LayoutDashboard} label="Visão Geral" active={section === "visao-geral"}
            onSelect={() => { setSection("visao-geral"); setMobileOpen(false); }} />
          <AdminNavRow expanded={sidebarExpanded} icon={Store} label="Revenda" active={section === "revenda"}
            onSelect={() => { setSection("revenda"); setMobileOpen(false); }} />
        </nav>

        <div className={cn("flex shrink-0 flex-col gap-1 border-t border-sidebar-border pt-4", sidebarExpanded ? "mx-4" : "mx-3")}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              {sidebarExpanded ? (
                <Button variant="ghost" className="flex h-auto w-full items-center justify-start gap-2.5 rounded-lg px-0 py-2 text-left transition hover:bg-sidebar-accent">
                  <Avatar className="h-9 w-9 shrink-0">
                    {avatarUrl && <AvatarImage src={avatarUrl} alt={profile?.name ?? "Gestor do SaaS"} />}
                    <AvatarFallback className="bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground">{initials}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium leading-tight text-sidebar-foreground">{profile?.name ?? "Gestor do SaaS"}</p>
                    <p className="truncate text-xs leading-tight text-sidebar-foreground/85">Gestor do SaaS</p>
                  </div>
                  <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-sidebar-foreground/85" />
                </Button>
              ) : (
                <Button variant="ghost" aria-label="Conta" className="flex h-auto w-full justify-center px-0 py-2 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                  <Avatar className="h-9 w-9 shrink-0">
                    {avatarUrl && <AvatarImage src={avatarUrl} alt={profile?.name ?? "Gestor do SaaS"} />}
                    <AvatarFallback className="bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground">{initials}</AvatarFallback>
                  </Avatar>
                </Button>
              )}
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" sideOffset={8} collisionPadding={8} className="max-h-[80vh] w-[calc(100vw-1rem)] max-w-xs overflow-y-auto sm:w-64">
              <div className="flex items-center gap-2.5 px-2 py-2">
                <Avatar className="h-10 w-10 shrink-0">
                  {avatarUrl && <AvatarImage src={avatarUrl} alt={profile?.name ?? "Gestor do SaaS"} />}
                  <AvatarFallback className="bg-primary/10 text-sm font-semibold text-primary">{initials}</AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium leading-tight">{profile?.name ?? "Gestor do SaaS"}</p>
                  <p className="truncate text-xs leading-tight text-muted-foreground">{profile?.email}</p>
                </div>
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Shield className="h-3.5 w-3.5" /> Gestor do SaaS
              </DropdownMenuLabel>
              <DropdownMenuItem onClick={signOut}>
                <LogOut className="mr-2 h-4 w-4" /> Sair
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-30 bg-foreground/30 md:hidden" onClick={() => setMobileOpen(false)} aria-hidden />
      )}

      <div className="flex min-w-0 max-w-full flex-1 flex-col overflow-x-clip">
      {/* Cabeçalho do modo PC: logo, pilular GESTÃO/REVENDA e avatar de login */}
      <header className="sticky top-0 z-20 hidden border-b bg-background/80 backdrop-blur md:block">
        <div className="mx-auto flex w-full max-w-7xl items-center gap-4 px-6 py-3">
          <Link to="/admin" className="flex min-w-0 items-center gap-2">
            <img src={logoAsset.url} alt="Uvendedor" className="h-10 w-10 shrink-0 rounded-lg bg-background p-1 object-contain" />
            <span className="truncate text-base font-semibold">uVendedor</span>
          </Link>

          <div className="flex flex-1" />

          <div className="flex shrink-0 items-center gap-3">
            {section === "revenda" && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="order-4 h-9 shrink-0 gap-2 rounded-full px-4 font-medium shadow-sm"
                    aria-label="Abrir menu do Meu Site"
                    title="Abrir menu do Meu Site"
                  >
                    <Store className="h-4 w-4" />
                    Meu site
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" sideOffset={8} className="w-56">
                  <DropdownMenuLabel>Meu Site</DropdownMenuLabel>
                  <DropdownMenuItem
                    onSelect={() => {
                      if (!revendaEmpresa) {
                        toast.info("Nenhuma loja disponível para abrir.");
                        return;
                      }
                      window.open(`/store/${revendaEmpresa.slug}`, "_blank", "noopener,noreferrer");
                    }}
                    className="flex items-center gap-2"
                  >
                    <ExternalLink className="h-4 w-4" /> Abrir link
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => setRevendaView("personalizar")}
                    className="flex items-center gap-2"
                  >
                    <Store className="h-4 w-4" /> Personalizar loja
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            {section === "revenda" && revendaSlug && (
              <>
                {/* Criar — mesmo menu e acessos do CRM das distribuidoras */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="order-3 h-9 shrink-0 gap-2 rounded-full border border-border bg-background px-4 font-medium shadow-sm hover:bg-muted"
                      aria-label="Criar"
                      title="Criar"
                    >
                      <Plus className="h-4 w-4" /> Criar
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" sideOffset={8} className="w-64 rounded-xl p-2 shadow-lg">
                    <DropdownMenuLabel className="px-2 pb-2 pt-1 text-xs text-muted-foreground">Criar</DropdownMenuLabel>
                    <DropdownMenuItem asChild className="rounded-lg py-2.5">
                      <button type="button" onClick={() => setRevendaView("orcamento")} className="flex w-full items-center gap-3">
                        <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-primary"><FileText className="h-4 w-4" /></span>
                        <span className="font-medium">Criar orçamento</span>
                      </button>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="rounded-lg py-2.5">
                      <button type="button" onClick={() => setRevendaView("novo-produto")} className="flex w-full items-center gap-3">
                        <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-primary"><Package className="h-4 w-4" /></span>
                        <span className="font-medium">Criar produto</span>
                      </button>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="rounded-lg py-2.5">
                      <button type="button" onClick={() => setRevendaView("clientes")} className="flex w-full items-center gap-3">
                        <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-primary"><Users className="h-4 w-4" /></span>
                        <span className="font-medium">Criar cliente</span>
                      </button>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="rounded-lg py-2.5">
                      <button type="button" onClick={() => setRevendaView("agendamentos")} className="flex w-full items-center gap-3">
                        <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-primary"><CalendarPlus className="h-4 w-4" /></span>
                        <span className="font-medium">Novo agendamento</span>
                      </button>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild className="rounded-lg py-2.5">
                      <Link to="/portal/cadastro" className="flex items-center gap-3">
                        <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-primary"><Building2Icon className="h-4 w-4" /></span>
                        <span className="font-medium">Nova empresa assinante</span>
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="rounded-lg py-2.5">
                      <Link to="/login" search={{ mode: "signup" }} className="flex items-center gap-3">
                        <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-primary"><Users className="h-4 w-4" /></span>
                        <span className="font-medium">Nova conta de cliente</span>
                      </Link>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

                {/* Navegar — mesmo menu e acessos do CRM das distribuidoras */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="order-2 h-9 shrink-0 gap-2 rounded-full border border-border bg-background px-4 font-medium shadow-sm hover:bg-muted"
                      aria-label="Navegar"
                      title="Navegar"
                    >
                      <LayoutGrid className="h-4 w-4" /> Navegar
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" sideOffset={8} className="w-60">
                    <DropdownMenuLabel>Acesso rápido</DropdownMenuLabel>
                    <DropdownMenuItem asChild>
                      <button type="button" onClick={() => setRevendaView("vendas")} className="flex w-full items-center gap-2"><FileText className="h-4 w-4" /> Vendas</button>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <button type="button" onClick={() => setRevendaView("produtos")} className="flex w-full items-center gap-2"><Package className="h-4 w-4" /> Produtos</button>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <button type="button" onClick={() => setRevendaView("financeiro")} className="flex w-full items-center gap-2"><Wallet className="h-4 w-4" /> Financeiro</button>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <button type="button" onClick={() => setRevendaView("analytics")} className="flex w-full items-center gap-2"><BarChart3 className="h-4 w-4" /> Analytics</button>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

              </>
            )}

            {/* Buscar — fixado no cabecalho e indicado quando a aba Revenda esta na busca */}
            {section === "revenda" && (
              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "order-1 h-9 shrink-0 gap-2 rounded-full border px-4 font-medium shadow-sm",
                  revendaView === "buscar"
                    ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground"
                    : "border-border bg-background hover:bg-muted",
                )}
                aria-label="Buscar"
                title="Buscar"
                aria-current={revendaView === "buscar" ? "page" : undefined}
                aria-pressed={revendaView === "buscar"}
                onClick={() => {
                  setRevendaView("buscar");
                  setSection("revenda");
                }}
              >
                <Search className="h-4 w-4" /> Buscar
              </Button>
            )}

            <div
              role="tablist"
              aria-label="Escolha do módulo"
              className="order-5 inline-flex items-center gap-1 rounded-full border bg-card p-1 shadow-sm"
            >
              <button
                type="button"
                role="tab"
                aria-selected={section === "visao-geral"}
                onClick={() => setSection("visao-geral")}
                className={cn(
                  "rounded-full px-5 py-1.5 text-xs font-semibold uppercase tracking-wider transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  section === "visao-geral"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                Gestão
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={section === "revenda"}
                onClick={() => setSection("revenda")}
                className={cn(
                  "rounded-full px-5 py-1.5 text-xs font-semibold uppercase tracking-wider transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  section === "revenda"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                Revenda
              </button>
            </div>

          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="order-6 h-auto shrink-0 gap-2.5 rounded-lg px-2 py-1.5 text-left transition hover:bg-accent">
                <Avatar className="h-9 w-9 shrink-0">
                  {avatarUrl && <AvatarImage src={avatarUrl} alt={profile?.name ?? "Gestor do SaaS"} />}
                  <AvatarFallback className="bg-primary/10 text-xs font-semibold text-primary">{initials}</AvatarFallback>
                </Avatar>
                <div className="hidden min-w-0 lg:block">
                  <p className="truncate text-sm font-medium leading-tight">{profile?.name ?? "Gestor do SaaS"}</p>
                  <p className="truncate text-xs leading-tight text-muted-foreground">Gestor do SaaS</p>
                </div>
                <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={8} className="w-64">
              <div className="flex items-center gap-2.5 px-2 py-2">
                <Avatar className="h-10 w-10 shrink-0">
                  {avatarUrl && <AvatarImage src={avatarUrl} alt={profile?.name ?? "Gestor do SaaS"} />}
                  <AvatarFallback className="bg-primary/10 text-sm font-semibold text-primary">{initials}</AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium leading-tight">{profile?.name ?? "Gestor do SaaS"}</p>
                  <p className="truncate text-xs leading-tight text-muted-foreground">{profile?.email}</p>
                </div>
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Shield className="h-3.5 w-3.5" /> Gestor do SaaS
              </DropdownMenuLabel>
              <DropdownMenuItem onClick={signOut}>
                <LogOut className="mr-2 h-4 w-4" /> Sair
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <header className="sticky top-0 z-20 border-b bg-background/80 backdrop-blur md:hidden">
        <div className="flex items-center gap-3 px-4 py-2.5">
          <Button variant="ghost" size="sm" className="h-9 w-9 shrink-0 p-0" onClick={() => setMobileOpen(true)} aria-label="Abrir menu">
            <Menu className="h-5 w-5" />
          </Button>
          <div className="flex min-w-0 items-center gap-2">
            <img src={logoAsset.url} alt="Uvendedor" className="h-8 w-8 shrink-0 rounded-md bg-background object-contain" />
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-wider text-primary">Admin SaaS</p>
              <h1 className="truncate text-sm font-semibold leading-tight">{section === "revenda" ? "Revenda" : "Gestão"}</h1>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-8">
        {section === "revenda" ? (
          <div>
            <h2 className="text-2xl font-bold tracking-tight">Revenda</h2>
            <p className="text-sm text-muted-foreground">
              Cópia das telas do CRM das distribuidoras, com o mesmo mecanismo e acessos.
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <label className="text-sm text-muted-foreground" htmlFor="revenda-distribuidora">
                Distribuidora
              </label>
              <select
                id="revenda-distribuidora"
                value={revendaEmpresa?.id ?? ""}
                onChange={(evento) => setRevendaCompanyId(evento.target.value)}
                className="h-9 rounded-full border border-border bg-card px-4 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {revendaEmpresas.length === 0 ? (
                  <option value="">Nenhuma distribuidora</option>
                ) : null}
                {revendaEmpresas.map((empresa) => (
                  <option key={empresa.id} value={empresa.id}>
                    {empresa.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="mt-6">
              {revendaView === "buscar" ? (
                <AdminRevendaBusca
                  key={revendaEmpresa?.id ?? "todas"}
                  empresaId={revendaEmpresa?.id ?? null}
                  empresaNome={revendaEmpresa?.name ?? null}
                  onAbrirNoCrm={() => openCrm(revendaPaths.buscar)}
                />
              ) : (
                <div className="rounded-xl border bg-card p-6 shadow-sm">
                  <h3 className="text-lg font-semibold">{REVENDA_TITULOS[revendaView]}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Esta é a cópia da tela equivalente do CRM das distribuidoras
                    {revendaEmpresa ? ` (${revendaEmpresa.name})` : ""}.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-2 rounded-full"
                      onClick={() => openCrm(revendaPaths[revendaView])}
                    >
                      <ExternalLink className="h-4 w-4" /> Abrir no CRM da distribuidora
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="gap-2 rounded-full"
                      onClick={() => setRevendaView("buscar")}
                    >
                      <Search className="h-4 w-4" /> Voltar para a busca
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
        <>
        <div>
          <p className="hidden text-[11px] font-medium uppercase tracking-wider text-primary md:block">Admin SaaS</p>
          <h2 className="text-2xl font-bold tracking-tight">Visão Geral</h2>
          <p className="text-sm text-muted-foreground">
            Gerencie os clientes que possuem conta no SaaS: dados de acesso, papel, empresa vinculada e status.
          </p>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard icon={Users} label="Contas cadastradas" value={stats.accounts} hint="Clientes com conta no SaaS" />
          <StatCard icon={CheckCircle2} label="Contas ativas" value={stats.activeAccounts} hint="Com vínculo e login liberado" />
          <StatCard icon={Building2} label="Empresas assinantes" value={stats.total} hint="Distribuidoras no SaaS" />
          <StatCard icon={TrendingUp} label="Novas (30 dias)" value={stats.newAccounts + stats.newCompanies} hint="Contas e empresas recentes" accent />
        </div>

        <Tabs defaultValue="contas" className="mt-8">
          <TabsList className="flex-wrap">
            <TabsTrigger value="contas">Contas</TabsTrigger>
            <TabsTrigger value="assinantes">Empresas assinantes</TabsTrigger>
            <TabsTrigger value="monitoramento">Monitoramento</TabsTrigger>
            <TabsTrigger value="distribuidoras">Distribuidoras</TabsTrigger>
          </TabsList>

          {/* ================= CONTAS ================= */}
          <TabsContent value="contas">
            <div className="mt-4 rounded-xl border bg-card shadow-sm">
              <div className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="font-semibold">Clientes com conta</h3>
                  <p className="text-xs text-muted-foreground">
                    {filteredAccounts.length} de {accounts.length} conta(s)
                    {stats.suspended > 0 ? ` — ${stats.suspended} suspensa(s)` : ""}
                  </p>
                </div>
                <div className="relative w-full sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={accountQuery}
                    onChange={(e) => setAccountQuery(e.target.value)}
                    placeholder="Buscar por nome, e-mail ou empresa..."
                    className="pl-9"
                  />
                </div>
              </div>

              {accountsLoading ? (
                <div className="space-y-2 p-4">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="h-14 animate-pulse rounded-md bg-muted" />
                  ))}
                </div>
              ) : filteredAccounts.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                  <Users className="h-10 w-10 text-muted-foreground/50" />
                  <p className="mt-3 text-sm font-medium">Nenhuma conta encontrada</p>
                  <p className="text-xs text-muted-foreground">
                    {accountQuery ? "Tente outro termo de busca." : "Aguarde novos cadastros de clientes."}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3 font-medium">Cliente</th>
                        <th className="px-4 py-3 font-medium">Papel</th>
                        <th className="px-4 py-3 font-medium">Empresa</th>
                        <th className="px-4 py-3 font-medium">Vínculo</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium">Criada em</th>
                        <th className="px-4 py-3 text-right font-medium">Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAccounts.map((a) => {
                        const initials = (a.name || a.email || "?").split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
                        const suspended = a.banned;
                        return (
                          <tr key={a.id} className="border-t transition-colors hover:bg-muted/30">
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-3">
                                <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 text-xs font-semibold text-primary">
                                  {initials || "?"}
                                </div>
                                <div className="min-w-0">
                                  <p className="truncate font-medium">{a.name}</p>
                                  <p className="truncate text-xs text-muted-foreground">{a.email || "—"}</p>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <Badge variant={a.role === "admin" ? "default" : "secondary"}>
                                {ROLE_LABELS[a.role] ?? a.role}
                              </Badge>
                            </td>
                            <td className="px-4 py-3">
                              {a.company_name ? (
                                <div>
                                  <p className="truncate">{a.company_name}</p>
                                  {a.plan ? <p className="text-xs text-muted-foreground">Plano {PLAN_LABELS[a.plan as (typeof PLANS)[number]] ?? a.plan}</p> : null}
                                </div>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-xs text-muted-foreground">
                              {a.membership_role ? (
                                <>
                                  {MEMBERSHIP_ROLE_LABELS[a.membership_role] ?? a.membership_role}
                                  <br />
                                  {MEMBERSHIP_STATUS_LABELS[a.membership_status ?? ""] ?? a.membership_status}
                                </>
                              ) : (
                                "Sem vínculo"
                              )}
                            </td>
                            <td className="px-4 py-3">
                              {suspended ? (
                                <Badge variant="destructive">Suspensa</Badge>
                              ) : a.email_confirmed ? (
                                <Badge variant="secondary">Ativa</Badge>
                              ) : (
                                <Badge variant="outline">E-mail não confirmado</Badge>
                              )}
                            </td>
                            <td className="px-4 py-3 text-muted-foreground">
                              {a.created_at ? new Date(a.created_at).toLocaleDateString("pt-BR") : "—"}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex justify-end gap-1">
                                <Button
                                  variant="ghost" size="sm" disabled={busyId === a.id}
                                  onClick={() => setEditing(a)} title="Alterar conta"
                                >
                                  <Pencil className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="ghost" size="sm" disabled={busyId === a.id}
                                  onClick={() => void toggleSuspension(a)}
                                  title={suspended ? "Reativar acesso" : "Suspender acesso"}
                                >
                                  {suspended
                                    ? <UserCheck className="h-4 w-4 text-primary" />
                                    : <UserX className="h-4 w-4" />}
                                </Button>
                                <Button
                                  variant="ghost" size="sm" disabled={busyId === a.id}
                                  onClick={() => setAccountToDelete(a)} title="Excluir conta"
                                >
                                  <Trash2 className="h-4 w-4 text-destructive" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </TabsContent>

          {/* ================= EMPRESAS ================= */}
          <TabsContent value="assinantes">
            <div className="mt-4 rounded-xl border bg-card shadow-sm">
              <div className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="font-semibold">Assinantes</h3>
                  <p className="text-xs text-muted-foreground">{filtered.length} de {companies.length} empresa(s)</p>
                </div>
                <div className="relative w-full sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Buscar por nome ou slug..."
                    className="pl-9"
                  />
                </div>
              </div>

              {loading ? (
                <div className="space-y-2 p-4">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="h-14 animate-pulse rounded-md bg-muted" />
                  ))}
                </div>
              ) : filtered.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                  <Building2 className="h-10 w-10 text-muted-foreground/50" />
                  <p className="mt-3 text-sm font-medium">Nenhuma empresa encontrada</p>
                  <p className="text-xs text-muted-foreground">
                    {query ? "Tente outro termo de busca." : "Aguarde novos cadastros ou convide assinantes."}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3 font-medium">Empresa</th>
                        <th className="px-4 py-3 font-medium">Loja</th>
                        <th className="px-4 py-3 font-medium">WhatsApp</th>
                        <th className="px-4 py-3 font-medium">Plano</th>
                        <th className="px-4 py-3 font-medium">Acesso</th>
                        <th className="px-4 py-3 font-medium">Usuários</th>
                        <th className="px-4 py-3 font-medium">Cadastrada</th>
                        <th className="px-4 py-3 text-right font-medium">Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((c) => {
                        const count = usersByCompany.get(c.id) ?? 0;
                        const initials = c.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
                        return (
                          <tr key={c.id} className="border-t transition-colors hover:bg-muted/30">
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-3">
                                <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 text-xs font-semibold text-primary">
                                  {initials || "?"}
                                </div>
                                <div>
                                  <p className="font-medium">{c.name}</p>
                                  <p className="text-xs text-muted-foreground">/{c.slug}</p>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <Badge variant="secondary" className="font-mono text-xs">
                                uvendedor.app/{c.slug}
                              </Badge>
                            </td>
                            <td className="px-4 py-3 text-muted-foreground">{c.whatsapp_number || "—"}</td>
                            <td className="px-4 py-3">
                              <select
                                aria-label={`Plano de ${c.name}`}
                                value={c.plan}
                                disabled={busyId === c.id}
                                onChange={(e) => patchCompany(c, { plan: e.target.value as (typeof PLANS)[number] })}
                                className="h-8 rounded-md border bg-background px-2 text-xs"
                              >
                                {PLANS.map((p) => <option key={p} value={p}>{PLAN_LABELS[p]}</option>)}
                              </select>
                            </td>
                            <td className="px-4 py-3">
                              {c.access_blocked
                                ? <Badge variant="destructive">Bloqueado</Badge>
                                : <Badge variant="secondary">Ativo</Badge>}
                            </td>
                            <td className="px-4 py-3">
                              <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                                <Users className="h-3 w-3" /> {count}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-muted-foreground">
                              {new Date(c.created_at).toLocaleDateString("pt-BR")}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex justify-end gap-1">
                                <Button
                                  variant="ghost" size="sm" disabled={busyId === c.id}
                                  onClick={() => patchCompany(c, { accessBlocked: !c.access_blocked })}
                                  title={c.access_blocked ? "Ativar acesso" : "Bloquear acesso"}
                                >
                                  {c.access_blocked ? <CheckCircle2 className="h-4 w-4 text-primary" /> : <Ban className="h-4 w-4" />}
                                </Button>
                                <Link to="/store/$slug" params={{ slug: c.slug }} search={{ q: "", brand: "__all", stock: "all" }}>
                                  <Button variant="ghost" size="sm" title="Abrir loja">
                                    <ExternalLink className="h-4 w-4" />
                                  </Button>
                                </Link>
                                <Button
                                  variant="ghost" size="sm" disabled={busyId === c.id}
                                  onClick={() => setToDelete(c)} title="Excluir definitivamente"
                                >
                                  <Trash2 className="h-4 w-4 text-destructive" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </TabsContent>

          {/* ================= MONITORAMENTO ================= */}
          <TabsContent value="monitoramento">
            <AdminStorageMonitor />
          </TabsContent>

          {/* ================= DISTRIBUIDORAS ================= */}
          <TabsContent value="distribuidoras">
            <AdminCompanyUsage />
          </TabsContent>
        </Tabs>
        </>
        )}
      </main>
      </div>
      </div>

      <EditAccountDialog
        account={editing}
        companies={adminCompanies}
        onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); loadAccounts(); }}
        save={async (payload) => {
          await updateAccountFn({ data: payload });
          toast.success("Conta alterada");
        }}
      />

      <AlertDialog
        open={!!accountToDelete}
        onOpenChange={(o) => { if (!o) { setAccountToDelete(null); setAccountConfirmText(""); } }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir a conta de {accountToDelete?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              A conta de acesso e os dados vinculados (perfil, vínculos com empresas, perfil de cliente e
              solicitações de loja) serão apagados. A empresa assinante é mantida. Esta ação não pode ser desfeita.
              Digite <strong>EXCLUIR</strong> para confirmar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input value={accountConfirmText} onChange={(e) => setAccountConfirmText(e.target.value)} placeholder="EXCLUIR" />
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={accountConfirmText !== "EXCLUIR" || savingAccount}
              onClick={(e) => { e.preventDefault(); void confirmAccountDelete(); }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Excluir conta
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => { if (!o) { setToDelete(null); setConfirmText(""); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {toDelete?.name} definitivamente?</AlertDialogTitle>
            <AlertDialogDescription>
              Todos os dados da empresa (produtos, clientes, pedidos, usuários vinculados, loja) serão apagados do banco. Esta ação não pode ser desfeita. Digite <strong>EXCLUIR</strong> para confirmar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="EXCLUIR" />
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={confirmText !== "EXCLUIR" || busyId === toDelete?.id}
              onClick={(e) => { e.preventDefault(); void confirmDelete(); }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Excluir definitivamente
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TooltipProvider>
  );
}

function AdminNavRow({
  icon: Icon, label, active, expanded, onSelect,
}: {
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  label: string;
  active?: boolean;
  expanded: boolean;
  onSelect: () => void;
}) {
  const row = (
    <button
      type="button"
      onClick={onSelect}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-11 w-full items-center gap-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring motion-reduce:transition-none",
        expanded ? "rounded-l-full pl-5 pr-4" : "justify-center rounded-lg",
        active
          ? "bg-sidebar-primary text-sidebar-primary-foreground"
          : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
      )}
    >
      <Icon className="size-5 shrink-0" strokeWidth={1.8} />
      {expanded && <span className="truncate">{label}</span>}
    </button>
  );

  if (expanded) return row;
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>{row}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

type AccountPayload = {
  userId: string;
  name?: string;
  email?: string;
  role?: (typeof ACCOUNT_ROLES)[number];
  companyId?: string | null;
  membershipRole?: (typeof MEMBERSHIP_ROLES)[number];
  membershipStatus?: (typeof MEMBERSHIP_STATUSES)[number];
  plan?: (typeof PLANS)[number];
  accessBlocked?: boolean;
};

function EditAccountDialog({
  account, companies, onClose, onSaved, save,
}: {
  account: AccountRow | null;
  companies: AdminCompany[];
  onClose: () => void;
  onSaved: () => void;
  save: (payload: AccountPayload) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<(typeof ACCOUNT_ROLES)[number]>("seller");
  const [companyId, setCompanyId] = useState<string>("");
  const [membershipRole, setMembershipRole] = useState<(typeof MEMBERSHIP_ROLES)[number]>("SELLER");
  const [membershipStatus, setMembershipStatus] = useState<(typeof MEMBERSHIP_STATUSES)[number]>("ACTIVE");
  const [plan, setPlan] = useState<(typeof PLANS)[number]>("free");
  const [accessBlocked, setAccessBlocked] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!account) return;
    setName(account.name ?? "");
    setEmail(account.email ?? "");
    setRole((account.role as (typeof ACCOUNT_ROLES)[number]) ?? "seller");
    setCompanyId(account.company_id ?? account.membership_company_id ?? "");
    setMembershipRole((account.membership_role as (typeof MEMBERSHIP_ROLES)[number]) ?? "SELLER");
    setMembershipStatus((account.membership_status as (typeof MEMBERSHIP_STATUSES)[number]) ?? "ACTIVE");
    setPlan((account.plan as (typeof PLANS)[number]) ?? "free");
    setAccessBlocked(Boolean(account.access_blocked));
  }, [account]);

  const company = companies.find((c) => c.id === companyId);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account) return;
    setBusy(true);
    try {
      await save({
        userId: account.id,
        name: name.trim(),
        email: email.trim(),
        role,
        companyId: companyId || null,
        membershipRole,
        membershipStatus,
        plan: company ? plan : undefined,
        accessBlocked: company ? accessBlocked : undefined,
      });
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar a conta");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!account} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Alterar conta</DialogTitle>
          <DialogDescription>
            Ajuste os dados de acesso, o papel do cliente no SaaS e a empresa vinculada.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="acc-name">Nome</Label>
            <Input id="acc-name" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="acc-email">E-mail de acesso</Label>
            <Input id="acc-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="acc-role">Papel no SaaS</Label>
              <select
                id="acc-role"
                value={role}
                onChange={(e) => setRole(e.target.value as (typeof ACCOUNT_ROLES)[number])}
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              >
                {ACCOUNT_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="acc-company">Empresa vinculada</Label>
              <select
                id="acc-company"
                value={companyId}
                onChange={(e) => setCompanyId(e.target.value)}
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              >
                <option value="">Sem empresa</option>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="acc-mrole">Função na empresa</Label>
              <select
                id="acc-mrole"
                value={membershipRole}
                onChange={(e) => setMembershipRole(e.target.value as (typeof MEMBERSHIP_ROLES)[number])}
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                disabled={!companyId}
              >
                {MEMBERSHIP_ROLES.map((r) => <option key={r} value={r}>{MEMBERSHIP_ROLE_LABELS[r]}</option>)}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="acc-mstatus">Status do vínculo</Label>
              <select
                id="acc-mstatus"
                value={membershipStatus}
                onChange={(e) => setMembershipStatus(e.target.value as (typeof MEMBERSHIP_STATUSES)[number])}
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                disabled={!companyId}
              >
                {MEMBERSHIP_STATUSES.map((s) => <option key={s} value={s}>{MEMBERSHIP_STATUS_LABELS[s]}</option>)}
              </select>
            </div>
          </div>

          {company && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="acc-plan">Plano da empresa</Label>
                <select
                  id="acc-plan"
                  value={plan}
                  onChange={(e) => setPlan(e.target.value as (typeof PLANS)[number])}
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                >
                  {PLANS.map((p) => <option key={p} value={p}>{PLAN_LABELS[p]}</option>)}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="acc-block">Acesso da empresa</Label>
                <select
                  id="acc-block"
                  value={accessBlocked ? "blocked" : "active"}
                  onChange={(e) => setAccessBlocked(e.target.value === "blocked")}
                  className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                >
                  <option value="active">Ativo</option>
                  <option value="blocked">Bloqueado</option>
                </select>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={busy}>{busy ? "Salvando..." : "Salvar alterações"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function StatCard({
  icon: Icon, label, value, hint, accent,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string; value: number; hint: string; accent?: boolean;
}) {
  return (
    <div className={`rounded-xl border bg-card p-5 shadow-sm ${accent ? "ring-1 ring-primary/30" : ""}`}>
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
        <div className={`flex h-8 w-8 items-center justify-center rounded-md ${accent ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary"}`}>
          <Icon className="h-4 w-4" />
        </div>
      </div>
      <p className="mt-3 text-3xl font-bold tracking-tight">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}
