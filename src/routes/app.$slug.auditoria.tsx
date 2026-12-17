import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowLeft, ImageIcon, PlusCircle, Pencil, ShieldCheck, Trash2, Loader2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { AccessDenied } from "@/components/access-denied";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { permissionLabel } from "@/lib/permission-labels";

export const Route = createFileRoute("/app/$slug/auditoria")({
  head: () => ({
    meta: [
      { title: "Auditoria de usuários — Uvendedor" },
      { name: "description", content: "Acompanhe o que cada usuário fez no sistema: imagens enviadas, cadastros, edições e exclusões." },
      { property: "og:title", content: "Auditoria de usuários — Uvendedor" },
      { property: "og:description", content: "Acompanhe as imagens enviadas e as ações dos usuários no CRM." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuditPage,
});

type Period = "today" | "yesterday" | "7d" | "30d" | "90d" | "custom";
const PERIODS: Record<Period, string> = {
  today: "Hoje", yesterday: "Ontem", "7d": "7 dias", "30d": "30 dias", "90d": "90 dias", custom: "Personalizado",
};
type ActionFilter = "all" | "images" | "creates" | "updates" | "deletes" | "other";
const ACTIONS: Record<ActionFilter, string> = {
  all: "Todas as ações", images: "Imagens enviadas", creates: "Cadastros", updates: "Edições", deletes: "Exclusões", other: "Outras ações",
};

interface SummaryRow {
  user_id: string; user_name: string; images: number; creates: number;
  updates: number; deletes: number; total: number; last_at: string;
}
interface FeedRow {
  id: string; user_id: string; user_name: string; action: string;
  entity_type: string | null; entity_name: string | null; created_at: string;
}
interface PermissionAuditRow {
  id: string; user_id: string | null; user_name: string | null; action: string;
  entity_name: string | null; created_at: string; metadata: Record<string, unknown> | null;
}

function localDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

function range(p: Period, startDate: string, endDate: string): { from: Date; to: Date } | null {
  if (p === "custom") {
    const from = localDate(startDate);
    const end = localDate(endDate);
    if (!from || !end || from > end) return null;
    const to = new Date(end);
    to.setDate(to.getDate() + 1);
    return { from, to };
  }
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const to = new Date(Date.now() + 60_000);
  if (p === "today") return { from: start, to };
  if (p === "yesterday") return { from: new Date(start.getTime() - 86_400_000), to: start };
  const days = p === "7d" ? 7 : p === "30d" ? 30 : 90;
  return { from: new Date(start.getTime() - (days - 1) * 86_400_000), to };
}

const ACTION_LABEL: Record<string, string> = {
  "product.image.upload": "enviou imagem",
  INSERT: "cadastrou", UPDATE: "editou", DELETE: "excluiu",
  "order.submit": "enviou pedido", "product.demand.create": "registrou demanda",
  "permission.create": "concedeu permissão", "permission.update": "alterou permissão",
  "permission.delete": "revogou permissão",
};
const ENTITY_LABEL: Record<string, string> = {
  products: "produto", product: "produto", customers: "cliente", quotes: "pedido/orçamento",
  orders: "pedido", product_demands: "demanda", member_permissions: "permissão",
};
const PERMISSION_ACTION_LABEL: Record<string, string> = {
  "permission.create": "concedeu a permissão",
  "permission.update": "alterou a permissão",
  "permission.delete": "revogou a permissão",
};

function AuditPage() {
  const { isOwner, currentCompanyId } = useAuth();
  const { slug } = useParams({ from: "/app/$slug/auditoria" });
  const [period, setPeriod] = useState<Period>("today");
  const [userFilter, setUserFilter] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState<ActionFilter>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [summary, setSummary] = useState<SummaryRow[]>([]);
  const [users, setUsers] = useState<SummaryRow[]>([]);
  const [members, setMembers] = useState<{ id: string; name: string }[]>([]);
  const [membershipOwners, setMembershipOwners] = useState<Record<string, string>>({});
  const [feed, setFeed] = useState<FeedRow[]>([]);
  const [permissionFeed, setPermissionFeed] = useState<PermissionAuditRow[]>([]);
  const [loadingPermissions, setLoadingPermissions] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!currentCompanyId || !isOwner) return;
    let alive = true;
    supabase.from("memberships").select("id, user_id").eq("company_id", currentCompanyId).then(async ({ data }) => {
      const rows = data ?? [];
      const ids = [...new Set(rows.map((member) => member.user_id))];
      const owners: Record<string, string> = {};
      if (!ids.length) {
        if (alive) { setMembers([]); setMembershipOwners(owners); }
        return;
      }
      const { data: profiles } = await supabase.from("profiles").select("id, name").in("id", ids);
      const byId = new Map((profiles ?? []).map((profile) => [profile.id, profile.name ?? "Usuário"]));
      rows.forEach((member) => { owners[member.id] = byId.get(member.user_id) ?? "Usuário"; });
      if (alive) {
        setMembers(ids.map((id) => ({ id, name: byId.get(id) ?? "Usuário" })));
        setMembershipOwners(owners);
      }
    });
    return () => { alive = false; };
  }, [currentCompanyId, isOwner]);

  useEffect(() => {
    if (!currentCompanyId || !isOwner) return;
    const selectedRange = range(period, startDate, endDate);
    if (!selectedRange) { setLoading(false); setSummary([]); setFeed([]); return; }
    const { from, to } = selectedRange;
    let alive = true;
    setLoading(true);
    Promise.all([
      supabase.rpc("company_activity_summary_filtered", {
        _company: currentCompanyId, _from: from.toISOString(), _to: to.toISOString(),
        _user: userFilter ?? undefined, _action: actionFilter === "all" ? undefined : actionFilter,
      }),
      supabase.rpc("company_activity_feed_filtered", {
        _company: currentCompanyId, _from: from.toISOString(), _to: to.toISOString(),
        _user: userFilter ?? undefined, _action: actionFilter === "all" ? undefined : actionFilter, _limit: 300,
      }),
      supabase.rpc("company_activity_summary_filtered", {
        _company: currentCompanyId, _from: from.toISOString(), _to: to.toISOString(),
      }),
    ]).then(([s, f, all]) => {
      if (!alive) return;
      const err = s.error ?? f.error ?? all.error;
      setError(err ? "Não foi possível carregar a auditoria." : null);
      const normalize = (data: SummaryRow[] | null) => (data ?? []).map((r) => ({
        ...r, images: Number(r.images), creates: Number(r.creates), updates: Number(r.updates),
        deletes: Number(r.deletes), total: Number(r.total),
      })).sort((a, b) => b.images - a.images || b.total - a.total);
      setSummary(normalize(s.data));
      setUsers(normalize(all.data));
      setFeed(f.data ?? []);
      setLoading(false);
    }).catch(() => { if (alive) { setError("Não foi possível carregar a auditoria."); setLoading(false); } });
    return () => { alive = false; };
  }, [currentCompanyId, isOwner, period, startDate, endDate, userFilter, actionFilter]);

  /* Alterações de permissões (§9 — auditoria comercial).
     Leitura filtrada no banco, limitada ao log da empresa; a visibilidade
     é garantida pelas políticas RLS do `audit_log`. */
  useEffect(() => {
    if (!currentCompanyId || !isOwner) return;
    const selectedRange = range(period, startDate, endDate);
    if (!selectedRange) { setPermissionFeed([]); return; }
    const { from, to } = selectedRange;
    let alive = true;
    setLoadingPermissions(true);
    const base = supabase
      .from("audit_log")
      .select("id,user_id,user_name,action,entity_name,created_at,metadata")
      .eq("company_id", currentCompanyId)
      .eq("entity_type", "member_permissions")
      .gte("created_at", from.toISOString())
      .lte("created_at", to.toISOString())
      .order("created_at", { ascending: false })
      .limit(50);
    const query = userFilter ? base.eq("user_id", userFilter) : base;
    void query.then(({ data, error }) => {
      if (!alive) return;
      if (error) setError("Não foi possível carregar as alterações de permissões.");
      setPermissionFeed((data ?? []) as PermissionAuditRow[]);
      setLoadingPermissions(false);
    });
    return () => { alive = false; };
  }, [currentCompanyId, isOwner, period, startDate, endDate, userFilter]);

  const totals = useMemo(() => summary.reduce(
    (acc, r) => ({ images: acc.images + r.images, creates: acc.creates + r.creates, updates: acc.updates + r.updates, deletes: acc.deletes + r.deletes }),
    { images: 0, creates: 0, updates: 0, deletes: 0 },
  ), [summary]);
  const selectableUsers = useMemo(() => {
    const names = new Map(members.map((member) => [member.id, member.name]));
    users.forEach((user) => names.set(user.user_id, user.user_name));
    return [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }, [members, users]);

  if (!isOwner) return <AccessDenied description="Apenas o gestor pode ver a auditoria de usuários." />;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      <Button asChild variant="ghost" size="sm" className="gap-2">
        <Link to="/app/$slug/settings" params={{ slug }} search={{ secao: "usuarios" }}><ArrowLeft className="h-4 w-4" /> Voltar</Link>
      </Button>
      <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Activity className="h-6 w-6 text-primary" /> Auditoria de usuários
          </h1>
          <p className="text-sm text-muted-foreground">Veja quanto cada pessoa produziu e o que fez no sistema.</p>
        </div>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Filtros da auditoria">
        <label className="space-y-1 text-sm font-medium">Usuário
          <Select value={userFilter ?? "all"} onValueChange={(value) => setUserFilter(value === "all" ? null : value)}>
            <SelectTrigger aria-label="Filtrar por usuário"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os usuários</SelectItem>
              {selectableUsers.map((user) => <SelectItem key={user.id} value={user.id}>{user.name}</SelectItem>)}
              {userFilter && !selectableUsers.some((user) => user.id === userFilter) && <SelectItem value={userFilter}>Usuário selecionado</SelectItem>}
            </SelectContent>
          </Select>
        </label>
        <label className="space-y-1 text-sm font-medium">Tipo de ação
          <Select value={actionFilter} onValueChange={(value) => setActionFilter(value as ActionFilter)}>
            <SelectTrigger aria-label="Filtrar por tipo de ação"><SelectValue /></SelectTrigger>
            <SelectContent>{(Object.keys(ACTIONS) as ActionFilter[]).map((action) => <SelectItem key={action} value={action}>{ACTIONS[action]}</SelectItem>)}</SelectContent>
          </Select>
        </label>
        <label className="space-y-1 text-sm font-medium">Período
          <Select value={period} onValueChange={(value) => setPeriod(value as Period)}>
            <SelectTrigger aria-label="Filtrar por período"><SelectValue /></SelectTrigger>
            <SelectContent>{(Object.keys(PERIODS) as Period[]).map((p) => <SelectItem key={p} value={p}>{PERIODS[p]}</SelectItem>)}</SelectContent>
          </Select>
        </label>
        {period === "custom" && <div className="flex flex-wrap gap-3 sm:col-span-2 lg:col-span-3">
          <label className="min-w-0 flex-1 space-y-1 text-sm font-medium">De <Input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label>
          <label className="min-w-0 flex-1 space-y-1 text-sm font-medium">Até <Input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label>
          {startDate && endDate && !range(period, startDate, endDate) && <p className="w-full text-sm text-destructive">A data inicial deve ser anterior ou igual à final.</p>}
        </div>}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi icon={ImageIcon} label="Imagens enviadas" value={totals.images} accent />
        <Kpi icon={PlusCircle} label="Cadastros" value={totals.creates} />
        <Kpi icon={Pencil} label="Edições" value={totals.updates} />
        <Kpi icon={Trash2} label="Exclusões" value={totals.deletes} />
      </div>

      {error && <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}

      <section className="rounded-xl border bg-card shadow-sm">
        <div className="border-b p-4">
          <h2 className="font-semibold">Produtividade por usuário</h2>
          <p className="text-xs text-muted-foreground">Totais conforme os filtros selecionados. Clique em um usuário para filtrar.</p>
        </div>
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando…</div>
        ) : summary.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Nenhuma atividade encontrada para estes filtros.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Usuário</th>
                  <th className="px-4 py-2.5 text-right font-medium">Imagens</th>
                  <th className="px-4 py-2.5 text-right font-medium">Cadastros</th>
                  <th className="px-4 py-2.5 text-right font-medium">Edições</th>
                  <th className="px-4 py-2.5 text-right font-medium">Exclusões</th>
                  <th className="px-4 py-2.5 font-medium">Última ação</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((r) => (
                  <tr
                    key={r.user_id}
                    onClick={() => setUserFilter((u) => (u === r.user_id ? null : r.user_id))}
                    className={cn("cursor-pointer border-t transition-colors hover:bg-muted/30", userFilter === r.user_id && "bg-primary/5")}
                  >
                    <td className="px-4 py-2.5 font-medium">{r.user_name}</td>
                    <td className="px-4 py-2.5 text-right font-semibold text-primary">{r.images}</td>
                    <td className="px-4 py-2.5 text-right">{r.creates}</td>
                    <td className="px-4 py-2.5 text-right">{r.updates}</td>
                    <td className="px-4 py-2.5 text-right">{r.deletes}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{new Date(r.last_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-xl border bg-card shadow-sm">
        <div className="flex flex-col gap-2 border-b p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold">Linha do tempo</h2>
            <p className="text-xs text-muted-foreground">
              {userFilter ? `Filtrando: ${selectableUsers.find((s) => s.id === userFilter)?.name ?? "usuário"}` : "Todos os usuários"} · até 300 ações mais recentes
            </p>
          </div>
          {userFilter && <Button type="button" size="sm" variant="ghost" onClick={() => setUserFilter(null)}>Ver todos</Button>}
        </div>
        {loading ? <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando…</div> : feed.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Sem ações para mostrar.</p>
        ) : (
          <ul className="divide-y">
            {feed.map((f) => (
              <li key={f.id} className="flex items-start gap-3 px-4 py-2.5 text-sm">
                <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", f.action === "product.image.upload" ? "bg-primary" : "bg-muted-foreground/40")} />
                <p className="min-w-0 flex-1">
                  <span className="font-medium">{f.user_name}</span>{" "}
                  {ACTION_LABEL[f.action] ?? f.action}{" "}
                  {f.action !== "product.image.upload" && f.entity_type ? `${ENTITY_LABEL[f.entity_type] ?? f.entity_type} ` : ""}
                  {f.entity_name && <span className="text-muted-foreground">“{f.entity_name}”</span>}
                </p>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {new Date(f.created_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border bg-card shadow-sm">
        <div className="border-b p-4">
          <h2 className="flex items-center gap-2 font-semibold">
            <ShieldCheck className="h-4 w-4 text-primary" /> Alterações de permissões
          </h2>
          <p className="text-xs text-muted-foreground">
            Quem alterou, para quem e em qual data cada permissão foi concedida, bloqueada ou revogada.
            O log de permissões é mantido por 7 dias, como o restante da auditoria do sistema.
          </p>
        </div>
        {loadingPermissions ? (
          <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando…</div>
        ) : permissionFeed.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">
            Nenhuma alteração de permissão no período selecionado.
          </p>
        ) : (
          <ul className="divide-y">
            {permissionFeed.map((row) => {
              const meta = (row.metadata ?? {}) as Record<string, unknown>;
              const key = (meta.permission_key as string) ?? row.entity_name ?? "";
              const membershipId = (meta.membership_id as string) ?? "";
              const allowed = meta.allowed as boolean | undefined;
              const previous = meta.allowed_anterior as boolean | undefined;
              const owner = membershipId ? membershipOwners[membershipId] : undefined;
              return (
                <li key={row.id} className="flex items-start gap-3 px-4 py-2.5 text-sm">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" />
                  <p className="min-w-0 flex-1">
                    <span className="font-medium">{row.user_name ?? "Usuário"}</span>{" "}
                    {PERMISSION_ACTION_LABEL[row.action] ?? row.action}{" "}
                    <span className="font-medium">{permissionLabel(key)}</span>
                    {owner ? <span className="text-muted-foreground"> — {owner}</span> : null}
                    {allowed !== undefined ? (
                      <span className="text-muted-foreground">
                        {" "}· {allowed ? "liberada" : "bloqueada"}
                        {previous !== undefined && previous !== allowed
                          ? ` (antes: ${previous ? "liberada" : "bloqueada"})`
                          : ""}
                      </span>
                    ) : null}
                  </p>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {new Date(row.created_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <p className="text-xs text-muted-foreground">
        Envios de imagem ficam guardados por 90 dias; as demais ações, por 7 dias.
      </p>
    </div>
  );
}

function Kpi({ icon: Icon, label, value, accent }: { icon: typeof Activity; label: string; value: number; accent?: boolean }) {
  return (
    <div className={cn("rounded-xl border bg-card p-4 shadow-sm", accent && "ring-1 ring-primary/30")}>
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <Icon className="h-4 w-4 text-primary" />
      </div>
      <p className="mt-2 text-2xl font-bold">{value}</p>
    </div>
  );
}
