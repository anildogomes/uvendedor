import { supabase as generatedSupabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { CrmDatabase as Database } from "@/lib/crm-commercial-schema";
import type { SupabaseClient } from "@supabase/supabase-js";

const supabase = generatedSupabase as unknown as SupabaseClient<Database>;

/* =========================================================
   CRM Comercial — biblioteca de domínio da página de Agendamentos.

   Regras de negócio que vivem aqui (e não na tela):
   - Situação efetiva ("vencido") é derivada pelo banco (view crm_appointments)
     a partir do horário previsto e da hora atual — nada é atualizado à mão.
   - Filtros e paginação são aplicados no banco (PostgREST), nunca no navegador.
   - Isolamento por empresa é feito por RLS; a interface apenas escolhe o que
     pedir, mas nunca amplia o que o banco devolve.
   ========================================================= */

/* ---------- Erros de leitura (mensagem útil ao usuário) ----------
   O cliente do Supabase não lança `Error`: ele devolve um objeto simples
   (`{ message, code, details, hint }`). Por isso `err instanceof Error` é
   falso e a causa real (ex.: view/função ainda não instalada no banco)
   acabava escondida atrás de uma mensagem genérica. */

const SCHEMA_MISSING_CODES = ["42P01", "42703", "42883", "PGRST202", "PGRST205"];

/** O erro indica que um objeto do CRM ainda não existe no banco
    (tabela, view, coluna ou função). */
export function isCrmSchemaMissing(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string; details?: string; hint?: string };
  if (SCHEMA_MISSING_CODES.includes(String(e.code ?? ""))) return true;
  const text = `${e.message ?? ""} ${e.details ?? ""} ${e.hint ?? ""}`.toLowerCase();
  return (
    text.includes("does not exist") ||
    text.includes("não existe") ||
    text.includes("could not find the function") ||
    text.includes("schema cache")
  );
}

/** Texto exibido quando o módulo do CRM ainda não foi instalado no banco. */
export const CRM_SCHEMA_MISSING_MESSAGE =
  "Banco do CRM ainda não atualizado: faltam as migrations de supabase/migrations (20261206120000 a 20261206160000). Aplique-as no projeto Supabase (guia em supabase/CRM_DEPLOY.md) e clique em Atualizar.";

/** Extrai a mensagem real do erro (PostgREST/Supabase ou Error comum). */
export function crmErrorMessage(
  err: unknown,
  fallback = "Não foi possível carregar os registros.",
): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === "object") {
    const e = err as { message?: string; details?: string; hint?: string };
    if (typeof e.message === "string" && e.message.trim()) return e.message;
    if (typeof e.details === "string" && e.details.trim()) return e.details;
    if (typeof e.hint === "string" && e.hint.trim()) return e.hint;
  }
  if (typeof err === "string" && err.trim()) return err;
  return fallback;
}

/** Mensagem exibível de um erro de carga: banco desatualizado vira uma
    instrução clara; os demais erros mostram o texto do Postgres. */
export function crmLoadErrorMessage(err: unknown, fallback?: string): string {
  if (isCrmSchemaMissing(err)) return CRM_SCHEMA_MISSING_MESSAGE;
  return crmErrorMessage(err, fallback);
}

export type Appointment = Database["public"]["Views"]["crm_appointments"]["Row"];
export type CustomerInteraction = Database["public"]["Views"]["crm_customer_interactions"]["Row"];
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
  reagendado: "Reagendado",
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
  pos_venda: "Pós-venda",
  retorno: "Retorno programado",
};

/* ---------- Conceitos do módulo (independentes entre si) ----------

   ATENDIMENTO  : interação comercial que aconteceu.
   AGENDAMENTO : compromisso futuro a ser realizado.
   FOLLOW-UP   : próximo contato programado como consequência de um
                  atendimento ou prospecção.

   Um atendimento pode existir sem gerar nenhum agendamento; um
   agendamento pode estar vinculado a um atendimento anterior
   (coluna `follow_up_of` = registro de origem).
   ------------------------------------------------------------------ */

export type RecordKind = "atendimento" | "agendamento" | "follow_up";

export const CONCEPT_LABEL: Record<string, string> = {
  atendimento: "Atendimento",
  agendamento: "Agendamento",
  follow_up: "Follow-up",
};

export const CONCEPT_DESCRIPTION: Record<string, string> = {
  atendimento: "Interação comercial que aconteceu",
  agendamento: "Compromisso futuro a ser realizado",
  follow_up: "Próximo contato programado",
};

export const CONCEPT_OPTIONS: { value: RecordKind; label: string; description: string }[] = [
  { value: "atendimento", label: CONCEPT_LABEL.atendimento, description: CONCEPT_DESCRIPTION.atendimento },
  { value: "agendamento", label: CONCEPT_LABEL.agendamento, description: CONCEPT_DESCRIPTION.agendamento },
  { value: "follow_up", label: CONCEPT_LABEL.follow_up, description: CONCEPT_DESCRIPTION.follow_up },
];

/** Rótulo do registro de origem (quem originou este registro). */
export function originLabel(originKind: string | null | undefined): string {
  if (!originKind) return "—";
  switch (originKind) {
    case "atendimento":
      return "Gerado a partir de um atendimento";
    case "agendamento":
      return "Gerado a partir de um agendamento";
    case "follow_up":
      return "Gerado a partir de um retorno";
    default:
      return CONCEPT_LABEL[originKind] ?? originKind;
  }
}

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

/**
 * Assuntos pré-definidos do atendimento (ETAPA 3 — SEÇÃO C).
 * O assunto é texto livre; a lista é apenas sugestão de preenchimento.
 */
