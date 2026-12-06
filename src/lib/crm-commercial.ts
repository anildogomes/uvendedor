import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

/* =========================================================
   CRM Comercial — biblioteca de domínio da página de Agendamentos.

   Regras de negócio que vivem aqui (e não na tela):
   - Situação efetiva ("vencido") é derivada pelo banco (view crm_appointments)
     a partir do horário previsto e da hora atual — nada é atualizado à mão.
   - Filtros e paginação são aplicados no banco (PostgREST), nunca no navegador.
   - Isolamento por empresa é feito por RLS; a interface apenas escolhe o que
     pedir, mas nunca amplia o que o banco devolve.
   ========================================================= */

export type Appointment = Database["public"]["Views"]["crm_appointments"]["Row"];
export type Prospect = Database["public"]["Tables"]["crm_prospects"]["Row"];
export type InteractionHistory = Database["public"]["Tables"]["service_interaction_history"]["Row"];
export type ProspectHistory = Database["public"]["Tables"]["crm_prospect_history"]["Row"];

export type Seller = {
  user_id: string;
  name: string;
  email: string | null;
  role: string;
  is_manager: boolean;
  seller_type: "interno" | "externo" | null;
};

export type CompanyInfo = { id: string; name: string; timezone: string };

/* ---------- Rótulos ---------- */

export const CHANNEL_LABEL: Record<string, string> = {
  whatsapp: "WhatsApp",
  telefone: "Telefone",
  redes_sociais: "Redes sociais",
  presencial: "Presencial",
  presencial_interno: "Presencial",
  presencial_externo: "Presencial",
};

export const CHANNEL_OPTIONS = [
  { value: "whatsapp", label: "WhatsApp" },
  { value: "telefone", label: "Telefone" },
  { value: "redes_sociais", label: "Redes sociais" },
  { value: "presencial", label: "Presencial" },
];

export const SELLER_TYPE_LABEL: Record<string, string> = {
  interno: "Vendedor interno",
  externo: "Vendedor externo",
};

export const VISIT_LOCATION_LABEL: Record<string, string> = {
  empresa: "Na distribuidora",
  cliente: "No estabelecimento do cliente",
};

export const STATUS_LABEL: Record<string, string> = {
  aberto: "Aberto",
  em_andamento: "Em andamento",
  aguardando_retorno: "Aguardando retorno",
  concluido: "Concluído",
  cancelado: "Cancelado",
  vencido: "Vencido",
};

export const RESULT_LABEL: Record<string, string> = {
  contato_realizado: "Contato realizado com sucesso",
  sem_resposta: "Cliente não respondeu",
  nao_conseguiu_contato: "Não conseguiu contato",
  interessado: "Cliente demonstrou interesse",
  solicitou_cotacao: "Cliente solicitou cotação",
  negociando: "Negociação em andamento",
  venda_concluida: "Venda concretizada",
  nao_interessado: "Cliente sem interesse",
  retornar_depois: "Retornar posteriormente",
};

export const RESULT_OPTIONS = Object.entries(RESULT_LABEL).map(([value, label]) => ({ value, label }));

export const TYPE_LABEL: Record<string, string> = {
  venda: "Venda",
  financeiro: "Financeiro",
  suporte: "Suporte",
  prospeccao: "Prospecção",
  atendimento: "Atendimento a cliente",
};

export const PROSPECT_STATUS_LABEL: Record<string, string> = {
  novo: "Novo prospect",
  primeiro_contato: "Primeiro contato realizado",
  em_negociacao: "Em negociação",
  aguardando_retorno: "Aguardando retorno",
  convertido: "Convertido em cliente",
  sem_interesse: "Sem interesse",
  perdido: "Perdido",
};

export const PROSPECT_STATUS_OPTIONS = Object.entries(PROSPECT_STATUS_LABEL).map(([value, label]) => ({
  value,
  label,
}));

export const PROSPECT_IN_PROGRESS = ["novo", "primeiro_contato", "em_negociacao", "aguardando_retorno"];

export const SUBJECT_SUGGESTIONS = [
  "Apresentação comercial",
  "Negociação de preços",
  "Cotação de produtos",
  "Acompanhamento de pedido",
  "Pós-venda",
  "Cobrança",
  "Recuperação de cliente",
  "Atualização cadastral",
  "Prospecção",
  "Outros",
];

