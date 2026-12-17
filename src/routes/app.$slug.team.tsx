import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { AccessDenied } from "@/components/access-denied";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Activity, ArrowLeft, Mail, Send, Trash2, UserPlus, Users, Lock, Unlock, ShieldCheck, Pencil } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";


import { TeamInviteDialog } from "@/components/team-invite-dialog";
import { InviteShare } from "@/components/invite-share";
import { functionToDb, roleLabel, type FunctionChoice, type InviteRow } from "@/lib/team-invites";
import { PERMISSION_KEYS, PERMISSION_LABEL } from "@/lib/permission-labels";
import { cn } from "@/lib/utils";

const fnChip = (on: boolean) => cn(
  "rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
  on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:bg-muted",
);

export const Route = createFileRoute("/app/$slug/team")({
  head: () => ({ meta: [
    { title: "Usuários e convites — Uvendedor" },
    { name: "description", content: "Gerencie a equipe, os papéis, os cargos e os convites da sua empresa no Uvendedor." },
    { property: "og:title", content: "Usuários e convites — Uvendedor" },
    { property: "og:description", content: "Gerencie a equipe e compartilhe convites para sua empresa no Uvendedor." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: TeamPage,
});

interface MemberRow {
  id: string;
  user_id: string;
  role: "OWNER" | "SELLER";
  status: string;
  is_manager: boolean;
  job_title: string | null;
  profile: { name: string; email: string } | null;
}
function TeamPage() {
  const { currentMembership, isOwner, loading } = useAuth();
  const { slug } = useParams({ from: "/app/$slug/team" });
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [shareInvite, setShareInvite] = useState<InviteRow | null>(null);
  const [editMember, setEditMember] = useState<MemberRow | null>(null);
  const [editFn, setEditFn] = useState<FunctionChoice>({ kind: "base", choice: "SELLER" });
  const [newFnName, setNewFnName] = useState("");
  const [extraFns, setExtraFns] = useState<string[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [permMember, setPermMember] = useState<MemberRow | null>(null);
  const companyId = currentMembership?.company_id;

  const load = useCallback(async () => {
    if (!companyId) return;
    setListLoading(true);
    try {
      const [{ data: ms, error: membersError }, { data: invs, error: invitesError }] = await Promise.all([
        supabase
          .from("memberships")
          .select("id, user_id, role, status, is_manager, job_title")
          .eq("company_id", companyId),
        supabase
          .from("invites")
          .select("id, email, role, is_manager, job_title, token, status, created_at, expires_at")
          .eq("company_id", companyId)
          .order("created_at", { ascending: false }),
      ]);
      // Sem tratamento, o erro do Supabase era descartado e a tela ficava
      // vazia sem qualquer aviso (falha silenciosa).
      if (membersError) throw membersError;
      if (invitesError) throw invitesError;
      const rows = (ms as Omit<MemberRow, "profile">[]) ?? [];
      const ids = rows.map((r) => r.user_id);
      let profileMap = new Map<string, { name: string; email: string }>();
      if (ids.length) {
        const { data: profs, error: profilesError } = await supabase.from("profiles").select("id, name, email").in("id", ids);
        if (profilesError) throw profilesError;
        profileMap = new Map((profs ?? []).map((p) => [p.id, { name: p.name, email: p.email }]));
      }
      setMembers(rows.map((r) => ({ ...r, profile: profileMap.get(r.user_id) ?? null })));
      setInvites((invs as InviteRow[]) ?? []);
    } catch (error) {
      console.error("[team] falha ao carregar membros e convites:", error);
      toast.error("Não foi possível carregar os usuários desta empresa.");
    } finally {
      setListLoading(false);
    }
  }, [companyId]);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <div className="text-muted-foreground">Carregando...</div>;
  if (!isOwner) return <AccessDenied description="Apenas o gestor pode gerenciar usuários e convites." />;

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

  const openEdit = (m: MemberRow) => {
    setEditMember(m);
    const t = m.job_title?.trim();
    setEditFn(t && m.role === "SELLER" ? { kind: "custom", name: t } : { kind: "base", choice: m.role === "SELLER" ? "SELLER" : "MANAGER" });
    setNewFnName("");
  };

  // Funções criadas pela empresa = nomes usados por membros e convites.
  const customFns = Array.from(new Map(
    [...members.map((m) => m.job_title), ...invites.map((i) => i.job_title), ...extraFns]
      .map((n) => n?.trim())
      .filter((n): n is string => !!n && !["vendedor", "gerente", "proprietário"].includes(n.toLowerCase()))
      .map((n) => [n.toLowerCase(), n] as const),
  ).values()).sort((a, b) => a.localeCompare(b, "pt-BR"));

  const addFn = () => {
    const name = newFnName.trim().slice(0, 60);
    if (!name) return;
    setExtraFns((l) => [...l, name]);
    setEditFn({ kind: "custom", name });
    setNewFnName("");
  };

  const saveEdit = async () => {
    if (!editMember) return;
    const { error } = await supabase
      .from("memberships")
      .update(functionToDb(editFn))
      .eq("id", editMember.id);
    if (error) { toast.error(error.message); return; }
    toast.success("Função atualizada");
    setEditMember(null);
    await load();
  };

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 gap-2">
        <Link to="/app/$slug/settings" params={{ slug }} search={{ secao: "usuarios" }}>
          <ArrowLeft className="h-4 w-4" /> Voltar
        </Link>
      </Button>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <Users className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Usuários</h1>
          <p className="text-sm text-muted-foreground">Gerencie membros e convites desta empresa</p>
        </div>
        <Button className="gap-2 sm:ml-auto" onClick={() => setInviteOpen(true)} disabled={!companyId}><UserPlus className="h-4 w-4" /> Convidar pessoa</Button>
        <Button asChild variant="outline" className="gap-2">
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
                  <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <p className="font-medium">{m.profile?.name ?? "—"}</p>
                      <p className="truncate text-xs text-muted-foreground">{m.profile?.email}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={m.role === "OWNER" ? "default" : "secondary"}>
                        {roleLabel(m)}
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
                      {!isSelf && (m.role === "SELLER" || m.is_manager) && (
                        <Button variant="ghost" size="sm" onClick={() => openEdit(m)} title="Editar papel e cargo">
                          <Pencil className="h-4 w-4" />
                        </Button>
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
                        <p className="flex min-w-0 items-start gap-1.5 break-all text-sm font-medium">
                          <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" /> {i.email}
                        </p>
                        <p className="text-[11px] text-muted-foreground">{roleLabel(i)}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button variant="outline" size="icon" onClick={() => setShareInvite(i)} title="Compartilhar convite" aria-label={`Compartilhar convite para ${i.email}`}>
                          <Send className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => revokeInvite(i.id)} title="Revogar convite" aria-label={`Revogar convite para ${i.email}`}>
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

      {inviteOpen && companyId && <TeamInviteDialog companyId={companyId} companyName={currentMembership?.company?.name ?? "Sua empresa"} onClose={() => setInviteOpen(false)} onCreated={load} />}
      <Dialog open={!!shareInvite} onOpenChange={(open) => { if (!open) setShareInvite(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader><DialogTitle>Compartilhar convite</DialogTitle><DialogDescription>{currentMembership?.company?.name ?? "Sua empresa"}</DialogDescription></DialogHeader>
          {shareInvite && <InviteShare key={shareInvite.id} invite={shareInvite} companyName={currentMembership?.company?.name ?? "Sua empresa"} />}
          <DialogFooter><Button onClick={() => setShareInvite(null)}>Concluir</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editMember} onOpenChange={(o) => !o && setEditMember(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Função — {editMember?.profile?.name ?? ""}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Label>Função</Label>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Função">
              {([
                { kind: "base", choice: "SELLER", label: "Vendedor" },
                { kind: "base", choice: "MANAGER", label: "Gerente" },
              ] as const).map((b) => {
                const on = editFn.kind === "base" && editFn.choice === b.choice;
                return <button key={b.choice} type="button" role="radio" aria-checked={on} className={fnChip(on)} onClick={() => setEditFn({ kind: "base", choice: b.choice })}>{b.label}</button>;
              })}
              {customFns.map((n) => {
                const on = editFn.kind === "custom" && editFn.name.toLowerCase() === n.toLowerCase();
                return <button key={n} type="button" role="radio" aria-checked={on} className={fnChip(on)} onClick={() => setEditFn({ kind: "custom", name: n })}>{n}</button>;
              })}
            </div>
            <div className="flex gap-2">
              <Input maxLength={60} placeholder="Nova função (ex.: Estoquista)" value={newFnName}
                onChange={(e) => setNewFnName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addFn(); } }} />
              <Button type="button" variant="outline" onClick={addFn} disabled={!newFnName.trim()}>Criar</Button>
            </div>
            {editFn.kind === "base" && editFn.choice === "MANAGER" && (
              <p className="text-xs text-muted-foreground">Gerente tem todas as permissões do dono.</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditMember(null)}>Cancelar</Button>
            <Button onClick={saveEdit}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PermissionsDialog member={permMember} onClose={() => setPermMember(null)} />
    </>
  );
}

function PermissionsDialog({ member, onClose }: { member: MemberRow | null; onClose: () => void }) {
  const [perms, setPerms] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!member) return;
    let cancelled = false;
    setLoading(true);
    const loadPerms = async () => {
      try {
        const { data, error } = await supabase
          .from("member_permissions")
          .select("permission_key, allowed")
          .eq("membership_id", member.id);
        if (cancelled) return;
        if (error) {
          // Falha silenciosa: sem tratamento, o dialog ficava em
          // "Carregando..." para sempre.
          console.error("[team] falha ao carregar permissões:", error.message);
          toast.error("Não foi possível carregar as permissões.");
          setLoading(false);
          return;
        }
        const map: Record<string, boolean> = {};
        (data ?? []).forEach((r) => { map[r.permission_key] = r.allowed; });
        setPerms(map);
        setLoading(false);
      } catch (error) {
        if (cancelled) return;
        console.error("[team] erro inesperado ao carregar permissões:", error);
        toast.error("Não foi possível carregar as permissões.");
        setLoading(false);
      }
    };
    void loadPerms();
    return () => { cancelled = true; };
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

  const permissionLabels = PERMISSION_LABEL;
  const permKeys = PERMISSION_KEYS;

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
