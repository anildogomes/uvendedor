import { createFileRoute, Link, Navigate, useParams } from "@tanstack/react-router";
import { AccessDenied } from "@/components/access-denied";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Activity, Copy, Mail, MessageCircle, Trash2, UserPlus, Users, Lock, Unlock, ShieldCheck } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";


export const Route = createFileRoute("/app/$slug/team")({
  head: () => ({ meta: [{ title: "Usuários — Uvendedor" }] }),
  component: TeamPage,
});

interface MemberRow {
  id: string;
  user_id: string;
  role: "OWNER" | "SELLER";
  status: string;
  profile: { name: string; email: string } | null;
}
interface InviteRow {
  id: string;
  email: string;
  role: "OWNER" | "SELLER";
  token: string;
  status: string;
  created_at: string;
  expires_at: string;
}

function TeamPage() {
  const { currentMembership, isOwner, loading } = useAuth();
  const { slug } = useParams({ from: "/app/$slug/team" });
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"SELLER" | "OWNER">("SELLER");
  const [listLoading, setListLoading] = useState(true);
  const [permMember, setPermMember] = useState<MemberRow | null>(null);
  const [perms, setPerms] = useState<Record<string, boolean>>({});

  const companyId = currentMembership?.company_id;

  const load = async () => {
    if (!companyId) return;
    setListLoading(true);
    const [{ data: ms }, { data: invs }] = await Promise.all([
      supabase
        .from("memberships")
        .select("id, user_id, role, status")
        .eq("company_id", companyId),
      supabase
        .from("invites")
        .select("id, email, role, token, status, created_at, expires_at")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false }),
    ]);
    const rows = (ms as { id: string; user_id: string; role: "OWNER" | "SELLER"; status: string }[]) ?? [];
    const ids = rows.map((r) => r.user_id);
    let profileMap = new Map<string, { name: string; email: string }>();
    if (ids.length) {
      const { data: profs } = await supabase.from("profiles").select("id, name, email").in("id", ids);
      profileMap = new Map((profs ?? []).map((p) => [p.id, { name: p.name, email: p.email }]));
    }
    setMembers(rows.map((r) => ({ ...r, profile: profileMap.get(r.user_id) ?? null })));
    setInvites((invs as InviteRow[]) ?? []);
    setListLoading(false);
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [companyId]);

  if (loading) return <div className="text-muted-foreground">Carregando...</div>;
  if (!isOwner) return <AccessDenied description="Apenas o gestor pode gerenciar usuários e convites." />;

  const sendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyId || !email) return;
    setBusy(true);
    const token = crypto.randomUUID().replace(/-/g, "") + Math.random().toString(36).slice(2, 10);
    const { error } = await supabase.from("invites").insert({
      email: email.toLowerCase().trim(),
      company_id: companyId,
      role,
      token,
      status: "PENDING",
    });
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Convite criado");
    setEmail("");
    await load();
  };

  const inviteUrl = (token: string) => `${window.location.origin}/invite?token=${token}`;

  const copyInviteLink = (token: string) => {
    navigator.clipboard.writeText(inviteUrl(token));
    toast.success("Link do convite copiado");
  };

  const shareWhatsApp = (token: string, email: string, inviteRole: "OWNER" | "SELLER") => {
    const company = currentMembership?.company?.name ?? "nossa empresa";
    const papel = inviteRole === "OWNER" ? "Proprietário" : "Vendedor";
    const msg = `Olá! Você foi convidado para entrar em *${company}* como ${papel} no Uvendedor.\n\nAceite o convite aqui: ${inviteUrl(token)}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank");
  };

  const shareEmail = (token: string, email: string, inviteRole: "OWNER" | "SELLER") => {
    const company = currentMembership?.company?.name ?? "nossa empresa";
    const papel = inviteRole === "OWNER" ? "Proprietário" : "Vendedor";
    const subject = `Convite para ${company} no Uvendedor`;
    const body = `Olá!\n\nVocê foi convidado para entrar em ${company} como ${papel}.\n\nAceite o convite: ${inviteUrl(token)}`;
    window.open(`mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`);
  };

  const revokeInvite = async (id: string) => {
    const { error } = await supabase.from("invites").update({ status: "REVOKED" }).eq("id", id);
    if (error) toast.error(error.message);
    else { toast.success("Convite revogado"); await load(); }
  };

  const removeMember = async (id: string, userId: string) => {
    if (currentMembership?.user_id === userId) {
      toast.error("Você não pode remover a si mesmo.");
      return;
    }
    if (!confirm("Remover este membro?")) return;
    const { error } = await supabase.from("memberships").delete().eq("id", id);
    if (error) toast.error(error.message);
    else { toast.success("Membro removido"); await load(); }
  };

  const toggleAccess = async (id: string, userId: string, currentStatus: string) => {
    if (currentMembership?.user_id === userId) {
      toast.error("Você não pode alterar seu próprio acesso.");
      return;
    }
    const newStatus: "ACTIVE" | "INVITED" = currentStatus === "ACTIVE" ? "INVITED" : "ACTIVE";
    const { error } = await supabase.from("memberships").update({ status: newStatus }).eq("id", id);
    if (error) toast.error(error.message);
    else {
      toast.success(newStatus === "ACTIVE" ? "Acesso liberado" : "Acesso negado");
      await load();
    }
  };

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Users className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Usuários</h1>
          <p className="text-sm text-muted-foreground">Gerencie membros e convites desta empresa</p>
        </div>
        <Button asChild variant="outline" className="ml-auto gap-2">
          <Link to="/app/$slug/auditoria" params={{ slug }}>
            <Activity className="h-4 w-4" /> Auditoria de usuários
          </Link>
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="rounded-xl border bg-card shadow-sm">
          <div className="border-b p-4">
            <h2 className="font-semibold">Membros ({members.length})</h2>
          </div>
          {listLoading ? (
            <div className="p-4 text-sm text-muted-foreground">Carregando...</div>
          ) : (
            <div className="divide-y">
              {members.map((m) => {
                const active = m.status === "ACTIVE";
                const isSelf = m.user_id === currentMembership?.user_id;
                return (
                  <div key={m.id} className="flex items-center justify-between p-4">
                    <div className="min-w-0">
                      <p className="font-medium">{m.profile?.name ?? "—"}</p>
                      <p className="truncate text-xs text-muted-foreground">{m.profile?.email}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={m.role === "OWNER" ? "default" : "secondary"}>
                        {m.role === "OWNER" ? "Proprietário" : "Vendedor"}
                      </Badge>
                      {!isSelf && (
                        <div className="flex items-center gap-1.5" title={active ? "Acesso liberado" : "Acesso negado"}>
                          {active ? <Unlock className="h-3.5 w-3.5 text-emerald-600" /> : <Lock className="h-3.5 w-3.5 text-muted-foreground" />}
                          <Switch
                            checked={active}
                            onCheckedChange={() => toggleAccess(m.id, m.user_id, m.status)}
                            aria-label={active ? "Negar acesso" : "Liberar acesso"}
                          />
                        </div>
                      )}
                      {!isSelf && m.role !== "OWNER" && (
                        <Button variant="outline" size="sm" onClick={() => setPermMember(m)} title="Lista de Permissão" className="gap-1.5">
                          <ShieldCheck className="h-4 w-4" />
                          <span className="hidden sm:inline">Lista de Permissão</span>
                        </Button>
                      )}
                      {!isSelf && (
                        <Button variant="ghost" size="sm" onClick={() => removeMember(m.id, m.user_id)} title="Remover">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="space-y-6">
          <form onSubmit={sendInvite} className="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
            <h2 className="flex items-center gap-2 font-semibold"><UserPlus className="h-4 w-4" /> Convidar pessoa</h2>
            <div>
              <Label htmlFor="iemail">E-mail</Label>
              <Input id="iemail" type="email" placeholder="vendedor@empresa.com"
                value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div>
              <Label>Papel</Label>
              <Select value={role} onValueChange={(v) => setRole(v as "SELLER" | "OWNER")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="SELLER">Vendedor</SelectItem>
                  <SelectItem value="OWNER">Proprietário</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? "Criando..." : "Criar convite"}
            </Button>
          </form>

          <div className="rounded-xl border bg-card shadow-sm">
            <div className="border-b p-4">
              <h2 className="font-semibold">Convites pendentes</h2>
            </div>
            <div className="divide-y">
              {invites.filter((i) => i.status === "PENDING").length === 0 ? (
                <div className="p-4 text-sm text-muted-foreground">Nenhum convite pendente.</div>
              ) : (
                invites.filter((i) => i.status === "PENDING").map((i) => (
                  <div key={i.id} className="p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                          <Mail className="h-3.5 w-3.5 text-muted-foreground" /> {i.email}
                        </p>
                        <p className="text-[11px] text-muted-foreground">{i.role === "OWNER" ? "Proprietário" : "Vendedor"}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button variant="ghost" size="sm" onClick={() => shareWhatsApp(i.token, i.email, i.role)} title="Enviar por WhatsApp">
                          <MessageCircle className="h-4 w-4 text-emerald-600" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => shareEmail(i.token, i.email, i.role)} title="Enviar por e-mail">
                          <Mail className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => copyInviteLink(i.token)} title="Copiar link">
                          <Copy className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => revokeInvite(i.id)} title="Revogar">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      <PermissionsDialog member={permMember} onClose={() => setPermMember(null)} />
    </>
  );
}

function PermissionsDialog({ member, onClose }: { member: MemberRow | null; onClose: () => void }) {
  const [perms, setPerms] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!member) return;
    setLoading(true);
    supabase
      .from("member_permissions")
      .select("permission_key, allowed")
      .eq("membership_id", member.id)
      .then(({ data }) => {
        const map: Record<string, boolean> = {};
        (data ?? []).forEach((r) => { map[r.permission_key] = r.allowed; });
        setPerms(map);
        setLoading(false);
      });
  }, [member]);

  const toggle = async (key: string, value: boolean) => {
    if (!member) return;
    setPerms((p) => ({ ...p, [key]: value }));
    const { error } = await supabase
      .from("member_permissions")
      .upsert(
        { membership_id: member.id, permission_key: key, allowed: value },
        { onConflict: "membership_id,permission_key" },
      );
    if (error) {
      toast.error(error.message);
      setPerms((p) => ({ ...p, [key]: !value }));
    } else {
      toast.success(value ? "Permissão liberada" : "Permissão bloqueada");
    }
  };

  const permissionLabels: Record<string, string> = {
    create_orders: "Criar pedidos",
    create_quotes: "Criar orçamentos",
    manage_products: "Gerenciar produtos",
    manage_customers: "Gerenciar clientes",
    view_financial: "Ver financeiro",
    manage_team: "Gerenciar equipe",
    view_reports: "Ver relatórios",
    manage_settings: "Gerenciar configurações",
    manage_demands: "Gerenciar demandas",
    manage_prices: "Gerenciar preços",
  };

  const permKeys = [
    "create_orders", "create_quotes", "manage_products", "manage_customers",
    "view_financial", "manage_team", "view_reports", "manage_settings",
    "manage_demands", "manage_prices",
  ];

  return (
    <Dialog open={!!member} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Lista de Permissão</DialogTitle>
          <DialogDescription>
            {member?.profile?.name ?? member?.profile?.email ?? "Vendedor"} — libere ou bloqueie ações específicas no CRM.
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <div className="py-6 text-sm text-muted-foreground">Carregando...</div>
        ) : (
          <div className="divide-y">
            {permKeys.map((k) => (
                              <div key={k} className="flex items-center justify-between py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{permissionLabels[k] ?? k}</p>
                  </div>
                  <Switch
                    checked={!!perms[k]}
                    onCheckedChange={(v) => toggle(k, v)}
                    aria-label={permissionLabels[k] ?? k}
                  />
                </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