export const ATENDIMENTO_SUBJECTS = [
  "Apresentação comercial",
  "Prospecção de cliente",
  "Cotação de produtos",
  "Negociação comercial",
  "Consulta de preços",
  "Consulta de disponibilidade",
  "Acompanhamento de pedido",
  "Pós-venda",
  "Cobrança",
  "Recuperação de cliente inativo",
  "Atualização cadastral",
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
  vinculado: "Vinculado a um registro anterior",
  perdido: "Prospecção perdida",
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
 * Antecedência do alerta de proximidade (ETAPA 4 — §6).
 * Configurável pelo vendedor; o valor inicial é 15 minutos.
 */
export const PROXIMIDADE_MINUTOS = 15;

const PROXIMIDADE_STORAGE_KEY = "crm.proximidade.minutos";

/** Antecedência configurada em uso (minutos) — §6. */
export function proximidadeMinutos(): number {
  if (typeof window === "undefined") return PROXIMIDADE_MINUTOS;
  try {
    const raw = window.localStorage.getItem(PROXIMIDADE_STORAGE_KEY);
    const n = raw === null ? NaN : Number(raw);
    if (Number.isFinite(n) && n >= 0 && n <= 1440) return n;
  } catch {
    /* armazenamento indisponível: mantém o padrão */
  }
  return PROXIMIDADE_MINUTOS;
}

/** Define a antecedência do alerta de proximidade (§6). */
export function setProximidadeMinutos(minutos: number): void {
  if (typeof window === "undefined") return;
  const n = Math.max(0, Math.min(1440, Math.round(minutos)));
  try {
    window.localStorage.setItem(PROXIMIDADE_STORAGE_KEY, String(n));
  } catch {
    /* ignora falha de persistência */
  }
}

/**
 * REGRA ÚNICA DE VENCIMENTO (ETAPA 4 — §4).
 *
 * - "concluido" e "cancelado" nunca vencem;
 * - compromisso com data/hora ultrapassada e não concluído/cancelado = "vencido";
 * - a situação calculada prevalece sobre qualquer valor antigo gravado.
 *
 * Esta função espelha exatamente o `status_derived` calculado pela view
 * `crm_appointments` (que usa `now()` no banco), de modo que agenda,
 * follow-up, indicadores e alertas compartilhem exatamente a mesma regra.
 */
export function effectiveStatus(
  row: { status_derived?: string | null; status?: string | null; scheduled_at?: string | null },
  now: Date = new Date(),
): string {
  const status = row.status_derived ?? row.status ?? "aberto";
  if (status === "concluido" || status === "cancelado") return status;
  if (row.scheduled_at) {
    const ts = Date.parse(row.scheduled_at);
    if (!Number.isNaN(ts) && ts <= now.getTime()) return "vencido";
  }
  return status;
}

/**
 * Verdadeiro quando o compromisso ainda está pendente e faltam no máximo
 * PROXIMIDADE_MINUTOS para o horário programado (ETAPA 4 — §6).
 */
export function isProximoDoHorario(
  row: { status_derived?: string | null; status?: string | null; scheduled_at?: string | null },
  now: Date = new Date(),
): boolean {
  const status = effectiveStatus(row, now);
  if (status === "vencido" || status === "concluido" || status === "cancelado") return false;
  if (!row.scheduled_at) return false;
  const ts = Date.parse(row.scheduled_at);
  if (Number.isNaN(ts)) return false;
  const diff = ts - now.getTime();
  return diff > 0 && diff <= proximidadeMinutos() * 60_000;
}

/**
 * Cor da agenda:
 *   azul    = agendado
 *   amarelo = próximo do horário (até PROXIMIDADE_MINUTOS)
 *   vermelho= vencido
 *   verde   = concluído
 *   cinza   = cancelado
 */
export function agendaTone(
  row: { status_derived?: string | null; status?: string | null; scheduled_at?: string | null },
  now: Date = new Date(),
): AgendaTone {
  const status = effectiveStatus(row, now);
  if (status === "concluido") return "concluido";
  if (status === "cancelado") return "cancelado";
  if (status === "vencido") return "vencido";
  if (isProximoDoHorario(row, now)) return "proximo";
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
export type TipoFiltro = "todos" | RecordKind;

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

/**
 * Situações que ainda exigem ação do vendedor (sem o vencimento derivado).
 * A situação "vencido" é calculada pela view a partir do relógio (§4).
 */
export const PENDENCIAS = ["aberto", "em_andamento", "aguardando_retorno"] as const;

export const TIPO_OPTIONS: { value: TipoFiltro; label: string }[] = [
  { value: "todos", label: "Todos os registros" },
  { value: "atendimento", label: "Atendimentos" },
  { value: "agendamento", label: "Agendamentos" },
  { value: "follow_up", label: "Follow-ups (retornos)" },
];

export type CrmFilters = {
  companyId: string;
  q: string;
  vendedor: string;
  tipoVendedor: string;
  canal: string;
  /** Resultado do contato (9 desfechos do dicionário do banco). */
  resultado: string;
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
    resultado: "todos",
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
  if (!isValidCompanyId(companyId)) return null;
  const { data, error } = await supabase.rpc("crm_period_bounds", {
    p_company: companyId,
    p_period: period,
    p_anchor: anchor,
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
 * Identificador de empresa utilizável em uma consulta.
 *
 * Um id vazio (ou um id que não é uuid) nunca deve ser enviado ao banco:
 * `company_id = eq.""` faz o Postgres responder
 * `invalid input syntax for type uuid: ""`. Todas as leituras e escritas do
 * CRM checam este helper antes de montar a consulta — assim a empresa
 * continua sendo resolvida pela sessão (RLS no banco) e nunca por um valor
 * adivinhado no front-end.
 */
export function isValidCompanyId(companyId: string | null | undefined): boolean {
  if (typeof companyId !== "string") return false;
  const value = companyId.trim();
  if (!value) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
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
  if (filters.resultado && filters.resultado !== "todos") q = q.eq("result", filters.resultado);

  /* "Pendente" = tudo que ainda exige ação do vendedor (não concluído e não
     cancelado). Os vencidos estão contidos nesse conjunto: a situação
     derivada tem precedência sobre qualquer valor antigo (§4/§11). */
  if (filters.situacao === "pendente") {
    q = q.not("status_derived", "in", "(concluido,cancelado)");
  } else if (filters.situacao !== "todos") {
    q = q.eq("status_derived", filters.situacao);
  }

  // Conceito do registro (atendimento / agendamento / follow-up).
  if (filters.tipo && filters.tipo !== "todos") q = q.eq("record_kind", filters.tipo);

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
  /** Conceitos esperados ("agendamento", "follow_up"). Vazio = todos. */
  recordKinds?: string[];
  limit?: number;
  offset?: number;
  count?: boolean;
  order?: "asc" | "desc";
  /** Restrição adicional aplicada no banco (ex.: conjunto de situações). */
  extra?: (query: any) => any;
};

export type AppointmentPage = { rows: Appointment[]; count: number };

export async function fetchAppointments(options: AppointmentQueryOptions): Promise<AppointmentPage> {
  const { filters, window, recordKinds, limit = 50, offset = 0, count = false, order = "asc", extra } = options;
  if (!isValidCompanyId(filters.companyId)) return { rows: [], count: 0 };
  let query = supabase.from("crm_appointments").select("*", count ? { count: "exact" } : undefined);
  query = applyAppointmentFilters(query, filters, window);
  if (recordKinds?.length) query = query.in("record_kind", recordKinds);
  if (extra) query = extra(query);
  query = query.order("scheduled_at", { ascending: order === "asc", nullsFirst: false }).range(offset, offset + limit - 1);
  const { data, error, count: total } = await query;
  if (error) {
    console.error("[CRM] Erro ao carregar atendimentos:", error.message);
    throw error;
  }
  return { rows: (data as Appointment[]) ?? [], count: total ?? 0 };
}

export type CustomerInteractionQueryOptions = {
  filters: CrmFilters;
  window?: { start?: string | null; end?: string | null; dateColumn?: "scheduled_at" | "completed_at" } | null;
  limit?: number;
  offset?: number;
  count?: boolean;
  order?: "asc" | "desc";
};

/**
 * Atendimentos efetivamente realizados (view crm_customer_interactions).
 * Filtros e paginação são aplicados no banco.
 */
export async function fetchCustomerInteractions(
  options: CustomerInteractionQueryOptions,
): Promise<{ rows: CustomerInteraction[]; count: number }> {
  const { filters, window, limit = 50, offset = 0, count = false, order = "desc" } = options;
  const column = window?.dateColumn ?? "scheduled_at";
  if (!isValidCompanyId(filters.companyId)) return { rows: [], count: 0 };

  let query = supabase
    .from("crm_customer_interactions")
    .select("*", count ? { count: "exact" } : undefined)
    .eq("company_id", filters.companyId);

  if (filters.vendedor && filters.vendedor !== "todos") query = query.eq("seller_id", filters.vendedor);
  if (filters.tipoVendedor && filters.tipoVendedor !== "todos") query = query.eq("seller_type", filters.tipoVendedor);
  if (filters.canal && filters.canal !== "todos") query = query.eq("channel", filters.canal as any);
  if (filters.resultado && filters.resultado !== "todos") query = query.eq("result", filters.resultado as any);
  if (filters.situacao === "pendente") {
    query = query.in("status", ["aberto", "em_andamento", "aguardando_retorno"] as any);
  } else if (filters.situacao === "vencido") {
    query = query.not("status", "in", "(concluido,cancelado)").lt("scheduled_at", new Date().toISOString());
  } else if (filters.situacao && filters.situacao !== "todos") {
    query = query.eq("status", filters.situacao as any);
  }

  const term = sanitizeSearch(filters.q);
  if (term) {
    query = query.or(
      `customer_name.ilike.%${term}%,customer_phone.ilike.%${term}%,description.ilike.%${term}%,subject.ilike.%${term}%,prospect_company_name.ilike.%${term}%`,
    );
  }

  if (window?.start) query = query.gte(column, window.start);
  if (window?.end) query = query.lt(column, window.end);

  query = query.order(column, { ascending: order === "asc", nullsFirst: false }).range(offset, offset + limit - 1);

  const { data, error, count: total } = await query;
  if (error) {
    console.error("[CRM] Erro ao carregar atendimentos realizados:", error.message);
    throw error;
  }
  return { rows: (data as CustomerInteraction[]) ?? [], count: total ?? 0 };
}

/** Contagem no banco (head + count exato) para um recorte de KPI. */
export async function countAppointments(
  filters: CrmFilters,
  window?: { start?: string | null; end?: string | null; dateColumn?: "scheduled_at" | "completed_at" } | null,
  extra?: (query: any) => any,
  /** Conceitos esperados ("agendamento", "follow_up"). Vazio = todos. */
  recordKinds?: string[],
): Promise<number> {
  if (!isValidCompanyId(filters.companyId)) return 0;
  let query = supabase.from("crm_appointments").select("id", { count: "exact", head: true });
  query = applyAppointmentFilters(query, filters, window);
  if (recordKinds?.length) query = query.in("record_kind", recordKinds);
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
  if (!isValidCompanyId(companyId)) {
    return { id: companyId, name: "Empresa", timezone: "America/Fortaleza" };
  }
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

export type Classification = {
  categoria: string;
  codigo: string;
  ordem: number;
  rotulo: string;
  valor: string;
};

/**
 * Dicionário de classificações (§4) mantido no banco.
 * A interface não mantém listas paralelas de tipos/canais/situações.
 */
export async function fetchClassifications(categoria?: string): Promise<Classification[]> {
  let query = supabase.from("crm_classifications").select("*").order("categoria").order("ordem");
  if (categoria) query = query.eq("categoria", categoria);
  const { data, error } = await query;
  if (error) {
    console.error("[CRM] Erro ao carregar classificações:", error.message);
    return [];
  }
  return (data as Classification[]) ?? [];
}

/** Vendedores da empresa (nome + perfil interno/externo). */
export async function fetchSellers(companyId: string): Promise<Seller[]> {
  if (!isValidCompanyId(companyId)) return [];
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
  if (!isValidCompanyId(companyId)) return [];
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
  if (!isValidCompanyId(companyId)) return { rows: [], count: 0 };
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
  if (!isValidCompanyId(companyId)) return [];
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
  record_kind: string | null;
  type: "vencido" | "imediato" | "hoje";
  title: string;
  body: string | null;
  scheduled_at: string;
  user_id: string;
  delay_minutes: number;
};

/** Alertas calculados no banco (vencidos, próximos do horário e retornos de hoje). */
export async function fetchAlerts(companyId: string): Promise<CrmAlert[]> {
  if (!isValidCompanyId(companyId)) return [];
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

export const FOLLOW_UP_BUCKETS: { value: FollowUpBucket; label: string; hint: string }[] = [
  { value: "vencidos", label: "Vencidos", hint: "Compromissos com horário ultrapassado" },
  { value: "hoje", label: "Para hoje", hint: "Compromissos programados para hoje" },
  { value: "amanha", label: "Para amanhã", hint: "Compromissos programados para amanhã" },
  { value: "proximos7", label: "Próximos 7 dias", hint: "Compromissos dos próximos 7 dias" },
  { value: "futuros", label: "Futuros", hint: "Compromissos com data posterior" },
];

/**
 * Classifica um compromisso no balde do follow-up.
 * O fuso é o da empresa (America/Fortaleza por padrão) — a comparação é feita
 * com a data local da empresa, nunca com UTC cru (ETAPA 4 — §3 e §14).
 */
export function followUpBucket(
  row: { scheduled_at?: string | null; status_derived?: string | null; status?: string | null },
  today: string,
  timeZone = "America/Fortaleza",
): FollowUpBucket {
  const status = effectiveStatus(row);
  if (status === "vencido") return "vencidos";
  if (!row.scheduled_at) return "futuros";
  const day = localDate(timeZone, new Date(row.scheduled_at));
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

/* =========================================================
   Escritas do CRM (conceitos independentes)

   - createAppointment : cria um ATENDIMENTO ou um AGENDAMENTO e,
     opcionalmente, o FOLLOW-UP encadeado (tudo em uma transação).
   - registerContact   : registra o que aconteceu em um registro e,
     opcionalmente, agenda o próximo contato (follow-up).
   - linkOrigin        : vincula um agendamento a um atendimento
     anterior sem apagar nada (o histórico é preservado).
   ========================================================= */

export type NextContactPayload = {
  scheduled_at: string;
  channel?: string | null;
  objective?: string | null;
  notes?: string | null;
  visit_location?: string | null;
};

export type CreateAppointmentPayload = {
  /** "atendimento" (o que aconteceu) ou "agendamento" (compromisso futuro). */
  record_kind?: "atendimento" | "agendamento";
  /** Registro de origem (atendimento anterior / agendamento que originou). */
  origin_interaction_id?: string | null;
  assigned_to?: string | null;
  customer_id?: string | null;
  /** Prospecção vinculada (cadastro único de prospect — não duplica cliente). */
  prospect_id?: string | null;
  prospect_name?: string | null;
  prospect_phone?: string | null;
  type?: string | null;
  channel?: string | null;
  status?: string | null;
  result?: string | null;
  subject?: string | null;
  description?: string | null;
  scheduled_at?: string | null;
  seller_type?: string | null;
  visit_location?: string | null;
  objective?: string | null;
  visit_address?: string | null;
  result_notes?: string | null;
  next_contact?: NextContactPayload | null;
};

export type CreateAppointmentResult = {
  id: string;
  follow_up_id: string | null;
  record_kind: string;
};

/** Cria um ATENDIMENTO ou um AGENDAMENTO (com follow-up opcional). */
export async function createAppointment(
  companyId: string,
  payload: CreateAppointmentPayload,
): Promise<CreateAppointmentResult> {
  if (!isValidCompanyId(companyId)) throw new Error("Empresa não selecionada.");
  const { data, error } = await supabase.rpc("crm_create_appointment", {
    p_company: companyId,
    p_payload: payload as unknown as Json,
  });
  if (error) {
    console.error("[CRM] Erro ao criar registro:", error.message);
    throw error;
  }
  const result = (data ?? {}) as Partial<CreateAppointmentResult>;
  return {
    id: String(result.id ?? ""),
    follow_up_id: result.follow_up_id ? String(result.follow_up_id) : null,
    record_kind: String(result.record_kind ?? payload.record_kind ?? "atendimento"),
  };
}

/** Registra o contato (o que aconteceu) e agenda o follow-up, se informado. */
export async function registerContact(params: {
  interactionId: string;
  result?: string | null;
  notes?: string | null;
  next?: NextContactPayload | null;
  close?: boolean;
}): Promise<{ id: string; follow_up_id: string | null }> {
  const { data, error } = await supabase.rpc("crm_register_contact", {
    p_interaction: params.interactionId,
    p_result: params.result ?? "",
    p_notes: params.notes ?? "",
    p_next: (params.next ?? null) as unknown as Json,
    p_close: params.close ?? false,
  });
  if (error) {
    console.error("[CRM] Erro ao registrar contato:", error.message);
    throw error;
  }
  const result = (data ?? {}) as { id?: string; follow_up_id?: string | null };
  return {
    id: String(result.id ?? params.interactionId),
    follow_up_id: result.follow_up_id ? String(result.follow_up_id) : null,
  };
}

/** Vincula um registro a um atendimento anterior (histórico preservado). */
export async function linkOrigin(interactionId: string, originId: string): Promise<void> {
  const { error } = await supabase.rpc("crm_link_origin", {
    p_interaction: interactionId,
    p_origin: originId,
  });
  if (error) {
    console.error("[CRM] Erro ao vincular registro de origem:", error.message);
    throw error;
  }
}

/* =========================================================
   ETAPA 2/3 — janelas de período, indicadores e demais escritas
   ========================================================= */

/**
 * Limites do período no fuso da empresa (dia, próximos 7 dias ou mês).
 * O recorte continua sendo aplicado no banco — aqui só calculamos a janela.
 */
export function localPeriodBounds(
  timeZone: string,
  period: "dia" | "semana" | "mes",
  anchor: Date = new Date(),
): { start: string; end: string } {
  const today = localDate(timeZone, anchor);
  if (period === "dia") {
    return {
      start: zonedToUtc(today, "00:00", timeZone),
      end: zonedToUtc(addDays(today, 1), "00:00", timeZone),
    };
  }
  if (period === "semana") {
    return {
      start: zonedToUtc(today, "00:00", timeZone),
      end: zonedToUtc(addDays(today, 7), "00:00", timeZone),
    };
  }
  const [year, month] = today.split("-");
  const first = `${year}-${month}-01`;
  const nextMonth =
    month === "12"
      ? `${Number(year) + 1}-01-01`
      : `${year}-${String(Number(month) + 1).padStart(2, "0")}-01`;
  return {
    start: zonedToUtc(first, "00:00", timeZone),
    end: zonedToUtc(nextMonth, "00:00", timeZone),
  };
}

/** Data e hora locais (fuso da empresa) de um instante ISO. */
export function localDateTimeParts(
  timeZone: string,
  iso: string | null | undefined,
): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(iso));
    const map: Record<string, string> = {};
    for (const part of parts) map[part.type] = part.value;
    return { date: `${map.year}-${map.month}-${map.day}`, time: `${map.hour}:${map.minute}` };
  } catch {
    return { date: "", time: "" };
  }
}

/** Contagem de atendimentos realizados no banco (mesma semântica dos filtros). */
export async function countCustomerInteractions(
  filters: CrmFilters,
  window?: { start?: string | null; end?: string | null; dateColumn?: "scheduled_at" | "completed_at" } | null,
  extra?: (query: any) => any,
): Promise<number> {
  const column = window?.dateColumn ?? "scheduled_at";
  if (!isValidCompanyId(filters.companyId)) return 0;
  let query = supabase.from("crm_customer_interactions").select("id", { count: "exact", head: true });
  query = query.eq("company_id", filters.companyId);
  if (filters.vendedor && filters.vendedor !== "todos") query = query.eq("seller_id", filters.vendedor);
  if (filters.tipoVendedor && filters.tipoVendedor !== "todos") query = query.eq("seller_type", filters.tipoVendedor);
  if (filters.canal && filters.canal !== "todos") query = query.eq("channel", filters.canal as any);
  if (filters.resultado && filters.resultado !== "todos") query = query.eq("result", filters.resultado as any);
  if (filters.situacao === "pendente") {
    query = query.in("status", ["aberto", "em_andamento", "aguardando_retorno"] as any);
  } else if (filters.situacao === "vencido") {
    query = query.not("status", "in", "(concluido,cancelado)").lt("scheduled_at", new Date().toISOString());
  } else if (filters.situacao && filters.situacao !== "todos") {
    query = query.eq("status", filters.situacao as any);
  }
  if (window?.start) query = query.gte(column, window.start);
  if (window?.end) query = query.lt(column, window.end);
  if (extra) query = extra(query);
  const { count, error } = await query;
  if (error) {
    console.error("[CRM] Erro ao contar atendimentos realizados:", error.message);
    return 0;
  }
  return count ?? 0;
}

/** Contagem de prospecções (em andamento = statuses de acompanhamento). */
export async function countProspects(companyId: string, status?: string): Promise<number> {
  if (!isValidCompanyId(companyId)) return 0;
  let query = supabase.from("crm_prospects").select("id", { count: "exact", head: true }).eq("company_id", companyId);
  if (status === "andamento") query = query.in("status", PROSPECT_IN_PROGRESS as any);
  else if (status && status !== "todos") query = query.eq("status", status as any);
  const { count, error } = await query;
  if (error) {
    console.error("[CRM] Erro ao contar prospecções:", error.message);
    return 0;
  }
  return count ?? 0;
}

/* ---------- Indicadores do painel (todos vindos do banco) ---------- */

export type CrmIndicators = {
  /** Compromissos programados para hoje. */
  hoje: number;
  /** Compromissos futuros ainda não realizados. */
  pendentes: number;
  /** Compromissos cuja data/hora passaram sem tratamento. */
  vencidos: number;
  /** Retornos (follow-ups) programados para os próximos 7 dias. */
  proximosRetornos: number;
  /** Atendimentos concluídos no mês corrente. */
  concluidosMes: number;
  /** Potenciais clientes em acompanhamento. */
  prospectosAndamento: number;
};

export const EMPTY_INDICATORS: CrmIndicators = {
  hoje: 0,
  pendentes: 0,
  vencidos: 0,
  proximosRetornos: 0,
  concluidosMes: 0,
  prospectosAndamento: 0,
};

/**
 * Janela dos "próximos retornos": de hoje até 7 dias à frente.
 * Coincide exatamente com os agrupamentos "hoje" + "amanhã" + "próximos 7 dias"
 * do follow-up (ETAPA 4 — §3 e §11), sem duplicar os vencidos.
 */
export function proximosRetornosWindow(timeZone: string): { start: string; end: string } {
  const today = localDate(timeZone);
  return {
    start: zonedToUtc(today, "00:00", timeZone),
    end: zonedToUtc(addDays(today, 8), "00:00", timeZone),
  };
}

/**
 * Os seis indicadores do painel, calculados no banco (RLS aplicada).
 * Nenhum número é fictício: cada um é uma contagem real da empresa.
 *
 * ETAPA 4 — §11: os números usam exatamente a mesma regra de vencimento da
 * agenda e do follow-up (situação derivada pela view `crm_appointments`), e
 * os compromissos são os mesmos conceitos ("agendamento" e "follow_up").
 */
export async function fetchCrmIndicators(
  companyId: string,
  timeZone: string,
  scope?: Partial<CrmFilters>,
): Promise<CrmIndicators> {
  if (!isValidCompanyId(companyId)) return EMPTY_INDICATORS;
  /* O escopo (vendedor, tipo de vendedor, canal, busca) vem da página, para
     que os cartões reflitam o mesmo recorte da agenda e do follow-up; a
     situação e o período são neutros porque cada cartão tem a sua janela
     por definição (§11). */
  const filters: CrmFilters = {
    ...defaultFilters(companyId),
    ...(scope ?? {}),
    companyId,
    situacao: "todos",
    periodo: "todos",
    tipo: "todos",
  };
  const dia = localPeriodBounds(timeZone, "dia");
  const mes = localPeriodBounds(timeZone, "mes");
  const proximos = proximosRetornosWindow(timeZone);
  const compromissos = ["agendamento", "follow_up"];

  const [hoje, pendentes, vencidos, proximosRetornos, concluidosMes, prospectosAndamento] = await Promise.all([
    countAppointments(filters, { start: dia.start, end: dia.end }, undefined, compromissos),
    countAppointments({ ...filters, situacao: "pendente" }, null, undefined, compromissos),
    countAppointments({ ...filters, situacao: "vencido" }, null, undefined, compromissos),
    /* Próximos retornos: pendentes que ainda não venceram nos próximos
       7 dias — nunca duplica os vencidos (§11). */
    countAppointments(
      filters,
      { start: proximos.start, end: proximos.end },
      (query: any) => query.in("status_derived", [...PENDENCIAS]),
      compromissos,
    ),
    countCustomerInteractions(
      { ...filters, situacao: "concluido" },
      { start: mes.start, end: mes.end },
    ),
    countProspects(companyId, "andamento"),
  ]);

  return { hoje, pendentes, vencidos, proximosRetornos, concluidosMes, prospectosAndamento };
}

/* ---------- Leituras pontuais (detalhe do atendimento) ---------- */

export async function fetchAppointmentById(id: string): Promise<Appointment | null> {
  const { data, error } = await supabase.from("crm_appointments").select("*").eq("id", id).maybeSingle();
  if (error) {
    console.error("[CRM] Erro ao carregar o registro:", error.message);
    return null;
  }
  return (data as Appointment | null) ?? null;
}

export async function fetchCustomerInteractionById(id: string): Promise<CustomerInteraction | null> {
  const { data, error } = await supabase.from("crm_customer_interactions").select("*").eq("id", id).maybeSingle();
  if (error) {
    console.error("[CRM] Erro ao carregar o atendimento:", error.message);
    return null;
  }
  return (data as CustomerInteraction | null) ?? null;
}

/**
 * Retornos (follow-ups) originados pelos atendimentos informados.
 * Usado para exibir a coluna "Próximo retorno" sem buscar registro por registro.
 */
export async function fetchFollowUpsOf(interactionIds: string[]): Promise<Appointment[]> {
  const ids = interactionIds.filter(Boolean);
  if (!ids.length) return [];
  const { data, error } = await supabase.from("crm_appointments").select("*").in("follow_up_of", ids);
  if (error) {
    console.error("[CRM] Erro ao carregar os retornos vinculados:", error.message);
    return [];
  }
  return (data as Appointment[]) ?? [];
}

/* ---------- Demais escritas ---------- */

/** Edita os campos do atendimento (o histórico "atualizado" é gravado pelo banco). */
export async function updateAppointment(interactionId: string, payload: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.rpc("crm_update_appointment", {
    p_interaction: interactionId,
    p_payload: payload as unknown as Json,
  });
  if (error) {
    console.error("[CRM] Erro ao editar o atendimento:", error.message);
    throw error;
  }
}

/** Reagenda data/hora preservando o histórico (data antiga + autor). */
export async function rescheduleAppointment(
  interactionId: string,
  scheduledAt: string,
  reason?: string,
): Promise<void> {
  const { error } = await supabase.rpc("crm_reschedule_appointment", {
    p_interaction: interactionId,
    p_scheduled_at: scheduledAt,
    p_reason: reason ?? "",
  });
  if (error) {
    console.error("[CRM] Erro ao reagendar:", error.message);
    throw error;
  }
}

/** Cancela um compromisso/retorno (justificativa obrigatória, nada é apagado). */
export async function cancelAppointment(interactionId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc("crm_cancel_appointment", {
    p_interaction: interactionId,
    p_reason: reason,
  });
  if (error) {
    console.error("[CRM] Erro ao cancelar:", error.message);
    throw error;
  }
}

export type CreateProspectPayload = {
  company_name?: string | null;
  contact_name?: string | null;
  /** CNPJ / CPF do prospect (busca de duplicidade). */
  document?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  city?: string | null;
  state?: string | null;
  address?: string | null;
  origin?: string | null;
  /** Tipo do vendedor responsável: "interno" ou "externo". */
  seller_type?: string | null;
  /** Data da prospecção (ISO). */
  prospect_date?: string | null;
  status?: string | null;
  opportunity?: string | null;
  notes?: string | null;
  owner_id?: string | null;
  /** Cliente já cadastrado ao qual a prospecção será vinculada. */
  customer_id?: string | null;
};

/** Cadastra uma prospecção (cadastro único — nunca duplica cliente). */
export async function createProspect(companyId: string, payload: CreateProspectPayload): Promise<string> {
  if (!isValidCompanyId(companyId)) throw new Error("Empresa não selecionada.");
  const { data, error } = await supabase.rpc("crm_create_prospect", {
    p_company: companyId,
    p_payload: payload as unknown as Json,
  });
  if (error) {
    console.error("[CRM] Erro ao cadastrar a prospecção:", error.message);
    throw error;
  }
  return String(data ?? "");
}

/* =========================================================
   ETAPA 4 — Agenda e follow-up inteligente.

   Janelas calculadas no fuso da empresa, consultas por período
   (nunca o histórico inteiro) e leituras em lote.
   ========================================================= */

export type AgendaView = "dia" | "semana" | "mes";

export const AGENDA_VIEW_OPTIONS: { value: AgendaView; label: string }[] = [
  { value: "dia", label: "Diária" },
  { value: "semana", label: "Semanal" },
  { value: "mes", label: "Mensal" },
];

/** Índice da semana (0 = segunda-feira ... 6 = domingo) de uma data "AAAA-MM-DD". */
function weekdayIndex(dateStr: string): number {
  const d = new Date(`${dateStr}T12:00:00Z`);
  return (d.getUTCDay() + 6) % 7;
}

function monthShift(dateStr: string, delta: number): string {
  const [year, month] = dateStr.split("-");
  const total = Number(year) * 12 + (Number(month) - 1) + delta;
  const y = Math.floor(total / 12);
  const m = (((total % 12) + 12) % 12) + 1;
  return `${y}-${String(m).padStart(2, "0")}-01`;
}

/** No mês, a âncora é sempre o primeiro dia do mês. */
export function normalizeAnchor(view: AgendaView, dateStr: string): string {
  if (view !== "mes") return dateStr;
  return `${dateStr.slice(0, 7)}-01`;
}

/** Navegação da agenda: dia anterior/próximo, semana anterior/próxima, mês. */
export function shiftAnchor(view: AgendaView, dateStr: string, direction: -1 | 1): string {
  const base = normalizeAnchor(view, dateStr);
  if (view === "dia") return addDays(base, direction);
  if (view === "semana") return addDays(base, direction * 7);
  return monthShift(base, direction);
}

/** Janela [início, fim) da visualização da agenda, no fuso da empresa. */
export function agendaWindow(
  timeZone: string,
  view: AgendaView,
  anchorDate: string,
): { start: string; end: string } {
  const base = normalizeAnchor(view, anchorDate);
  if (view === "dia") {
    return {
      start: zonedToUtc(base, "00:00", timeZone),
      end: zonedToUtc(addDays(base, 1), "00:00", timeZone),
    };
  }
  if (view === "semana") {
    const monday = addDays(base, -weekdayIndex(base));
    return {
      start: zonedToUtc(monday, "00:00", timeZone),
      end: zonedToUtc(addDays(monday, 7), "00:00", timeZone),
    };
  }
  const [year, month] = base.split("-");
  const next =
    month === "12"
      ? `${Number(year) + 1}-01-01`
      : `${year}-${String(Number(month) + 1).padStart(2, "0")}-01`;
  return {
    start: zonedToUtc(base, "00:00", timeZone),
    end: zonedToUtc(next, "00:00", timeZone),
  };
}

const MONTH_NAMES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

/** Rótulo do período exibido no cabeçalho da agenda. */
export function agendaPeriodLabel(timeZone: string, view: AgendaView, anchorDate: string): string {
  const base = normalizeAnchor(view, anchorDate);
  if (view === "dia") {
    return fmtDate(zonedToUtc(base, "12:00", timeZone), timeZone);
  }
  if (view === "semana") {
    const monday = addDays(base, -weekdayIndex(base));
    const sunday = addDays(monday, 6);
    return `${fmtDate(zonedToUtc(monday, "12:00", timeZone), timeZone)} – ${fmtDate(
      zonedToUtc(sunday, "12:00", timeZone),
      timeZone,
    )}`;
  }
  const [year, month] = base.split("-");
  return `${MONTH_NAMES[Number(month) - 1]} de ${year}`;
}

export type FollowUpBuckets = Record<FollowUpBucket, { rows: Appointment[]; count: number }>;

/**
 * Os cinco agrupamentos do follow-up (ETAPA 4 — §3).
 * Cada balde é uma consulta própria ao banco (janela + situação), de modo que
 * nenhuma tela carregue o histórico inteiro para montar a lista.
 */
export async function fetchFollowUpBuckets(params: {
  filters: CrmFilters;
  timeZone: string;
  limit?: number;
  recordKinds?: string[];
}): Promise<FollowUpBuckets> {
  const { filters, timeZone, limit = 60, recordKinds = ["agendamento", "follow_up"] } = params;
  const today = localDate(timeZone);
  const start = (offset: number) => zonedToUtc(addDays(today, offset), "00:00", timeZone);

  /* O filtro de situação da página é combinável com os cinco agrupamentos:
     "pendente" (não concluído e não cancelado) mantém todos os grupos; uma
     situação específica restringe o grupo correspondente. */
  const alvo =
    filters.situacao && filters.situacao !== "todos" && filters.situacao !== "pendente"
      ? filters.situacao
      : null;

  const specs: {
    bucket: FollowUpBucket;
    situacoes: string[];
    from?: string;
    to?: string;
  }[] = [
    /* Vencidos: horário ultrapassado, sem limite de data (§4/§5). */
    { bucket: "vencidos", situacoes: ["vencido"] },
    /* Os demais grupos: pendentes que ainda não venceram (sem duplicar os
       vencidos) dentro da sua janela de dias. */
    { bucket: "hoje", situacoes: [...PENDENCIAS], from: start(0), to: start(1) },
    { bucket: "amanha", situacoes: [...PENDENCIAS], from: start(1), to: start(2) },
    { bucket: "proximos7", situacoes: [...PENDENCIAS], from: start(2), to: start(8) },
    { bucket: "futuros", situacoes: [...PENDENCIAS], from: start(8) },
  ];

  const entries = await Promise.all(
    specs.map(async (spec) => {
      const situacoes = alvo ? spec.situacoes.filter((s) => s === alvo) : spec.situacoes;
      if (!situacoes.length) {
        return [spec.bucket, { rows: [] as Appointment[], count: 0 }] as const;
      }
      const page = await fetchAppointments({
        filters: { ...filters, tipo: "todos", situacao: "todos" },
        recordKinds,
        window: { start: spec.from ?? null, end: spec.to ?? null },
        limit,
        count: true,
        order: "asc",
        extra: (query: any) => query.in("status_derived", situacoes),
      });
      return [spec.bucket, page] as const;
    }),
  );

  return Object.fromEntries(entries) as FollowUpBuckets;
}

/** Último atendimento concluído de cada cliente (leitura em lote). */
export async function fetchLastCompletedByCustomer(
  customerIds: string[],
): Promise<Record<string, CustomerInteraction>> {
  const ids = [...new Set(customerIds.filter(Boolean))];
  if (!ids.length) return {};
  const { data, error } = await supabase
    .from("crm_customer_interactions")
    .select("id,customer_id,customer_name,subject,result,status,completed_at,scheduled_at,seller_name")
    .in("customer_id", ids)
    .eq("status", "concluido")
    .order("completed_at", { ascending: false, nullsFirst: false })
    .limit(300);
  if (error) {
    console.error("[CRM] Erro ao carregar o último atendimento do cliente:", error.message);
    return {};
  }
  const map: Record<string, CustomerInteraction> = {};
  for (const row of (data ?? []) as unknown as CustomerInteraction[]) {
    if (!row.customer_id) continue;
    if (!map[row.customer_id]) map[row.customer_id] = row;
  }
  return map;
}

/** Histórico comercial do cliente (atendimentos efetivamente realizados). */
export async function fetchCustomerInteractionsOf(
  customerId: string,
  limit = 20,
): Promise<CustomerInteraction[]> {
  if (!customerId) return [];
  const { data, error } = await supabase
    .from("crm_customer_interactions")
    .select("*")
    .eq("customer_id", customerId)
    .order("completed_at", { ascending: false, nullsFirst: false })
    .limit(limit);
  if (error) {
    console.error("[CRM] Erro ao carregar o histórico do cliente:", error.message);
    return [];
  }
  return (data as CustomerInteraction[]) ?? [];
}

/* ---------- Resultado do contato: sucesso x. não realizado (ETAPA 4 — §7) ---------- */

/** Desfechos que caracterizam contato efetivamente realizado. */
export const RESULT_SUCCESS = new Set([
  "contato_realizado",
  "interessado",
  "solicitou_cotacao",
  "negociando",
  "venda_concluida",
  "retornar_depois",
]);

export function isSuccessfulContact(result: string | null | undefined): boolean {
  return !!result && RESULT_SUCCESS.has(result);
}

/* =========================================================
   ETAPA 5 — Prospecção comercial e histórico do cliente.

   Regras desta etapa:
   - a prospecção é um cadastro próprio (`crm_prospects`); o cliente é
     apenas um identificador vinculado — nunca uma cópia;
   - o funil tem etapas explícitas e cada mudança vira linha no
     histórico (`crm_prospect_history`), sem apagar o que já existia;
   - a perda exige motivo; a conversão exige cliente real;
   - o histórico comercial é lido de uma visão única
     (`crm_commercial_timeline`), sempre filtrado no banco.
   ========================================================= */

export type ProspectOverview = Database["public"]["Views"]["crm_prospect_overview"]["Row"];
export type TimelineEvent = Database["public"]["Views"]["crm_commercial_timeline"]["Row"];

/* ---------- Funil ---------- */

/** Ordem canônica do funil de prospecção (ETAPA 5 — §3). */
export const PROSPECT_STAGE_ORDER = [
  "novo",
  "primeiro_contato",
  "em_negociacao",
  "aguardando_retorno",
  "convertido",
  "perdido",
] as const;

export type ProspectStage = (typeof PROSPECT_STAGE_ORDER)[number];

/** Etapas do funil que ainda estão em aberto (excluem as encerradas). */
export const PROSPECT_CLOSED_STAGES = ["convertido", "perdido", "sem_interesse"];

/* ---------- Origem da prospecção (ETAPA 5 — §2) ---------- */

export const PROSPECT_ORIGIN_LABEL: Record<string, string> = {
  visita_externa: "Visita externa",
  indicacao: "Indicação",
  whatsapp: "WhatsApp",
  telefone: "Telefone",
  redes_sociais: "Redes sociais",
  pesquisa_internet: "Pesquisa na internet",
  contato_cliente: "Cliente que entrou em contato",
  outros: "Outros",
  agendamentos: "Indicação interna",
};

export const PROSPECT_ORIGIN_OPTIONS = Object.entries(PROSPECT_ORIGIN_LABEL).map(([value, label]) => ({
  value,
  label,
}));

/* ---------- Motivos de perda (ETAPA 5 — §6) ---------- */

export const LOSS_REASON_LABEL: Record<string, string> = {
  sem_interesse: "Sem interesse",
  preco: "Preço",
  ja_compras_outro: "Já compra de outro fornecedor",
  regiao_nao_atendida: "Região não atendida",
  sem_contato: "Não foi possível estabelecer contato",
  empresa_inativa: "Empresa inativa",
  outro: "Outro",
};

export const LOSS_REASON_OPTIONS = Object.entries(LOSS_REASON_LABEL).map(([value, label]) => ({
  value,
  label,
}));

/* ---------- Filtros da listagem de prospecções (ETAPA 5 — §7) ---------- */

export type ProspectFollowUpFilter = "todos" | "vencido" | "sem_proximo_contato";

export type ProspectListFilters = {
  companyId: string;
  q: string;
  vendedor: string;
  tipoVendedor: string;
  origem: string;
  etapa: string;
  cidade: string;
  periodo: PeriodoFilter;
  followUp: ProspectFollowUpFilter;
};

export function defaultProspectFilters(companyId: string): ProspectListFilters {
  return {
    companyId,
    q: "",
    vendedor: "todos",
    tipoVendedor: "todos",
    origem: "todos",
    etapa: "todos",
    cidade: "",
    periodo: "todos",
    followUp: "todos",
  };
}

/**
 * Listagem de prospecções (ETAPA 5 — §7).
 * Filtros, busca e paginação são aplicados no banco (PostgREST).
 */
export async function fetchProspectOverview(options: {
  filters: ProspectListFilters;
  window?: { start?: string | null; end?: string | null } | null;
  limit?: number;
  offset?: number;
  count?: boolean;
}): Promise<{ rows: ProspectOverview[]; count: number }> {
  const { filters, window, limit = 20, offset = 0, count = false } = options;
  if (!isValidCompanyId(filters.companyId)) return { rows: [], count: 0 };
  let query = supabase
    .from("crm_prospect_overview")
    .select("*", count ? { count: "exact" } : undefined)
    .eq("company_id", filters.companyId);

  if (filters.vendedor && filters.vendedor !== "todos") query = query.eq("owner_id", filters.vendedor);
  if (filters.tipoVendedor && filters.tipoVendedor !== "todos") {
    query = query.eq("seller_type_resolved", filters.tipoVendedor);
  }
  if (filters.origem && filters.origem !== "todos") query = query.eq("origin", filters.origem);
  if (filters.etapa && filters.etapa !== "todos") {
    if (filters.etapa === "andamento") query = query.in("status", PROSPECT_IN_PROGRESS as any);
    else if (filters.etapa === "perdidas") {
      query = query.in("status", ["perdido", "sem_interesse"] as any);
    } else query = query.eq("status", filters.etapa as any);
  }
  if (filters.cidade) query = query.ilike("city", `%${sanitizeSearch(filters.cidade)}%`);

  if (filters.followUp === "vencido") query = query.eq("follow_up_status", "vencido");
  else if (filters.followUp === "sem_proximo_contato") query = query.is("next_contact_at_view", null);

  const term = sanitizeSearch(filters.q);
  if (term) {
    query = query.or(
      `company_name.ilike.%${term}%,contact_name.ilike.%${term}%,phone.ilike.%${term}%,whatsapp.ilike.%${term}%,city.ilike.%${term}%,owner_name.ilike.%${term}%`,
    );
  }

  if (window?.start) query = query.gte("prospect_date", window.start);
  if (window?.end) query = query.lt("prospect_date", window.end);

  const { data, error, count: total } = await query
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    console.error("[CRM] Erro ao carregar a listagem de prospecções:", error.message);
    throw error;
  }
  return { rows: (data as ProspectOverview[]) ?? [], count: total ?? 0 };
}

/**
 * Lê uma prospecção específica pela visão de resumo (usada pela central
 * de alertas da ETAPA 6 para abrir o registro relacionado).
 */
export async function fetchProspectOverviewById(
  companyId: string,
  prospectId: string,
): Promise<ProspectOverview | null> {
  if (!isValidCompanyId(companyId)) return null;
  const { data, error } = await supabase
    .from("crm_prospect_overview")
    .select("*")
    .eq("company_id", companyId)
    .eq("id", prospectId)
    .maybeSingle();
  if (error) {
    console.error("[CRM] Erro ao carregar a prospecção:", error.message);
    return null;
  }
  return (data as ProspectOverview | null) ?? null;
}

/* ---------- Indicadores das prospecções (ETAPA 5 — §1 e §11) ---------- */

export type ProspectIndicators = {
  /** Prospects recém-cadastrados no período. */
  novos: number;
  /** Prospects com primeiro contato já realizado. */
  primeiroContato: number;
  /** Prospects em negociação. */
  emNegociacao: number;
  /** Prospects aguardando retorno do cliente. */
  aguardandoRetorno: number;
  /** Prospects convertidos em cliente no período. */
  convertidos: number;
  /** Prospects perdidos/sem interesse no período. */
  perdidos: number;
  /** Prospects em andamento (funil aberto, todo o histórico). */
  emAndamento: number;
  /** Prospects aguardando retorno com o retorno já vencido. */
  retornoVencido: number;
  /**
   * Taxa de conversão (%) = convertidos ÷ (convertidos + perdidos) no
   * período. Prospects em andamento NÃO entram no denominador: o
   * denominador são as oportunidades encerradas.
   */
  taxaConversao: number;
  /** Opportunities fechadas (convertidos + perdidos) no período. */
  oportunidadesEncerradas: number;
};

export const EMPTY_PROSPECT_INDICATORS: ProspectIndicators = {
  novos: 0,
  primeiroContato: 0,
  emNegociacao: 0,
  aguardandoRetorno: 0,
  convertidos: 0,
  perdidos: 0,
  emAndamento: 0,
  retornoVencido: 0,
  taxaConversao: 0,
  oportunidadesEncerradas: 0,
};

async function countOverview(
  filters: ProspectListFilters,
  extra: (query: any) => any,
  window?: { start?: string | null; end?: string | null } | null,
  dateColumn?: string,
): Promise<number> {
  if (!isValidCompanyId(filters.companyId)) return 0;
  let query = supabase.from("crm_prospect_overview").select("id", { count: "exact", head: true });
  query = query.eq("company_id", filters.companyId);
  if (filters.vendedor && filters.vendedor !== "todos") query = query.eq("owner_id", filters.vendedor);
  if (filters.tipoVendedor && filters.tipoVendedor !== "todos") {
    query = query.eq("seller_type_resolved", filters.tipoVendedor);
  }
  if (filters.origem && filters.origem !== "todos") query = query.eq("origin", filters.origem);
  if (filters.cidade) query = query.ilike("city", `%${sanitizeSearch(filters.cidade)}%`);
  if (window?.start && dateColumn) query = query.gte(dateColumn, window.start);
  if (window?.end && dateColumn) query = query.lt(dateColumn, window.end);
  query = extra(query);
  const { count, error } = await query;
  if (error) {
    console.error("[CRM] Erro ao contar prospecções:", error.message);
    return 0;
  }
  return count ?? 0;
}

/**
 * Indicadores do funil de prospecção (ETAPA 5 — §1 e §11).
 * Todos os números vêm de contagens reais no banco, respeitando a
 * empresa, o vendedor e o período escolhidos.
 */
export async function fetchProspectIndicators(
  filters: ProspectListFilters,
  timeZone: string,
): Promise<ProspectIndicators> {
  const period = filters.periodo;
  const win =
    period === "hoje"
      ? localPeriodBounds(timeZone, "dia")
      : period === "semana"
        ? localPeriodBounds(timeZone, "semana")
        : period === "mes"
          ? localPeriodBounds(timeZone, "mes")
          : null;

  const [novos, primeiroContato, emNegociacao, aguardandoRetorno, convertidos, perdidos, emAndamento, retornoVencido] =
    await Promise.all([
      countOverview(filters, (q) => q.eq("status", "novo"), win, "prospect_date"),
      countOverview(filters, (q) => q.eq("status", "primeiro_contato"), win, "first_contact_at"),
      countOverview(filters, (q) => q.eq("status", "em_negociacao"), win, "prospect_date"),
      countOverview(filters, (q) => q.eq("status", "aguardando_retorno"), win, "prospect_date"),
      countOverview(filters, (q) => q.eq("status", "convertido"), win, "converted_at"),
      countOverview(
        filters,
        (q) => q.in("status", ["perdido", "sem_interesse"] as any),
        win,
        "lost_at",
      ),
      countOverview(filters, (q) => q.in("status", PROSPECT_IN_PROGRESS as any)),
      countOverview(
        filters,
        (q) => q.eq("status", "aguardando_retorno").eq("follow_up_status", "vencido"),
      ),
    ]);

  const oportunidadesEncerradas = convertidos + perdidos;
  const taxaConversao =
    oportunidadesEncerradas > 0 ? Math.round((convertidos / oportunidadesEncerradas) * 1000) / 10 : 0;

  return {
    novos,
    primeiroContato,
    emNegociacao,
    aguardandoRetorno,
    convertidos,
    perdidos,
    emAndamento,
    retornoVencido,
    taxaConversao,
    oportunidadesEncerradas,
  };
}

/* ---------- Escritas da prospecção (ETAPA 5 — §3, §5 e §6) ---------- */

/** Edita o cadastro do prospect (o histórico "atualizado" é gravado pelo banco). */
export async function updateProspect(prospectId: string, payload: CreateProspectPayload): Promise<void> {
  const { error } = await supabase.rpc("crm_update_prospect", {
    p_prospect: prospectId,
    p_payload: payload as unknown as Json,
  });
  if (error) {
    console.error("[CRM] Erro ao editar a prospecção:", error.message);
    throw error;
  }
}

/**
 * Move o prospect no funil (ETAPA 5 — §3).
 * Grava etapa anterior, nova etapa, data, usuário responsável e observação.
 * A perda exige motivo (ETAPA 5 — §6).
 */
export async function setProspectStage(params: {
  prospectId: string;
  stage: string;
  reason?: string | null;
  notes?: string | null;
}): Promise<string> {
  const { data, error } = await supabase.rpc("crm_set_prospect_stage", {
    p_prospect: params.prospectId,
    p_stage: params.stage,
    p_reason: params.reason ?? "",
    p_notes: params.notes ?? "",
  });
  if (error) {
    console.error("[CRM] Erro ao atualizar a etapa da prospecção:", error.message);
    throw error;
  }
  return String(data ?? params.stage);
}

/**
 * Converte o prospect em cliente (ETAPA 5 — §5).
 * - `customerId` vincula um cliente já cadastrado;
 * - sem `customerId`, os dados enviados criam o cliente — apenas os campos
 *   reais informados, nunca cadastro fictício e nunca duplicata.
 */
export async function convertProspectToCustomer(params: {
  prospectId: string;
  customerId?: string | null;
  customer?: {
    name: string;
    document?: string | null;
    phone?: string | null;
    email?: string | null;
    city?: string | null;
    state?: string | null;
    address?: string | null;
    customer_type?: string | null;
  } | null;
}): Promise<string> {
  const payload: Record<string, unknown> = {};
  if (params.customerId) payload.customer_id = params.customerId;
  if (params.customer) {
    payload.name = params.customer.name;
    if (params.customer.document) payload.document = params.customer.document;
    if (params.customer.phone) payload.phone = params.customer.phone;
    if (params.customer.email) payload.email = params.customer.email;
    if (params.customer.city) payload.city = params.customer.city;
    if (params.customer.state) payload.state = params.customer.state;
    if (params.customer.address) payload.address = params.customer.address;
    if (params.customer.customer_type) payload.customer_type = params.customer.customer_type;
  }
  const { data, error } = await supabase.rpc("crm_convert_prospect", {
    p_prospect: params.prospectId,
    p_payload: payload as unknown as Json,
  });
  if (error) {
    console.error("[CRM] Erro ao converter a prospecção em cliente:", error.message);
    throw error;
  }
  return String(data ?? "");
}

/** Vincula o prospect a um cliente já cadastrado (sem criar cadastro novo). */
export async function linkProspectCustomer(prospectId: string, customerId: string): Promise<string> {
  const { data, error } = await supabase.rpc("crm_link_prospect_customer", {
    p_prospect: prospectId,
    p_customer: customerId,
  });
  if (error) {
    console.error("[CRM] Erro ao vincular o prospect ao cliente:", error.message);
    throw error;
  }
  return String(data ?? customerId);
}

/* ---------- Linha do tempo comercial (ETAPA 5 — §8 e §9) ---------- */

export type TimelineQueryOptions = {
  companyId: string;
  /** Restringe ao histórico de um cliente (aceita também o prospect já convertido). */
  customerId?: string | null;
  /** Restringe ao histórico de um prospect. */
  prospectId?: string | null;
  /** "todos" ou o id do vendedor. */
  vendedor?: string;
  canal?: string;
  assunto?: string;
  resultado?: string;
  q?: string;
  window?: { start?: string | null; end?: string | null } | null;
  limit?: number;
  offset?: number;
  count?: boolean;
  order?: "asc" | "desc";
};

/**
 * Linha do tempo comercial: atendimentos, WhatsApp, telefone, redes
 * sociais, visitas externas, prospecções, follow-ups, reagendamentos,
 * conversões e cancelamentos em uma única lista ordenada (ETAPA 5 — §8).
 */
export async function fetchCommercialTimeline(
  options: TimelineQueryOptions,
): Promise<{ rows: TimelineEvent[]; count: number }> {
  const {
    companyId,
    customerId,
    prospectId,
    vendedor,
    canal,
    assunto,
    resultado,
    q,
    window,
    limit = 30,
    offset = 0,
    count = false,
    order = "desc",
  } = options;

  if (!isValidCompanyId(companyId)) return { rows: [], count: 0 };
  let query = supabase
    .from("crm_commercial_timeline")
    .select("*", count ? { count: "exact" } : undefined)
    .eq("company_id", companyId);

  if (customerId) query = query.eq("resolved_customer_id", customerId);
  if (prospectId) query = query.eq("prospect_id", prospectId);
  if (vendedor && vendedor !== "todos") query = query.eq("seller_id", vendedor);
  if (canal && canal !== "todos") query = query.eq("channel", canal);
  if (resultado && resultado !== "todos") query = query.eq("result", resultado);
  if (assunto) query = query.ilike("subject", `%${sanitizeSearch(assunto)}%`);

  const term = sanitizeSearch(q ?? "");
  if (term) {
    query = query.or(
      `customer_name.ilike.%${term}%,prospect_name.ilike.%${term}%,subject.ilike.%${term}%,description.ilike.%${term}%,notes.ilike.%${term}%,result_notes.ilike.%${term}%`,
    );
  }

  if (window?.start) query = query.gte("event_at", window.start);
  if (window?.end) query = query.lt("event_at", window.end);

  const { data, error, count: total } = await query
    .order("event_at", { ascending: order === "asc", nullsFirst: false })
    .range(offset, offset + limit - 1);

  if (error) {
    console.error("[CRM] Erro ao carregar o histórico comercial:", error.message);
    throw error;
  }
  return { rows: (data as TimelineEvent[]) ?? [], count: total ?? 0 };
}

/* =========================================================
   ETAPA 6 — Central de alertas, painel gerencial e auditoria.

   - A central de alertas reaproveita `crm_notifications` (nenhuma
     tabela nova) e a RPC `crm_alerts_center`;
   - o painel gerencial usa a agregação `crm_management_dashboard`
     (todos os números vêm do banco, nunca do front-end);
   - "marcar como visto" é apenas leitura: NÃO conclui o
     compromisso nem altera a etapa da prospecção.
   ========================================================= */

export type AlertSeverity = "info" | "atencao" | "critico";

/** Rótulos dos tipos de alerta da central (ETAPA 6 — §1). */
export const ALERT_TYPE_LABEL: Record<string, string> = {
  vencido: "Compromisso vencido",
  proximo: "Próximo compromisso",
  hoje: "Retorno do dia",
  imediato: "Compromisso imediato",
  reagendamento: "Compromisso reagendado",
  retorno_agendado: "Retorno agendado",
  atendimento_criado: "Novo atendimento atribuído",
  prospec_aguardando_contato: "Prospecção aguardando contato",
  prospec_sem_acompanhamento: "Prospecção sem acompanhamento",
};

/** Rótulos da severidade do alerta (ETAPA 6 — §1). */
export const ALERT_SEVERITY_LABEL: Record<AlertSeverity, string> = {
  info: "Informativo",
  atencao: "Atenção",
  critico: "Crítico",
};

export type CrmAlertCenterItem = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  client_name: string | null;
  seller_name: string | null;
  seller_type: string | null;
  scheduled_at: string | null;
  created_at: string;
  viewed_at: string | null;
  severity: AlertSeverity;
  action_kind: string | null;
  action_label: string | null;
  interaction_id: string | null;
  prospect_id: string | null;
  status_derived: string | null;
};

/** Lê a central de alertas da empresa (visibilidade validada no banco). */
export async function fetchAlertCenter(companyId: string): Promise<CrmAlertCenterItem[]> {
  if (!isValidCompanyId(companyId)) return [];
  const { data, error } = await supabase.rpc("crm_alerts_center", { p_company: companyId });
  if (error) {
    console.error("[CRM] Erro ao carregar a central de alertas:", error.message);
    return [];
  }
  return (data as CrmAlertCenterItem[]) ?? [];
}

/**
 * Marca o alerta como visto (ou desfaz a marcação).
 * Apenas estado de leitura — o compromisso NÃO é concluído.
 */
export async function markAlertViewed(
  companyId: string,
  notificationId: string,
  viewed = true,
): Promise<void> {
  if (!isValidCompanyId(companyId)) throw new Error("Empresa não selecionada.");
  const { error } = await supabase.rpc("crm_set_alert_viewed", {
    p_company: companyId,
    p_notification: notificationId,
    p_viewed: viewed,
  });
  if (error) {
    console.error("[CRM] Erro ao marcar o alerta como visto:", error.message);
    throw error;
  }
}

/**
 * Materializa os alertas a partir dos dados reais do banco
 * (próximos compromissos, vencidos, retornos do dia, prospecções
 * aguardando contato e sem acompanhamento recente).
 */
export async function syncAlerts(companyId: string, minutes = 15): Promise<number> {
  if (!isValidCompanyId(companyId)) throw new Error("Empresa não selecionada.");
  const { data, error } = await supabase.rpc("crm_sync_alerts", {
    p_company: companyId,
    p_minutes: minutes,
  });
  if (error) {
    console.error("[CRM] Erro ao sincronizar os alertas:", error.message);
    throw error;
  }
  return Number(data ?? 0);
}

/* ---------- Períodos do painel gerencial (§3) ---------- */

export type GerencialPeriodKey =
  | "hoje"
  | "7dias"
  | "30dias"
  | "mes_atual"
  | "mes_anterior"
  | "personalizado";

export const GERENCIAL_PERIODO_OPTIONS: { value: GerencialPeriodKey; label: string }[] = [
  { value: "hoje", label: "Hoje" },
  { value: "7dias", label: "Últimos 7 dias" },
  { value: "30dias", label: "Últimos 30 dias" },
  { value: "mes_atual", label: "Mês atual" },
  { value: "mes_anterior", label: "Mês anterior" },
  { value: "personalizado", label: "Período personalizado" },
];

/** Primeiro dia do mês anterior (no fuso da empresa). */
function firstDayOfPreviousMonth(timeZone: string, anchor: Date): string {
  const today = localDate(timeZone, anchor);
  const [year, month] = today.split("-");
  const prevMonth = month === "01" ? "12" : String(Number(month) - 1).padStart(2, "0");
  const prevYear = month === "01" ? Number(year) - 1 : Number(year);
  return `${prevYear}-${prevMonth}-01`;
}

/** Janela do período gerencial (início e fim em UTC, fuso da empresa). */
export function gerencialPeriodBounds(
  timeZone: string,
  period: GerencialPeriodKey,
  anchor: Date = new Date(),
  custom?: { start?: string | null; end?: string | null },
): { start: string; end: string } {
  const today = localDate(timeZone, anchor);
  if (period === "hoje") {
    return {
      start: zonedToUtc(today, "00:00", timeZone),
      end: zonedToUtc(addDays(today, 1), "00:00", timeZone),
    };
  }
  if (period === "7dias") {
    return {
      start: zonedToUtc(addDays(today, -6), "00:00", timeZone),
      end: zonedToUtc(addDays(today, 1), "00:00", timeZone),
    };
  }
  if (period === "30dias") {
    return {
      start: zonedToUtc(addDays(today, -29), "00:00", timeZone),
      end: zonedToUtc(addDays(today, 1), "00:00", timeZone),
    };
  }
  if (period === "mes_anterior") {
    const first = firstDayOfPreviousMonth(timeZone, anchor);
    const [year, month] = first.split("-");
    const nextMonth =
      month === "12"
        ? `${Number(year) + 1}-01-01`
        : `${year}-${String(Number(month) + 1).padStart(2, "0")}-01`;
    return {
      start: zonedToUtc(first, "00:00", timeZone),
      end: zonedToUtc(nextMonth, "00:00", timeZone),
    };
  }
  if (period === "personalizado" && custom?.start && custom?.end) {
    return {
      start: zonedToUtc(custom.start, "00:00", timeZone),
      end: zonedToUtc(addDays(custom.end, 1), "00:00", timeZone),
    };
  }
  /* Mês atual (padrão). */
  const [year, month] = today.split("-");
  const first = `${year}-${month}-01`;
  const nextMonth =
    month === "12"
      ? `${Number(year) + 1}-01-01`
      : `${year}-${String(Number(month) + 1).padStart(2, "0")}-01`;
  return {
    start: zonedToUtc(first, "00:00", timeZone),
    end: zonedToUtc(nextMonth, "00:00", timeZone),
  };
}

/* ---------- Filtros gerenciais (§6) ---------- */

export type GerencialFilters = {
  /** "todos" ou o id do vendedor. */
  vendedor: string;
  /** "todos" | "interno" | "externo". */
  tipoVendedor: string;
  /** "todos" ou o canal. */
  canal: string;
  /** "todos" | "pendente" | "vencido" | "concluido" | "cancelado". */
  situacao: string;
  /** "todos" ou a etapa do funil. */
  etapa: string;
};

export const EMPTY_GERENCIAL_FILTERS: GerencialFilters = {
  vendedor: "todos",
  tipoVendedor: "todos",
  canal: "todos",
  situacao: "todos",
  etapa: "todos",
};

/* ---------- Painel gerencial (§3, §4, §5, §7) ---------- */

export type ManagementKpis = {
  total_atendimentos: number;
  total_prospeccoes: number;
  clientes_convertidos: number;
  oportunidades_perdidas: number;
  compromissos_vencidos: number;
  followups_concluidos: number;
  followups_pendentes: number;
  taxa_conversao: number;
};

export type ManagementQuality = {
  indice_conversao: number;
  indice_cumprimento_retornos: number;
  indice_pendencias_vencidas: number;
  base_calculo: {
    oportunidades_encerradas: number;
    followups_concluidos: number;
    followups_concluidos_no_prazo: number;
    compromissos_periodo: number;
    compromissos_vencidos: number;
  };
};

export type ManagementRankingRow = {
  user_id: string;
  nome: string;
  tipo: string;
  atendimentos_realizados: number;
  prospeccoes_realizadas: number;
  followups_realizados: number;
  clientes_convertidos: number;
  oportunidades_perdidas: number;
  compromissos_vencidos: number;
  taxa_conversao: number;
};

export type ManagementSeries = {
  atendimentos_por_dia: { dia: string; total: number }[];
  prospeccoes_por_dia: { dia: string; total: number }[];
  conversoes_por_dia: { dia: string; total: number }[];
  atendimentos_por_canal: { canal: string | null; total: number }[];
  vencidos_versus_concluidos: { dia: string; concluidos: number; vencidos: number }[];
  produtividade_por_vendedor: { nome: string; atendimentos: number; followups: number }[];
};

export type ManagementDashboard = {
  periodo: { inicio: string; fim: string };
  filtros: {
    vendedor: string | null;
    tipo_vendedor: string | null;
    canal: string | null;
    situacao: string | null;
    etapa: string | null;
  };
  kpis: ManagementKpis;
  qualidade: ManagementQuality;
  ranking: ManagementRankingRow[];
  series: ManagementSeries;
};

export const EMPTY_MANAGEMENT_DASHBOARD: ManagementDashboard = {
  periodo: { inicio: "", fim: "" },
  filtros: {
    vendedor: null,
    tipo_vendedor: null,
    canal: null,
    situacao: null,
    etapa: null,
  },
  kpis: {
    total_atendimentos: 0,
    total_prospeccoes: 0,
    clientes_convertidos: 0,
    oportunidades_perdidas: 0,
    compromissos_vencidos: 0,
    followups_concluidos: 0,
    followups_pendentes: 0,
    taxa_conversao: 0,
  },
  qualidade: {
    indice_conversao: 0,
    indice_cumprimento_retornos: 0,
    indice_pendencias_vencidas: 0,
    base_calculo: {
      oportunidades_encerradas: 0,
      followups_concluidos: 0,
      followups_concluidos_no_prazo: 0,
      compromissos_periodo: 0,
      compromissos_vencidos: 0,
    },
  },
  ranking: [],
  series: {
    atendimentos_por_dia: [],
    prospeccoes_por_dia: [],
    conversoes_por_dia: [],
    atendimentos_por_canal: [],
    vencidos_versus_concluidos: [],
    produtividade_por_vendedor: [],
  },
};

/**
 * Carrega o painel gerencial "Desempenho comercial".
 * Todos os números vêm da agregação do banco; a RPC força o escopo
 * do vendedor quando o usuário não é gestor (§8).
 */
export async function fetchManagementDashboard(params: {
  companyId: string;
  start: string;
  end: string;
  filters?: Partial<GerencialFilters>;
}): Promise<ManagementDashboard> {
  if (!isValidCompanyId(params.companyId)) return EMPTY_MANAGEMENT_DASHBOARD;
  const filters = { ...EMPTY_GERENCIAL_FILTERS, ...(params.filters ?? {}) };
  const { data, error } = await supabase.rpc("crm_management_dashboard", {
    p_company: params.companyId,
    p_start: params.start,
    p_end: params.end,
    p_seller: filters.vendedor && filters.vendedor !== "todos" ? filters.vendedor : null,
    p_seller_type: filters.tipoVendedor !== "todos" ? filters.tipoVendedor : null,
    p_channel: filters.canal !== "todos" ? filters.canal : null,
    p_status: filters.situacao !== "todos" ? filters.situacao : null,
    p_stage: filters.etapa !== "todos" ? filters.etapa : null,
  });
  if (error) {
    console.error("[CRM] Erro ao carregar o painel gerencial:", error.message);
    throw error;
  }
  const payload = (data ?? {}) as Partial<ManagementDashboard>;
  return {
    ...EMPTY_MANAGEMENT_DASHBOARD,
    ...payload,
    kpis: { ...EMPTY_MANAGEMENT_DASHBOARD.kpis, ...(payload.kpis ?? {}) },
    qualidade: {
      ...EMPTY_MANAGEMENT_DASHBOARD.qualidade,
      ...(payload.qualidade ?? {}),
      base_calculo: {
        ...EMPTY_MANAGEMENT_DASHBOARD.qualidade.base_calculo,
        ...(payload.qualidade?.base_calculo ?? {}),
      },
    },
    ranking: payload.ranking ?? [],
    series: { ...EMPTY_MANAGEMENT_DASHBOARD.series, ...(payload.series ?? {}) },
  };
}

/* ---------- Auditoria comercial (§9) ---------- */

/**
 * Entrada unificada da auditoria comercial.
 *
 * Reúne, no mesmo formato, as trilhas de atendimento
 * (`service_interaction_history`) e de prospecção (`crm_prospect_history`),
 * preservando os valores anteriores e novos registrados pelo banco.
 */
export type CommercialAuditEntry = {
  id: string;
  /** "atendimento" ou "prospeccao" — indica a trilha de origem. */
  source: "atendimento" | "prospeccao";
  action: string;
  from_status: string | null;
  to_status: string | null;
  notes: string | null;
  actor_id: string | null;
  created_at: string;
  previous_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
};

function toAuditEntry(
  row: unknown,
  source: "atendimento" | "prospeccao",
): CommercialAuditEntry {
  const item = (row ?? {}) as Record<string, unknown>;
  return {
    id: String(item.id ?? ""),
    source,
    action: String(item.action ?? ""),
    from_status: (item.from_status as string | null) ?? null,
    to_status: (item.to_status as string | null) ?? null,
    notes: (item.notes as string | null) ?? null,
    actor_id: (item.actor_id as string | null) ?? null,
    created_at: String(item.created_at ?? ""),
    previous_values: (item.previous_values as Record<string, unknown> | null) ?? null,
    new_values: (item.new_values as Record<string, unknown> | null) ?? null,
  };
}

/**
 * Lê a auditoria comercial dos registros informados.
 *
 * A leitura é sempre feita por identificador — a visibilidade continua
 * sendo validada pelas políticas RLS do banco (o vendedor só enxerga o
 * histórico dos próprios atendimentos e prospecções).
 */
export async function fetchCommercialAudit(params: {
  interactionIds?: string[];
  prospectIds?: string[];
}): Promise<CommercialAuditEntry[]> {
  const interactionIds = (params.interactionIds ?? []).filter(Boolean);
  const prospectIds = (params.prospectIds ?? []).filter(Boolean);
  if (!interactionIds.length && !prospectIds.length) return [];

  const entries: CommercialAuditEntry[] = [];

  if (interactionIds.length) {
    const { data, error } = await supabase
      .from("service_interaction_history")
      .select(
        "id,action,from_status,to_status,notes,actor_id,created_at,previous_values,new_values",
      )
      .in("interaction_id", interactionIds)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) {
      console.error(
        "[CRM] Erro ao carregar a auditoria do atendimento:",
        error.message,
      );
    }
    for (const row of data ?? []) entries.push(toAuditEntry(row, "atendimento"));
  }

  if (prospectIds.length) {
    const { data, error } = await supabase
      .from("crm_prospect_history")
      .select(
        "id,action,from_status,to_status,notes,actor_id,created_at,previous_values,new_values",
      )
      .in("prospect_id", prospectIds)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) {
      console.error(
        "[CRM] Erro ao carregar a auditoria da prospecção:",
        error.message,
      );
    }
    for (const row of data ?? []) entries.push(toAuditEntry(row, "prospeccao"));
  }

  return entries.sort((a, b) =>
    a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0,
  );
}

/** Rótulos dos campos registrados nos valores anteriores/novos. */
export const AUDIT_FIELD_LABEL: Record<string, string> = {
  responsavel: "Responsável",
  assunto: "Assunto",
  canal: "Canal",
  situacao: "Situação",
  status: "Situação",
  tipo_vendedor: "Tipo de vendedor",
  etapa: "Etapa da prospecção",
  empresa: "Empresa",
  proximo_contato: "Próximo contato",
  resultado: "Resultado",
  observacoes: "Observações",
  objetivo: "Objetivo",
  local: "Local",
};

/** Diferença entre os valores anteriores e novos de uma entrada de auditoria. */
export type AuditDiffItem = {
  campo: string;
  anterior: string;
  novo: string;
};

export function formatAuditValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") {
    // UUIDs de responsável são exibidos de forma resumida.
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
      return value.slice(0, 8);
    }
    return value;
  }
  return JSON.stringify(value);
}

