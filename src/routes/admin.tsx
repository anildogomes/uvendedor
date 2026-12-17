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
} from "lucide-react";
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
import AdminStorageMonitor from "@/components/admin-storage-monitor";
import AdminCompanyUsage from "@/components/admin-company-usage";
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
    <div className="min-h-screen bg-muted/30">
      <header className="sticky top-0 z-10 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wider text-primary">Admin SaaS</p>
              <h1 className="text-sm font-semibold leading-tight">Uvendedor — Gestão de Contas</h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden text-xs text-muted-foreground sm:inline">{profile?.email}</span>
            <Button variant="outline" size="sm" className="gap-1.5" onClick={signOut}>

              <LogOut className="h-4 w-4" /> Sair
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-8">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Contas dos clientes</h2>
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
      </main>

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
    </div>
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