export const HISTORY_ACTION_LABEL: Record<string, string> = {
  criado: "Atendimento criado",
  atualizado: "Registro editado",
  reagendado: "Reagendado",
  concluido: "Concluído",
  cancelado: "Cancelado",
  resultado_registrado: "Resultado registrado",
  follow_up_criado: "Retorno agendado",
  follow_up_cancelado: "Retorno cancelado",
  convertido: "Convertido em cliente",
};

/* ---------- Paleta (identidade Uvendedor / iOS) ---------- */

export const PALETTE = {
  blue: "#0a84ff",
  green: "#30d158",
  yellow: "#ff9f0a",
  red: "#ff3b30",
  gray: "#8e8e93",
  purple: "#5e5ce6",
};

/* ---------- Situação efetiva e cores da agenda ---------- */

export type AgendaTone = "agendado" | "proximo" | "vencido" | "concluido" | "cancelado";

/**
 * Cor da agenda:
 *   azul    = agendado
 *   amarelo = próximo do horário (até 60 min)
 *   vermelho= vencido
 *   verde   = concluído
 *   cinza   = cancelado
 */
export function agendaTone(row: { status_derived?: string | null; status?: string | null; scheduled_at?: string | null }): AgendaTone {
  const status = row.status_derived ?? row.status ?? "aberto";
  if (status === "concluido") return "concluido";
  if (status === "cancelado") return "cancelado";
  if (status === "vencido") return "vencido";
  if (row.scheduled_at) {
    const diff = new Date(row.scheduled_at).getTime() - Date.now();
    if (diff > 0 && diff <= 60 * 60 * 1000) return "proximo";
  }
  return "agendado";
}

export function agendaToneColor(tone: AgendaTone): string {
  switch (tone) {
    case "concluido":
      return PALETTE.green;
    case "vencido":
      return PALETTE.red;
    case "proximo":
      return PALETTE.yellow;
    case "cancelado":
      return PALETTE.gray;
    default:
      return PALETTE.blue;
  }
}

export function agendaToneLabel(tone: AgendaTone): string {
  switch (tone) {
    case "concluido":
      return "Concluído";
    case "vencido":
      return "Vencido";
    case "proximo":
      return "Próximo do horário";
    case "cancelado":
      return "Cancelado";
    default:
      return "Agendado";
  }
}

/* ---------- Datas e fuso da empresa ---------- */

export function tzOffsetMs(timeZone: string, date: Date): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = dtf.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) map[part.type] = part.value;
  const asUTC = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour) % 24,
    Number(map.minute),
    Number(map.second),
  );
  return asUTC - date.getTime();
}

/** Converte "AAAA-MM-DD" + "HH:MM" (hora local da empresa) em ISO UTC. */
export function zonedToUtc(dateStr: string, timeStr: string, timeZone: string): string {
  if (!dateStr) return "";
  const time = timeStr || "09:00";
  const naive = Date.UTC(
    Number(dateStr.slice(0, 4)),
    Number(dateStr.slice(5, 7)) - 1,
    Number(dateStr.slice(8, 10)),
    Number(time.slice(0, 2)),
    Number(time.slice(3, 5)),
    0,
  );
  let ts = naive - tzOffsetMs(timeZone, new Date(naive));
  ts = naive - tzOffsetMs(timeZone, new Date(ts));
  return new Date(ts).toISOString();
}

/** "AAAA-MM-DD" da data local da empresa. */
export function localDate(timeZone: string, date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) map[part.type] = part.value;
  return `${map.year}-${map.month}-${map.day}`;
}

