import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useMemo, useState, useCallback } from "react";
import { toast } from "sonner";
import {
  Phone, MessageCircle, MapPin, Calendar as CalendarIcon, CheckCircle2,
  Clock, AlertTriangle, Plus, Loader2, History,
  LogIn, LogOut as LogOutIcon, Search, Pencil, Trash2, ChevronRight,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { PERMISSIONS, usePermission } from "@/hooks/use-permission";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/$slug/atendimentos")({
  head: () => ({ meta: [
    { title: "Agendamentos — Uvendedor" },
    { name: "description", content: "Acompanhe contatos, retornos e visitas dos seus clientes no CRM Uvendedor." },
    { property: "og:title", content: "Agendamentos — Uvendedor" },
    { property: "og:description", content: "Acompanhamento de contatos, retornos e visitas no CRM Uvendedor." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: AtendimentosPage,
});

/* ---------- Types & constants ---------- */

type SType = "venda" | "financeiro" | "suporte" | "prospeccao";
type SChannel = "telefone" | "whatsapp" | "presencial_interno" | "presencial_externo";
type SStatus = "aberto" | "em_andamento" | "aguardando_retorno" | "concluido";
type SResult = "sem_resposta" | "interessado" | "negociando" | "venda_concluida" | "nao_interessado";

type Interaction = {
  id: string;
  company_id: string;
  customer_id: string | null;
  prospect_name: string | null;
  prospect_phone: string | null;
  type: SType;
  channel: SChannel;
  status: SStatus;
  result: SResult | null;
  subject: string | null;
  description: string | null;
  assigned_to: string | null;
  created_by: string | null;
  last_contact_at: string | null;
  scheduled_at: string | null;
  completed_at: string | null;
  visit_address: string | null;
  check_in_at: string | null;
  check_out_at: string | null;
  visit_notes: string | null;
  created_at: string;
  updated_at: string;
};

type Customer = { id: string; name: string; phone: string | null };

const TYPE_LABEL: Record<SType, string> = {
  venda: "Venda", financeiro: "Financeiro", suporte: "Suporte", prospeccao: "Prospecção",
};
const CHANNEL_LABEL: Record<SChannel, string> = {
  telefone: "Telefone", whatsapp: "WhatsApp",
  presencial_interno: "Presencial (interno)", presencial_externo: "Presencial (externo)",
};
const STATUS_LABEL: Record<SStatus, string> = {
  aberto: "Aberto", em_andamento: "Em andamento",
  aguardando_retorno: "Aguardando retorno", concluido: "Concluído",
};
const RESULT_LABEL: Record<SResult, string> = {
  sem_resposta: "Sem resposta", interessado: "Interessado", negociando: "Negociando",
  venda_concluida: "Venda concluída", nao_interessado: "Não interessado",
};

/* ---------- Utils ---------- */

const onlyDigits = (s: string) => s.replace(/\D+/g, "");
const fmtDateTime = (iso: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
};
const fmtDate = (iso: string | null) => {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("pt-BR");
};
const startOfToday = () => { const d = new Date(); d.setHours(0,0,0,0); return d; };
const endOfToday = () => { const d = new Date(); d.setHours(23,59,59,999); return d; };
const isOverdue = (i: Interaction) =>
  i.status !== "concluido" && !!i.scheduled_at && new Date(i.scheduled_at) < new Date();
const daysAgo = (iso: string | null) => {
  if (!iso) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
};

const statusVariant = (i: Interaction): "default" | "secondary" | "destructive" | "outline" => {
  if (i.status === "concluido") return "default";
  if (isOverdue(i)) return "destructive";
  if (i.status === "aguardando_retorno") return "secondary";
  return "outline";
};
const statusClass = (i: Interaction) => {
  if (i.status === "concluido") return "bg-emerald-500 hover:bg-emerald-500 text-white";
  if (isOverdue(i)) return "";
  if (i.status === "aguardando_retorno") return "bg-amber-500 hover:bg-amber-500 text-white";
  return "";
};

/* ---------- Page ---------- */

function AtendimentosPage() {
  const { slug } = useParams({ from: "/app/$slug/atendimentos" });
  const { currentCompanyId, user, isOwner } = useAuth();
  const { allowed: canDelete } = usePermission(PERMISSIONS.DELETE_INTERACTIONS);
  const canDeleteInteractions = isOwner || canDelete;


  const [items, setItems] = useState<Interaction[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [q, setQ] = useState("");
  const [typeF, setTypeF] = useState<"all" | SType>("all");
  const [channelF, setChannelF] = useState<"all" | SChannel>("all");
  const [statusF, setStatusF] = useState<"all" | SStatus | "vencido">("all");
  const [periodF, setPeriodF] = useState<"all" | "today" | "week" | "month">("all");

  // Dialogs
  const [editing, setEditing] = useState<Interaction | null>(null);
  const [openNew, setOpenNew] = useState(false);
  const [timelineCustomer, setTimelineCustomer] = useState<Customer | null>(null);

  const load = useCallback(async () => {
    if (!currentCompanyId) return;
    setLoading(true);
    const [intsRes, custRes] = await Promise.all([
      supabase
        .from("service_interactions" as any)
        .select("*")
        .eq("company_id", currentCompanyId)
        .order("scheduled_at", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(2000),
      supabase
        .from("customers")
        .select("id, name, phone")
        .eq("company_id", currentCompanyId)
        .order("name"),
    ]);
    if (intsRes.error) toast.error(intsRes.error.message);
    setItems(((intsRes.data as any) ?? []) as Interaction[]);
    setCustomers(((custRes.data as any) ?? []) as Customer[]);
    setLoading(false);
  }, [currentCompanyId]);

  useEffect(() => { load(); }, [load]);

  const custMap = useMemo(() => {
    const m: Record<string, Customer> = {};
    customers.forEach((c) => { m[c.id] = c; });
    return m;
  }, [customers]);

  const nameOf = (i: Interaction) =>
    (i.customer_id && custMap[i.customer_id]?.name) || i.prospect_name || "—";
  const phoneOf = (i: Interaction) =>
    (i.customer_id && custMap[i.customer_id]?.phone) || i.prospect_phone || "";

  /* ---------- Filtering ---------- */

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    const sToday = startOfToday(); const eToday = endOfToday();
    const weekEnd = new Date(eToday); weekEnd.setDate(weekEnd.getDate() + 7);
    const monthEnd = new Date(eToday); monthEnd.setDate(monthEnd.getDate() + 30);

    return items.filter((i) => {
      if (typeF !== "all" && i.type !== typeF) return false;
      if (channelF !== "all" && i.channel !== channelF) return false;
      if (statusF === "vencido") { if (!isOverdue(i)) return false; }
      else if (statusF !== "all" && i.status !== statusF) return false;

      if (periodF !== "all") {
        const ref = i.scheduled_at ? new Date(i.scheduled_at) : null;
        if (!ref) return false;
        if (periodF === "today" && (ref < sToday || ref > eToday)) return false;
        if (periodF === "week" && (ref < sToday || ref > weekEnd)) return false;
        if (periodF === "month" && (ref < sToday || ref > monthEnd)) return false;
      }
      if (term) {
        const hay = `${nameOf(i)} ${i.subject ?? ""} ${i.description ?? ""}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [items, q, typeF, channelF, statusF, periodF, custMap]);

  /* ---------- KPIs ---------- */

  const kpis = useMemo(() => {
    const sToday = startOfToday(); const eToday = endOfToday();
    const todayCount = items.filter((i) =>
      i.scheduled_at && new Date(i.scheduled_at) >= sToday && new Date(i.scheduled_at) <= eToday
    ).length;
    const overdue = items.filter(isOverdue).length;
    const future = items.filter((i) =>
      i.status !== "concluido" && i.scheduled_at && new Date(i.scheduled_at) > eToday
    ).length;
    const visitsToday = items.filter((i) =>
      i.channel === "presencial_externo" &&
      i.scheduled_at && new Date(i.scheduled_at) >= sToday && new Date(i.scheduled_at) <= eToday
    ).length;
    return { todayCount, overdue, future, visitsToday };
  }, [items]);

  /* ---------- Actions ---------- */

  const completeOne = async (id: string) => {
    const { error } = await supabase.from("service_interactions" as any)
      .update({ status: "concluido", completed_at: new Date().toISOString(), last_contact_at: new Date().toISOString() })
      .eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Agendamento concluído.");
    load();
  };

  const checkIn = async (id: string) => {
    const { error } = await supabase.from("service_interactions" as any)
      .update({ check_in_at: new Date().toISOString(), status: "em_andamento" })
      .eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Check-in registrado.");
    load();
  };
  const checkOut = async (id: string) => {
    const { error } = await supabase.from("service_interactions" as any)
      .update({ check_out_at: new Date().toISOString() })
      .eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Check-out registrado.");
    load();
  };

  const removeOne = async (id: string) => {
    if (!canDeleteInteractions) {
      toast.error("Você não tem permissão para excluir agendamentos.");
      return;
    }
    if (!confirm("Excluir este agendamento? Esta ação não pode ser desfeita.")) return;
    const { error } = await supabase.from("service_interactions" as any).delete().eq("id", id);
    if (error) return toast.error(error.message);
    toast.success("Agendamento excluído.");
    load();
  };


  const whatsappLink = (phone: string, name: string, subject: string) => {
    const digits = onlyDigits(phone);
    if (!digits) return null;
    const intl = digits.startsWith("55") ? digits : `55${digits}`;
    const msg = `Olá ${name || ""}, estou entrando em contato sobre ${subject || "seu atendimento"}.`;
    return `https://wa.me/${intl}?text=${encodeURIComponent(msg)}`;
  };

  const visits = filtered.filter((i) => i.channel === "presencial_externo");
  const overdueList = filtered.filter(isOverdue);
  const agendaToday = filtered.filter((i) => {
    if (!i.scheduled_at) return false;
    const d = new Date(i.scheduled_at);
    return d >= startOfToday() && d <= endOfToday();
  });
  const agendaNext = filtered.filter((i) => {
    if (!i.scheduled_at || i.status === "concluido") return false;
    return new Date(i.scheduled_at) > endOfToday();
  });

  /* ---------- Render ---------- */

  return (
    <div className="p-4 md:p-6 space-y-6 max-w-[1600px] mx-auto">
      <div className="flex items-center gap-3 lg:hidden">
        <Link
          to="/app/$slug/orders"
          params={{ slug }}
          aria-label="Voltar para Vendas"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-[#0a84ff] shadow-[0_0_0_0.5px_rgba(0,0,0,0.08),0_2px_8px_rgba(0,0,0,0.08)] transition active:scale-95 active:bg-black/[0.06]"
        >
          <ChevronRight className="h-5 w-5 rotate-180" />
        </Link>
        <h2 className="text-2xl font-bold tracking-tight">Agendamentos</h2>
      </div>
      <nav aria-label="breadcrumb" className="hidden items-center gap-1 text-xs text-muted-foreground lg:flex">
        <Link to="/app/$slug/orders" params={{ slug }} className="hover:text-foreground">Vendas</Link>
        <ChevronRight className="h-3 w-3" />
        <span className="text-foreground">Agendamentos</span>
      </nav>
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="hidden lg:block">
          <h1 className="text-2xl font-bold tracking-tight">Agendamentos</h1>
          <p className="text-sm text-muted-foreground">Centro operacional de contatos, follow-ups e visitas.</p>
        </div>
        <Button onClick={() => setOpenNew(true)} className="gap-2">
          <Plus className="h-4 w-4" /> Novo Agendamento
        </Button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <KpiCard title="Hoje" value={kpis.todayCount} icon={CalendarIcon} tone="default" />
        <KpiCard title="Vencidos" value={kpis.overdue} icon={AlertTriangle} tone="danger" />
        <KpiCard title="Agendamentos futuros" value={kpis.future} icon={Clock} tone="info" />
        <KpiCard title="Visitas hoje" value={kpis.visitsToday} icon={MapPin} tone="warn" />
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="pt-4 grid grid-cols-2 md:grid-cols-6 gap-2">
          <div className="col-span-2 md:col-span-2 relative">
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Buscar cliente, assunto..." value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
          </div>
          <Select value={typeF} onValueChange={(v) => setTypeF(v as any)}>
            <SelectTrigger><SelectValue placeholder="Tipo" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os tipos</SelectItem>
              {Object.entries(TYPE_LABEL).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={channelF} onValueChange={(v) => setChannelF(v as any)}>
            <SelectTrigger><SelectValue placeholder="Canal" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os canais</SelectItem>
              {Object.entries(CHANNEL_LABEL).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={statusF} onValueChange={(v) => setStatusF(v as any)}>
            <SelectTrigger><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os status</SelectItem>
              {Object.entries(STATUS_LABEL).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}
              <SelectItem value="vencido">Vencidos</SelectItem>
            </SelectContent>
          </Select>
          <Select value={periodF} onValueChange={(v) => setPeriodF(v as any)}>
            <SelectTrigger><SelectValue placeholder="Período" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Qualquer período</SelectItem>
              <SelectItem value="today">Hoje</SelectItem>
              <SelectItem value="week">Próximos 7 dias</SelectItem>
              <SelectItem value="month">Próximos 30 dias</SelectItem>
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      {/* Tabs */}
      <Tabs defaultValue="lista" className="space-y-4">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="lista">Lista geral</TabsTrigger>
          <TabsTrigger value="agenda">Agenda</TabsTrigger>
          <TabsTrigger value="visitas">Visitas externas</TabsTrigger>
          <TabsTrigger value="vencidos" className="gap-2">
            Vencidos
            {kpis.overdue > 0 && <Badge variant="destructive" className="h-5 px-1.5">{kpis.overdue}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="clientes">Clientes</TabsTrigger>
        </TabsList>

        <TabsContent value="lista">
          <InteractionList
            loading={loading} items={filtered}
            nameOf={nameOf} phoneOf={phoneOf}
            onComplete={completeOne} onEdit={setEditing} onDelete={canDeleteInteractions ? removeOne : undefined}
            whatsappLink={whatsappLink}
          />
        </TabsContent>

        <TabsContent value="agenda" className="space-y-4">
          <Section title="Atrasados" tone="danger" count={overdueList.length}>
            <InteractionList compact loading={loading} items={overdueList}
              nameOf={nameOf} phoneOf={phoneOf} onComplete={completeOne} onEdit={setEditing} onDelete={canDeleteInteractions ? removeOne : undefined}
              whatsappLink={whatsappLink} />
          </Section>
          <Section title="Hoje" count={agendaToday.length}>
            <InteractionList compact loading={loading} items={agendaToday}
              nameOf={nameOf} phoneOf={phoneOf} onComplete={completeOne} onEdit={setEditing} onDelete={canDeleteInteractions ? removeOne : undefined}
              whatsappLink={whatsappLink} />
          </Section>
          <Section title="Próximos dias" count={agendaNext.length}>
            <InteractionList compact loading={loading} items={agendaNext}
              nameOf={nameOf} phoneOf={phoneOf} onComplete={completeOne} onEdit={setEditing} onDelete={canDeleteInteractions ? removeOne : undefined}
              whatsappLink={whatsappLink} />
          </Section>
        </TabsContent>

        <TabsContent value="visitas">
          <VisitsList items={visits} loading={loading} nameOf={nameOf} phoneOf={phoneOf}
            onCheckIn={checkIn} onCheckOut={checkOut} onEdit={setEditing} onDelete={canDeleteInteractions ? removeOne : undefined} />
        </TabsContent>

        <TabsContent value="vencidos">
          <InteractionList loading={loading} items={overdueList}
            nameOf={nameOf} phoneOf={phoneOf} onComplete={completeOne} onEdit={setEditing} onDelete={canDeleteInteractions ? removeOne : undefined}
            whatsappLink={whatsappLink} highlightOverdue />
        </TabsContent>

        <TabsContent value="clientes">
          <ClientsTab customers={customers} items={items} onOpen={setTimelineCustomer} />
        </TabsContent>
      </Tabs>

      {/* New / Edit dialog */}
      <InteractionDialog
        open={openNew || !!editing}
        onClose={() => { setOpenNew(false); setEditing(null); }}
        onSaved={() => { setOpenNew(false); setEditing(null); load(); }}
        companyId={currentCompanyId ?? ""}
        userId={user?.id ?? null}
        customers={customers}
        editing={editing}
      />

      {/* Timeline 360 */}
      <TimelineDialog
        customer={timelineCustomer}
        items={items}
        onClose={() => setTimelineCustomer(null)}
      />
    </div>
  );
}

/* ---------- Subcomponents ---------- */

function KpiCard({ title, value, icon: Icon, tone }: {
  title: string; value: number; icon: any; tone: "default" | "danger" | "info" | "warn";
}) {
  const toneClass = {
    default: "text-foreground",
    danger: "text-destructive",
    info: "text-blue-600 dark:text-blue-400",
    warn: "text-amber-600 dark:text-amber-400",
  }[tone];
  return (
    <Card>
      <CardContent className="p-4 flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">{title}</p>
          <p className={cn("text-2xl font-bold mt-1", toneClass)}>{value}</p>
        </div>
        <Icon className={cn("h-8 w-8 opacity-60", toneClass)} />
      </CardContent>
    </Card>
  );
}

function Section({ title, count, tone, children }: { title: string; count: number; tone?: "danger"; children: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <h3 className={cn("text-sm font-semibold", tone === "danger" && "text-destructive")}>{title}</h3>
        <Badge variant="outline">{count}</Badge>
      </div>
      {children}
    </div>
  );
}

function InteractionList({
  items, loading, nameOf, phoneOf, onComplete, onEdit, onDelete, whatsappLink, compact, highlightOverdue,
}: {
  items: Interaction[]; loading: boolean;
  nameOf: (i: Interaction) => string; phoneOf: (i: Interaction) => string;
  onComplete: (id: string) => void; onEdit: (i: Interaction) => void;
  onDelete?: (id: string) => void;
  whatsappLink: (phone: string, name: string, subject: string) => string | null;
  compact?: boolean; highlightOverdue?: boolean;
}) {
  if (loading) {
    return <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>;
  }
  if (!items.length) {
    return <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">Nenhum agendamento.</CardContent></Card>;
  }

  return (
    <>
      {/* Desktop */}
      <Card className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Cliente</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Canal</TableHead>
              <TableHead>Próx. contato</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((i) => {
              const overdue = isOverdue(i);
              const phone = phoneOf(i);
              const wpp = phone ? whatsappLink(phone, nameOf(i), i.subject || "") : null;
              return (
                <TableRow key={i.id} className={cn(highlightOverdue && overdue && "bg-destructive/5")}>
                  <TableCell>
                    <div className="font-medium">{nameOf(i)}</div>
                    {i.subject && <div className="text-xs text-muted-foreground">{i.subject}</div>}
                  </TableCell>
                  <TableCell><Badge variant="outline">{TYPE_LABEL[i.type]}</Badge></TableCell>
                  <TableCell className="text-sm">{CHANNEL_LABEL[i.channel]}</TableCell>
                  <TableCell className="text-sm">
                    {fmtDateTime(i.scheduled_at)}
                    {overdue && <div className="text-xs text-destructive font-medium">{daysAgo(i.scheduled_at)}d atraso</div>}
                  </TableCell>
                  <TableCell>
                    <Badge variant={statusVariant(i)} className={statusClass(i)}>
                      {overdue ? "Vencido" : STATUS_LABEL[i.status]}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      {phone && (
                        <Button size="icon" variant="ghost" asChild title="Ligar">
                          <a href={`tel:${onlyDigits(phone)}`}><Phone className="h-4 w-4" /></a>
                        </Button>
                      )}
                      {wpp && (
                        <Button size="icon" variant="ghost" asChild title="WhatsApp">
                          <a href={wpp} target="_blank" rel="noreferrer"><MessageCircle className="h-4 w-4 text-emerald-600" /></a>
                        </Button>
                      )}
                      {i.status !== "concluido" && (
                        <Button size="icon" variant="ghost" onClick={() => onComplete(i.id)} title="Concluir">
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        </Button>
                      )}
                      <Button size="icon" variant="ghost" onClick={() => onEdit(i)} title="Editar">
                        <Pencil className="h-4 w-4" />
                      </Button>
                      {onDelete && (
                        <Button size="icon" variant="ghost" onClick={() => onDelete(i.id)} title="Excluir">
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>

      {/* Mobile cards */}
      <div className="md:hidden space-y-2">
        {items.map((i) => {
          const overdue = isOverdue(i);
          const phone = phoneOf(i);
          const wpp = phone ? whatsappLink(phone, nameOf(i), i.subject || "") : null;
          return (
            <Card key={i.id} className={cn(overdue && "border-destructive/50")}>
              <CardContent className="p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium truncate">{nameOf(i)}</div>
                    {i.subject && <div className="text-xs text-muted-foreground truncate">{i.subject}</div>}
                  </div>
                  <Badge variant={statusVariant(i)} className={statusClass(i)}>
                    {overdue ? "Vencido" : STATUS_LABEL[i.status]}
                  </Badge>
                </div>
                <div className="text-xs text-muted-foreground flex flex-wrap gap-2">
                  <span>{TYPE_LABEL[i.type]} · {CHANNEL_LABEL[i.channel]}</span>
                  <span>· {fmtDateTime(i.scheduled_at)}</span>
                </div>
                <div className="flex gap-1 pt-1">
                  {phone && <Button size="sm" variant="outline" asChild className="flex-1"><a href={`tel:${onlyDigits(phone)}`}><Phone className="h-3.5 w-3.5 mr-1" />Ligar</a></Button>}
                  {wpp && <Button size="sm" variant="outline" asChild className="flex-1"><a href={wpp} target="_blank" rel="noreferrer"><MessageCircle className="h-3.5 w-3.5 mr-1 text-emerald-600" />WhatsApp</a></Button>}
                  {i.status !== "concluido" && <Button size="sm" variant="outline" onClick={() => onComplete(i.id)}><CheckCircle2 className="h-3.5 w-3.5" /></Button>}
                  <Button size="sm" variant="outline" onClick={() => onEdit(i)}><Pencil className="h-3.5 w-3.5" /></Button>
                  {onDelete && <Button size="sm" variant="outline" onClick={() => onDelete(i.id)}><Trash2 className="h-3.5 w-3.5 text-destructive" /></Button>}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </>
  );
}

function VisitsList({ items, loading, nameOf, phoneOf, onCheckIn, onCheckOut, onEdit, onDelete }: {
  items: Interaction[]; loading: boolean;
  nameOf: (i: Interaction) => string; phoneOf: (i: Interaction) => string;
  onCheckIn: (id: string) => void; onCheckOut: (id: string) => void;
  onEdit: (i: Interaction) => void;
  onDelete?: (id: string) => void;
}) {
  if (loading) return <Skeleton className="h-32 w-full" />;
  if (!items.length) return <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">Sem visitas externas no filtro.</CardContent></Card>;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {items.map((i) => (
        <Card key={i.id}>
          <CardContent className="p-4 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-semibold">{nameOf(i)}</div>
                <div className="text-xs text-muted-foreground">{fmtDateTime(i.scheduled_at)}</div>
              </div>
              <Badge variant={isOverdue(i) ? "destructive" : "outline"}>
                {isOverdue(i) ? "Atrasada" : STATUS_LABEL[i.status]}
              </Badge>
            </div>
            {i.visit_address && (
              <div className="text-sm flex items-start gap-2">
                <MapPin className="h-4 w-4 mt-0.5 text-muted-foreground shrink-0" />
                <a className="hover:underline" target="_blank" rel="noreferrer"
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(i.visit_address)}`}>
                  {i.visit_address}
                </a>
              </div>
            )}
            <div className="text-xs text-muted-foreground">
              Check-in: {fmtDateTime(i.check_in_at)} · Check-out: {fmtDateTime(i.check_out_at)}
            </div>
            <div className="flex gap-2 pt-1 flex-wrap">
              {!i.check_in_at && <Button size="sm" onClick={() => onCheckIn(i.id)}><LogIn className="h-4 w-4 mr-1" />Check-in</Button>}
              {i.check_in_at && !i.check_out_at && <Button size="sm" variant="secondary" onClick={() => onCheckOut(i.id)}><LogOutIcon className="h-4 w-4 mr-1" />Check-out</Button>}
              {phoneOf(i) && (
                <Button size="sm" variant="outline" asChild>
                  <a href={`tel:${onlyDigits(phoneOf(i))}`}><Phone className="h-4 w-4 mr-1" />Ligar</a>
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => onEdit(i)}><Pencil className="h-4 w-4" /></Button>
              {onDelete && <Button size="sm" variant="ghost" onClick={() => onDelete(i.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function ClientsTab({ customers, items, onOpen }: {
  customers: Customer[]; items: Interaction[]; onOpen: (c: Customer) => void;
}) {
  const [q, setQ] = useState("");
  const counts = useMemo(() => {
    const m: Record<string, { total: number; open: number; overdue: number; last: string | null }> = {};
    items.forEach((i) => {
      if (!i.customer_id) return;
      const e = m[i.customer_id] || { total: 0, open: 0, overdue: 0, last: null };
      e.total++;
      if (i.status !== "concluido") e.open++;
      if (isOverdue(i)) e.overdue++;
      if (!e.last || new Date(i.created_at) > new Date(e.last)) e.last = i.created_at;
      m[i.customer_id] = e;
    });
    return m;
  }, [items]);

  const list = customers
    .filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (counts[b.id]?.total ?? 0) - (counts[a.id]?.total ?? 0));

  return (
    <div className="space-y-3">
      <div className="relative max-w-md">
        <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input placeholder="Buscar cliente..." value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
      </div>
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Cliente</TableHead>
              <TableHead className="text-center">Total</TableHead>
              <TableHead className="text-center">Abertos</TableHead>
              <TableHead className="text-center">Vencidos</TableHead>
              <TableHead>Último contato</TableHead>
              <TableHead></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.slice(0, 200).map((c) => {
              const k = counts[c.id] || { total: 0, open: 0, overdue: 0, last: null };
              return (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.name}</TableCell>
                  <TableCell className="text-center">{k.total}</TableCell>
                  <TableCell className="text-center">{k.open}</TableCell>
                  <TableCell className="text-center">
                    {k.overdue > 0 ? <Badge variant="destructive">{k.overdue}</Badge> : "—"}
                  </TableCell>
                  <TableCell className="text-sm">{fmtDate(k.last)}</TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" onClick={() => onOpen(c)}>
                      <History className="h-4 w-4 mr-1" /> Timeline
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
            {!list.length && (
              <TableRow><TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">Nenhum cliente.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

function TimelineDialog({ customer, items, onClose }: {
  customer: Customer | null; items: Interaction[]; onClose: () => void;
}) {
  if (!customer) return null;
  const list = items
    .filter((i) => i.customer_id === customer.id)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  return (
    <Dialog open={!!customer} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{customer.name}</DialogTitle>
          <DialogDescription>Histórico completo de agendamentos.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto space-y-3 pr-2">
          {list.length === 0 && <p className="text-sm text-muted-foreground text-center py-6">Sem registros.</p>}
          {list.map((i) => (
            <div key={i.id} className="border-l-2 border-primary/30 pl-3 py-1">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>{fmtDateTime(i.created_at)}</span>
                <Badge variant="outline" className="h-5">{TYPE_LABEL[i.type]}</Badge>
                <Badge variant="outline" className="h-5">{CHANNEL_LABEL[i.channel]}</Badge>
                <Badge variant={statusVariant(i)} className={cn("h-5", statusClass(i))}>
                  {isOverdue(i) ? "Vencido" : STATUS_LABEL[i.status]}
                </Badge>
              </div>
              {i.subject && <div className="text-sm font-medium mt-1">{i.subject}</div>}
              {i.description && <div className="text-sm text-muted-foreground whitespace-pre-wrap">{i.description}</div>}
              {i.result && <div className="text-xs mt-1">Resultado: <span className="font-medium">{RESULT_LABEL[i.result]}</span></div>}
              {i.scheduled_at && <div className="text-xs text-muted-foreground">Próx.: {fmtDateTime(i.scheduled_at)}</div>}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Create / Edit dialog ---------- */

function InteractionDialog({
  open, onClose, onSaved, companyId, userId, customers, editing,
}: {
  open: boolean; onClose: () => void; onSaved: () => void;
  companyId: string; userId: string | null;
  customers: Customer[]; editing: Interaction | null;
}) {
  const [busy, setBusy] = useState(false);
  const [customerId, setCustomerId] = useState<string>("");
  const [prospectName, setProspectName] = useState("");
  const [prospectPhone, setProspectPhone] = useState("");
  const [type, setType] = useState<SType>("venda");
  const [channel, setChannel] = useState<SChannel>("telefone");
  const [status, setStatus] = useState<SStatus>("aberto");
  const [result, setResult] = useState<SResult | "">("");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [visitAddress, setVisitAddress] = useState("");

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setCustomerId(editing.customer_id ?? "");
      setProspectName(editing.prospect_name ?? "");
      setProspectPhone(editing.prospect_phone ?? "");
      setType(editing.type); setChannel(editing.channel); setStatus(editing.status);
      setResult(editing.result ?? "");
      setSubject(editing.subject ?? ""); setDescription(editing.description ?? "");
      setScheduledAt(editing.scheduled_at ? editing.scheduled_at.slice(0, 16) : "");
      setVisitAddress(editing.visit_address ?? "");
    } else {
      setCustomerId(""); setProspectName(""); setProspectPhone("");
      setType("venda"); setChannel("telefone"); setStatus("aberto"); setResult("");
      setSubject(""); setDescription(""); setScheduledAt(""); setVisitAddress("");
    }
  }, [open, editing]);

  const save = async () => {
    if (!companyId) return;
    if (!customerId && !prospectName.trim()) {
      toast.error("Informe um cliente ou nome do prospect.");
      return;
    }
    setBusy(true);
    const payload: any = {
      company_id: companyId,
      customer_id: customerId || null,
      prospect_name: customerId ? null : prospectName.trim() || null,
      prospect_phone: customerId ? null : prospectPhone.trim() || null,
      type, channel, status,
      result: result || null,
      subject: subject.trim() || null,
      description: description.trim() || null,
      scheduled_at: scheduledAt ? new Date(scheduledAt).toISOString() : null,
      visit_address: channel === "presencial_externo" ? (visitAddress.trim() || null) : null,
    };
    if (status === "concluido") {
      payload.completed_at = new Date().toISOString();
      payload.last_contact_at = new Date().toISOString();
    }
    let error;
    if (editing) {
      ({ error } = await supabase.from("service_interactions" as any).update(payload).eq("id", editing.id));
    } else {
      payload.assigned_to = userId;
      payload.created_by = userId;
      payload.last_contact_at = new Date().toISOString();
      ({ error } = await supabase.from("service_interactions" as any).insert(payload));
    }
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(editing ? "Agendamento atualizado." : "Agendamento registrado.");
    onSaved();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? "Editar agendamento" : "Novo agendamento"}</DialogTitle>
          <DialogDescription>Registre o contato, agende retornos e acompanhe o pipeline.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 py-2">
          <div className="grid md:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium">Cliente</label>
              <Select value={customerId || "none"} onValueChange={(v) => setCustomerId(v === "none" ? "" : v)}>
                <SelectTrigger><SelectValue placeholder="Selecionar cliente" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">— Prospect (sem cadastro) —</SelectItem>
                  {customers.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {!customerId && (
              <div className="grid grid-cols-2 gap-2">
                <Input placeholder="Nome do prospect" value={prospectName} onChange={(e) => setProspectName(e.target.value)} />
                <Input placeholder="Telefone" value={prospectPhone} onChange={(e) => setProspectPhone(e.target.value)} />
              </div>
            )}
          </div>

          <div className="grid md:grid-cols-3 gap-3">
            <Select value={type} onValueChange={(v) => setType(v as SType)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(TYPE_LABEL).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={channel} onValueChange={(v) => setChannel(v as SChannel)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(CHANNEL_LABEL).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={status} onValueChange={(v) => setStatus(v as SStatus)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(STATUS_LABEL).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
            </Select>
          </div>

          <Input placeholder="Assunto" value={subject} onChange={(e) => setSubject(e.target.value)} />
          <Textarea placeholder="Descrição do agendamento" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />

          <div className="grid md:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium">Próximo contato</label>
              <Input type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-medium">Resultado</label>
              <Select value={result || "none"} onValueChange={(v) => setResult(v === "none" ? "" : v as SResult)}>
                <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">—</SelectItem>
                  {Object.entries(RESULT_LABEL).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          {channel === "presencial_externo" && (
            <div>
              <label className="text-xs font-medium">Endereço da visita</label>
              <Input placeholder="Endereço completo" value={visitAddress} onChange={(e) => setVisitAddress(e.target.value)} />
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {editing ? "Salvar" : "Criar agendamento"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