/**
 * Calcula as diferenças entre os valores anteriores e novos.
 * Retorna lista vazia quando a operação não alterou campos.
 *
 * O `resolve` permite que a camada de apresentação substitua o valor
 * bruto (por exemplo, um UUID de responsável) por um rótulo legível.
 */
export function auditDiff(
  previous: Record<string, unknown> | null,
  next: Record<string, unknown> | null,
  resolve?: (value: unknown, campo: string) => string,
): AuditDiffItem[] {
  if (!previous && !next) return [];
  const format = resolve ?? ((value: unknown) => formatAuditValue(value));
  const keys = new Set([...Object.keys(previous ?? {}), ...Object.keys(next ?? {})]);
  const diff: AuditDiffItem[] = [];
  keys.forEach((key) => {
    const before = format(previous?.[key], key);
    const after = format(next?.[key], key);
    if (before === after) return;
    diff.push({
      campo: AUDIT_FIELD_LABEL[key] ?? key,
      anterior: before,
      novo: after,
    });
  });
  return diff;
}

/** Nomes dos usuários (para exibir quem executou a operação). */
export async function fetchActorNames(ids: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return {};
  const { data, error } = await supabase
    .from("profiles")
    .select("id,name")
    .in("id", unique);
  if (error) {
    console.error("[CRM] Erro ao carregar os responsáveis pela auditoria:", error.message);
    return {};
  }
  const map: Record<string, string> = {};
  for (const row of (data ?? []) as { id: string; name: string | null }[]) {
    map[row.id] = row.name ?? "Usuário";
  }
  return map;
}

/** Rótulo do tipo de evento da linha do tempo (ETAPA 5 — §8). */
export const TIMELINE_KIND_LABEL: Record<string, string> = {
  atendimento: "Atendimento",
  agendamento: "Agendamento",
  follow_up: "Retorno programado",
  criado: "Registro criado",
  atualizado: "Registro atualizado",
  reagendado: "Reagendado",
  concluido: "Concluído",
  cancelado: "Cancelado",
  resultado_registrado: "Resultado registrado",
  follow_up_criado: "Retorno agendado",
  follow_up_cancelado: "Retorno cancelado",
  vinculado: "Vinculado a um registro anterior",
  perdido: "Prospecção perdida",
  convertido: "Convertido em cliente",
};