export function addDays(dateStr: string, days: number): string {
  const base = new Date(`${dateStr}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function fmtDateTime(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone,
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return "—";
  }
}

export function fmtDate(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return "—";
  }
}

export function fmtTime(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("pt-BR", { timeZone, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  } catch {
    return "—";
  }
}

/** Tempo de atraso legível ("2h15", "3 dias"). */
export function atrasoLabel(iso: string | null | undefined): string {
  if (!iso) return "—";
  const diff = Date.now() - new Date(iso).getTime();
  if (diff <= 0) return "—";
  const minutes = Math.floor(diff / 60000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h${String(minutes % 60).padStart(2, "0")}`;
  const days = Math.floor(hours / 24);
  return `${days} dia${days === 1 ? "" : "s"}`;
}

/* ---------- Filtros ---------- */

export type SituacaoFilter = "todos" | "pendente" | "aberto" | "em_andamento" | "aguardando_retorno" | "vencido" | "concluido" | "cancelado";
export type PeriodoFilter = "todos" | "hoje" | "semana" | "mes";
export type TipoFiltro = "todos" | "atendimento" | "retorno";

export const SITUACAO_OPTIONS: { value: SituacaoFilter; label: string }[] = [
  { value: "todos", label: "Todas as situações" },
  { value: "pendente", label: "Pendentes" },
  { value: "aberto", label: "Aberto" },
  { value: "em_andamento", label: "Em andamento" },
  { value: "aguardando_retorno", label: "Aguardando retorno" },
  { value: "vencido", label: "Vencido" },
  { value: "concluido", label: "Concluído" },
  { value: "cancelado", label: "Cancelado" },
];

export const PERIODO_OPTIONS: { value: PeriodoFilter; label: string }[] = [
  { value: "todos", label: "Todo o período" },
  { value: "hoje", label: "Hoje" },
  { value: "semana", label: "Esta semana" },
  { value: "mes", label: "Este mês" },
];

export const TIPO_OPTIONS: { value: TipoFiltro; label: string }[] = [
  { value: "todos", label: "Todos os registros" },
  { value: "atendimento", label: "Atendimentos" },
  { value: "retorno", label: "Retornos (follow-up)" },
];

export type CrmFilters = {
  companyId: string;
  q: string;
  vendedor: string;
  tipoVendedor: string;
  canal: string;
  situacao: SituacaoFilter;
  periodo: PeriodoFilter;
  tipo: TipoFiltro;
};

export function defaultFilters(companyId: string): CrmFilters {
  return {
    companyId,
    q: "",
    vendedor: "todos",
    tipoVendedor: "todos",
    canal: "todos",
    situacao: "todos",
    periodo: "todos",
    tipo: "todos",
  };
}

export type PeriodBounds = { start_at: string; end_at: string };

/** Limites do período pedidos ao banco (respeita o fuso configurado da empresa). */
export async function periodBounds(
  companyId: string,
  period: "dia" | "semana" | "mes",
  anchor?: string,
): Promise<PeriodBounds | null> {
  const { data, error } = await supabase.rpc("crm_period_bounds", {
    p_company: companyId,
    p_period: period,
    p_anchor: anchor ?? null,
  });
  if (error) {
    console.error("[CRM] Erro ao calcular limites do período:", error.message);
    return null;
  }
  const row = (data as PeriodBounds[] | null)?.[0];
  return row ?? null;
}

function sanitizeSearch(term: string): string {
  return term.replace(/[,()*%]/g, " ").trim();
}

/**
 * Aplica os filtros ativos na consulta (no banco).
 * `window` restringe o período; `dateColumn` escolhe a coluna comparada.
 */
export function applyAppointmentFilters(
  query: any,
  filters: CrmFilters,
  window?: { start?: string | null; end?: string | null; dateColumn?: "scheduled_at" | "completed_at" } | null,
) {
  const column = window?.dateColumn ?? "scheduled_at";
  let q = query.eq("company_id", filters.companyId);

  if (filters.vendedor && filters.vendedor !== "todos") q = q.eq("assigned_to", filters.vendedor);
  if (filters.tipoVendedor && filters.tipoVendedor !== "todos") q = q.eq("seller_type", filters.tipoVendedor);
  if (filters.canal && filters.canal !== "todos") q = q.eq("channel", filters.canal);

  if (filters.situacao === "pendente") {
    q = q.in("status_derived", ["aberto", "em_andamento", "aguardando_retorno"]);
  } else if (filters.situacao !== "todos") {
    q = q.eq("status_derived", filters.situacao);
  }

  if (filters.tipo === "atendimento") q = q.is("follow_up_of", null);
  if (filters.tipo === "retorno") q = q.not("follow_up_of", "is", null);

  const term = sanitizeSearch(filters.q);
  if (term) {
    q = q.or(
      `customer_name.ilike.%${term}%,customer_phone.ilike.%${term}%,description.ilike.%${term}%,subject.ilike.%${term}%,prospect_name.ilike.%${term}%`,
    );
  }

  if (window?.start) q = q.gte(column, window.start);
  if (window?.end) q = q.lt(column, window.end);

  return q;
}

export type AppointmentQueryOptions = {
  filters: CrmFilters;
  window?: { start?: string | null; end?: string | null; dateColumn?: "scheduled_at" | "completed_at" } | null;
  limit?: number;
  offset?: number;
  count?: boolean;
  order?: "asc" | "desc";
};

export type AppointmentPage = { rows: Appointment[]; count: number };

export async function fetchAppointments(options: AppointmentQueryOptions): Promise<AppointmentPage> {
  const { filters, window, limit = 50, offset = 0, count = false, order = "asc" } = options;
  let query = supabase.from("crm_appointments").select("*", count ? { count: "exact" } : undefined);
  query = applyAppointmentFilters(query, filters, window);
  query = query.order("scheduled_at", { ascending: order === "asc", nullsFirst: false }).range(offset, offset + limit - 1);
  const { data, error, count: total } = await query;
  if (error) {
    console.error("[CRM] Erro ao carregar atendimentos:", error.message);
    throw error;
  }
  return { rows: (data as Appointment[]) ?? [], count: total ?? 0 };
}

/** Contagem no banco (head + count exato) para um recorte de KPI. */
export async function countAppointments(
  filters: CrmFilters,
  window?: { start?: string | null; end?: string | null; dateColumn?: "scheduled_at" | "completed_at" } | null,
  extra?: (query: any) => any,
): Promise<number> {
  let query = supabase.from("crm_appointments").select("id", { count: "exact", head: true });
  query = applyAppointmentFilters(query, filters, window);
  if (extra) query = extra(query);
  const { count, error } = await query;
  if (error) {
    console.error("[CRM] Erro ao contar atendimentos:", error.message);
    return 0;
  }
  return count ?? 0;
}

/* ---------- Consultas de apoio ---------- */

export async function fetchCompany(companyId: string): Promise<CompanyInfo> {
  const { data, error } = await supabase
    .from("companies")
    .select("id,name,timezone")
    .eq("id", companyId)
    .maybeSingle();
  if (error) console.error("[CRM] Erro ao carregar empresa:", error.message);
  return {
    id: companyId,
    name: data?.name ?? "Empresa",
    timezone: data?.timezone || "America/Fortaleza",
  };
}

/** Vendedores da empresa (nome + perfil interno/externo). */
export async function fetchSellers(companyId: string): Promise<Seller[]> {
  const { data, error } = await supabase.rpc("crm_company_sellers", { p_company: companyId });
  if (error) {
    console.error("[CRM] Erro ao carregar vendedores:", error.message);
    return [];
  }
  return (data as Seller[]) ?? [];
}

export type CustomerOption = {
  id: string;
  name: string;
  trade_name: string | null;
  document: string | null;
  phone: string | null;
  city: string | null;
};

/** Busca clientes da empresa por nome, razão social, telefone ou CNPJ. */
export async function searchCustomers(companyId: string, term: string, limit = 20): Promise<CustomerOption[]> {
  const clean = sanitizeSearch(term);
  let query = supabase
    .from("customers")
    .select("id,name,trade_name,document,phone,city")
    .eq("company_id", companyId);
  if (clean) {
    query = query.or(
      `name.ilike.%${clean}%,trade_name.ilike.%${clean}%,document.ilike.%${clean}%,phone.ilike.%${clean}%`,
    );
  }
  const { data, error } = await query.order("name", { ascending: true }).limit(limit);
  if (error) {
    console.error("[CRM] Erro ao buscar clientes:", error.message);
    return [];
  }
  return (data as CustomerOption[]) ?? [];
}

/* ---------- Prospecção ---------- */

export type ProspectQueryOptions = {
  companyId: string;
  status?: string;
  q?: string;
  limit?: number;
  offset?: number;
  count?: boolean;
};

export async function fetchProspects(options: ProspectQueryOptions): Promise<{ rows: Prospect[]; count: number }> {
  const { companyId, status, q, limit = 50, offset = 0, count = false } = options;
  let query = supabase.from("crm_prospects").select("*", count ? { count: "exact" } : undefined).eq("company_id", companyId);
  if (status && status !== "todos") {
    if (status === "andamento") query = query.in("status", PROSPECT_IN_PROGRESS as any);
    else query = query.eq("status", status as any);
  }
  const term = sanitizeSearch(q ?? "");
  if (term) {
    query = query.or(
      `company_name.ilike.%${term}%,contact_name.ilike.%${term}%,phone.ilike.%${term}%,whatsapp.ilike.%${term}%,city.ilike.%${term}%`,
    );
  }
  const { data, error, count: total } = await query
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) {
    console.error("[CRM] Erro ao carregar prospecções:", error.message);
    throw error;
  }
  return { rows: (data as Prospect[]) ?? [], count: total ?? 0 };
}

export async function fetchProspectHistory(prospectId: string): Promise<ProspectHistory[]> {
  const { data, error } = await supabase
    .from("crm_prospect_history")
    .select("*")
    .eq("prospect_id", prospectId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) console.error("[CRM] Erro ao carregar histórico da prospecção:", error.message);
  return (data as ProspectHistory[]) ?? [];
}

/* ---------- Histórico ---------- */

export async function fetchInteractionHistory(interactionIds: string[]): Promise<InteractionHistory[]> {
  if (!interactionIds.length) return [];
  const { data, error } = await supabase
    .from("service_interaction_history")
    .select("*")
    .in("interaction_id", interactionIds)
    .order("created_at", { ascending: false })
    .limit(300);
  if (error) console.error("[CRM] Erro ao carregar histórico:", error.message);
  return (data as InteractionHistory[]) ?? [];
}

/* ---------- Notificações internas ---------- */

export type CrmNotification = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  interaction_id: string | null;
  read_at: string | null;
  created_at: string;
};

export async function fetchNotifications(companyId: string, userId: string): Promise<CrmNotification[]> {
  const { data, error } = await supabase
    .from("crm_notifications")
    .select("id,type,title,body,interaction_id,read_at,created_at")
    .eq("company_id", companyId)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) console.error("[CRM] Erro ao carregar notificações:", error.message);
  return (data as CrmNotification[]) ?? [];
}

export type CrmAlert = {
  id: string;
  interaction_id: string;
  type: "vencido" | "imediato" | "hoje";
  title: string;
  body: string | null;
  scheduled_at: string;
  user_id: string;
  delay_minutes: number;
};

/** Alertas calculados no banco (vencidos, próximos do horário e retornos de hoje). */
export async function fetchAlerts(companyId: string): Promise<CrmAlert[]> {
  const { data, error } = await supabase.rpc("crm_alerts", { p_company: companyId });
  if (error) {
    console.error("[CRM] Erro ao carregar alertas:", error.message);
    return [];
  }
  return (data as CrmAlert[]) ?? [];
}

export async function markNotificationsRead(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const { error } = await supabase
    .from("crm_notifications")
    .update({ read_at: new Date().toISOString() })
    .in("id", ids)
    .is("read_at", null);
  if (error) console.error("[CRM] Erro ao marcar notificações como lidas:", error.message);
}

/* ---------- Follow-up: classificação por balde ---------- */

export type FollowUpBucket = "vencidos" | "hoje" | "amanha" | "proximos7" | "futuros";

export const FOLLOW_UP_BUCKETS: { value: FollowUpBucket; label: string }[] = [
  { value: "vencidos", label: "Vencidos" },
  { value: "hoje", label: "Hoje" },
  { value: "amanha", label: "Amanhã" },
  { value: "proximos7", label: "Próximos 7 dias" },
  { value: "futuros", label: "Futuros" },
];

export function followUpBucket(
  row: { scheduled_at?: string | null; status_derived?: string | null; status?: string | null },
  today: string,
): FollowUpBucket {
  const status = row.status_derived ?? row.status ?? "aberto";
  if (status === "vencido") return "vencidos";
  if (!row.scheduled_at) return "futuros";
  const day = localDate("UTC", new Date(row.scheduled_at));
  if (day === today) return "hoje";
  if (day === addDays(today, 1)) return "amanha";
  if (day >= addDays(today, 2) && day <= addDays(today, 7)) return "proximos7";
  return "futuros";
}

/* ---------- Conversão ---------- */

export function maskPhone(value: string | null | undefined): string {
  if (!value) return "—";
  const digits = value.replace(/\D/g, "");
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return value;
}
