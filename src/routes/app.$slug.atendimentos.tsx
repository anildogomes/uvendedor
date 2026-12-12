import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowLeft,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Target,
  TrendingUp,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth";
import { PERMISSIONS, usePermission } from "@/hooks/use-permission";
import { supabase } from "@/integrations/supabase/client";
import { AgendaPanel, FollowUpPanel } from "@/components/crm/agenda-panels";
import { AtendimentoForm } from "@/components/crm/atendimento-form";
import { AtendimentoDetail } from "@/components/crm/atendimento-detail";
import { CancelarForm } from "@/components/crm/cancelar-form";
import { CompromissoDetail } from "@/components/crm/compromisso-detail";
import { ProgramarRetornoDialog } from "@/components/crm/programar-retorno-dialog";
import { ProspectForm } from "@/components/crm/prospect-form";
import { ProspectPanel } from "@/components/crm/prospect-panel";
import { ProspectDetail } from "@/components/crm/prospect-detail";
import { ProspectStageDialog } from "@/components/crm/prospect-stage-dialog";
import { ProspectConvertDialog } from "@/components/crm/prospect-convert-dialog";
import { ProspectScheduleDialog } from "@/components/crm/prospect-schedule-dialog";
import { CustomerHistoryDialog } from "@/components/crm/customer-history-dialog";
import { CommercialTimeline } from "@/components/crm/commercial-timeline";
import { AlertsCenter } from "@/components/crm/alerts-center";
import { ManagementDashboardPanel } from "@/components/crm/management-dashboard";
import { ReagendarForm } from "@/components/crm/reagendar-form";
import { RetornoPrompt } from "@/components/crm/retorno-prompt";
import {
  consumeOpenCrmFormRequest,
  setCrmFormOpen,
  subscribeOpenCrmForm,
} from "@/lib/crm-form-bridge";
import {
  ConditionRow,
  SegmentedControl,
  filterCardClass,
  filterTriggerClass,
} from "@/components/filter-panel-primitives";
import { cn } from "@/lib/utils";
import {
  CHANNEL_LABEL,
  CHANNEL_OPTIONS,
  CRM_SCHEMA_MISSING_MESSAGE,
  crmLoadErrorMessage,
  EMPTY_INDICATORS,
  EMPTY_PROSPECT_INDICATORS,
  PERIODO_OPTIONS,
  PROSPECT_ORIGIN_OPTIONS,
  PROSPECT_STATUS_LABEL,
  PROXIMIDADE_MINUTOS,
  RESULT_LABEL,
  RESULT_OPTIONS,
  SELLER_TYPE_LABEL,
  SITUACAO_OPTIONS,
  STATUS_LABEL,
  agendaWindow,
  cancelAppointment,
  defaultFilters,
  defaultProspectFilters,
  fetchAlertCenter,
  fetchAppointmentById,
  fetchAppointments,
  fetchClassifications,
  fetchCommercialTimeline,
  fetchCompany,
  fetchCrmIndicators,
  fetchCustomerInteractions,
  fetchFollowUpBuckets,
  fetchFollowUpsOf,
  fetchLastCompletedByCustomer,
  fetchProspectIndicators,
  fetchProspectOverview,
  fetchProspectOverviewById,
  fetchProspects,
  fetchSellers,
  fmtDate,
  fmtTime,
  isCrmSchemaMissing,
  isSuccessfulContact,
  localDate,
  localPeriodBounds,
  markAlertViewed,
  registerContact,
  syncAlerts,
  type AgendaView,
  type Appointment,
  type CrmAlertCenterItem,
  type CrmFilters,
  type CrmIndicators,
  type CustomerInteraction,
  type FollowUpBuckets,
  type PeriodoFilter,
  type Prospect,
  type ProspectIndicators,
  type ProspectListFilters,
  type ProspectOverview,
  type Seller,
  type TimelineEvent,
} from "@/lib/crm-commercial";

export const Route = createFileRoute("/app/$slug/atendimentos")({
  head: () => ({
    meta: [
      { title: "Agendamentos — Uvendedor" },
      {
        name: "description",
        content: "Gerencie atendimentos, compromissos e retornos comerciais do Uvendedor.",
      },
      { property: "og:title", content: "Agendamentos — Uvendedor" },
      {
        property: "og:description",
        content: "CRM comercial do Uvendedor: atendimentos, agenda e follow-ups.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AgendamentosPage,
});

type TabKey =
  | "visao"
  | "agenda"
  | "atendimentos"
  | "followup"
  | "prospec"
  | "historico"
  /* ETAPA 6 — central de alertas e painel gerencial. */
  | "alertas"
  | "desempenho";

const PAGE_SIZE = 20;

const TAB_TIPO: Record<TabKey, CrmFilters["tipo"]> = {
  visao: "todos",
  /* A agenda e o follow-up trabalham com compromissos (agendamentos e
     retornos); o conceito é filtrado dentro de cada tela. */
  agenda: "todos",
  atendimentos: "atendimento",
  followup: "todos",
  prospec: "todos",
  historico: "atendimento",
  /* A central de alertas e o painel gerencial têm escopo próprio
     (visibilidade validada na RPC do banco). */
  alertas: "todos",
  desempenho: "todos",
};

/** Conceitos exibidos na agenda (§1/§2). */
const AGENDA_TIPO_OPTIONS: { value: CrmFilters["tipo"]; label: string }[] = [
  { value: "todos", label: "Todos os compromissos" },
  { value: "agendamento", label: "Agendamentos" },
  { value: "follow_up", label: "Retornos (follow-up)" },
];

/** Estado do aviso "deseja agendar um novo retorno?" (§7). */
type RetornoPromptState = {
  open: boolean;
  /** Atendimento que acabou de ser registrado. */
  interactionId: string;
  /** Compromisso de origem (concluído ou mantido como pendente). */
  originId: string;
  /** O contato foi efetivamente realizado? */
  sucesso: boolean;
  channel: string | null;
  objective: string | null;
};

/** Compromissos comercializados: agendamentos e retornos (§1/§3). */
const COMPROMISSOS = ["agendamento", "follow_up"];

/** Etapas do funil de prospecção (§3) — filtro da listagem (§7). */
const PROSPECT_STAGE_OPTIONS = [
  { value: "todos", label: "Todas as etapas" },
  { value: "novo", label: PROSPECT_STATUS_LABEL.novo },
  { value: "primeiro_contato", label: PROSPECT_STATUS_LABEL.primeiro_contato },
  { value: "em_negociacao", label: PROSPECT_STATUS_LABEL.em_negociacao },
  { value: "aguardando_retorno", label: PROSPECT_STATUS_LABEL.aguardando_retorno },
  { value: "convertido", label: PROSPECT_STATUS_LABEL.convertido },
  { value: "perdidas", label: "Perdidas / sem interesse" },
];

/** Situação do retorno do prospect (§7). */
const PROSPECT_FOLLOWUP_OPTIONS = [
  { value: "todos", label: "Todos" },
  { value: "vencido", label: "Com retorno vencido" },
  { value: "sem_proximo_contato", label: "Sem próximo contato" },
];

function useDebounced<T>(value: T, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function periodWindow(timeZone: string, periodo: CrmFilters["periodo"]) {
  if (periodo === "todos") return null;
  return localPeriodBounds(
    timeZone,
    periodo === "hoje" ? "dia" : periodo === "semana" ? "semana" : "mes",
  );
}

function AgendamentosPage() {
  const { slug } = useParams({ from: "/app/$slug/atendimentos" });
  const { user, currentCompanyId } = useAuth();
  const { allowed: canManageCrm } = usePermission(PERMISSIONS.MANAGE_CRM);

  const [timeZone, setTimeZone] = useState("America/Fortaleza");
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [classifications, setClassifications] = useState<
    { categoria: string; codigo: string; ordem: number; rotulo: string; valor: string }[]
  >([]);
  const [filters, setFilters] = useState<CrmFilters>(() => defaultFilters(""));
  /* A agenda é a tela de trabalho do dia: é ela que abre por padrão. */
  const [tab, setTab] = useState<TabKey>("agenda");
  const [page, setPage] = useState(0);

  /* Estado da agenda (ETAPA 4 — §1): visão, âncora de navegação e escopo. */
  const [agendaView, setAgendaView] = useState<AgendaView>("dia");
  const [agendaAnchor, setAgendaAnchor] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  /* Filtros da listagem de prospecções (§7) — recolhidos por padrão. */
  const [filtrosProspectAbertos, setFiltrosProspectAbertos] = useState(false);

  const [indicators, setIndicators] = useState<CrmIndicators>(EMPTY_INDICATORS);
  const [loadingIndicators, setLoadingIndicators] = useState(true);

  const [agendaRows, setAgendaRows] = useState<Appointment[]>([]);
  const [agendaCount, setAgendaCount] = useState(0);
  const [atendRows, setAtendRows] = useState<CustomerInteraction[]>([]);
  const [atendCount, setAtendCount] = useState(0);
  const [followRows, setFollowRows] = useState<Appointment[]>([]);
  const [agendaOverdue, setAgendaOverdue] = useState<Appointment[]>([]);
  const [followBuckets, setFollowBuckets] = useState<FollowUpBuckets | null>(null);
  const [lastCompleted, setLastCompleted] = useState<Record<string, CustomerInteraction>>({});
  const [histRows, setHistRows] = useState<CustomerInteraction[]>([]);
  const [histCount, setHistCount] = useState(0);
  const [prospects, setProspects] = useState<Prospect[]>([]);

  /* ETAPA 5 — prospecções e histórico comercial (§1, §3, §7, §8, §9, §11) */
  const [prospectFilters, setProspectFilters] = useState<ProspectListFilters>(() =>
    defaultProspectFilters(""),
  );
  const [prospectRows, setProspectRows] = useState<ProspectOverview[]>([]);
  const [prospectTotal, setProspectTotal] = useState(0);
  const [prospectPage, setProspectPage] = useState(0);
  const [loadingProspects, setLoadingProspects] = useState(false);
  const [prospectIndicators, setProspectIndicators] = useState<ProspectIndicators>(
    EMPTY_PROSPECT_INDICATORS,
  );
  const [loadingProspectIndicators, setLoadingProspectIndicators] = useState(false);
  const [timelineRows, setTimelineRows] = useState<TimelineEvent[]>([]);
  const [timelineTotal, setTimelineTotal] = useState(0);
  const [timelinePage, setTimelinePage] = useState(0);
  const [timelineOrder, setTimelineOrder] = useState<"asc" | "desc">("desc");
  const [selectedProspect, setSelectedProspect] = useState<ProspectOverview | null>(null);
  const [prospectDetailOpen, setProspectDetailOpen] = useState(false);
  const [editingProspect, setEditingProspect] = useState<ProspectOverview | null>(null);
  const [stageDialogOpen, setStageDialogOpen] = useState(false);
  const [convertDialogOpen, setConvertDialogOpen] = useState(false);
  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false);
  const [attendeeProspect, setAttendeeProspect] = useState<ProspectOverview | null>(null);
  const [historyCustomer, setHistoryCustomer] = useState<{ id: string; name: string } | null>(null);
  const [followUpMap, setFollowUpMap] = useState<Record<string, Appointment>>({});
  const [loadingRows, setLoadingRows] = useState(false);

  /* Aviso de banco desatualizado: quando o módulo do CRM ainda não foi
     instalado no Supabase (migrations pendentes), a causa real do erro é
     exibida na tela em vez de uma mensagem genérica. */
  const [schemaError, setSchemaError] = useState<string | null>(null);

  /* ETAPA 6 — central de alertas (§1) e painel gerencial (§3). */
  const [alerts, setAlerts] = useState<CrmAlertCenterItem[]>([]);
  const [loadingAlerts, setLoadingAlerts] = useState(false);
  const [refreshingAlerts, setRefreshingAlerts] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerInteraction | null>(null);
  const [editingFollowUp, setEditingFollowUp] = useState<Appointment | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailRow, setDetailRow] = useState<CustomerInteraction | null>(null);
  const [detailFollowUp, setDetailFollowUp] = useState<Appointment | null>(null);
  const [prospectFormOpen, setProspectFormOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  /* Compromissos (ETAPA 4 — §7/§8/§9/§10). */
  const [compromissoOpen, setCompromissoOpen] = useState(false);
  const [compromissoRow, setCompromissoRow] = useState<Appointment | null>(null);
  const [reagendarRow, setReagendarRow] = useState<Appointment | null>(null);
  const [cancelarRow, setCancelarRow] = useState<Appointment | null>(null);
  const [originAppointment, setOriginAppointment] = useState<Appointment | null>(null);
  const [retornoPrompt, setRetornoPrompt] = useState<RetornoPromptState | null>(null);
  const [novoRetornoOpen, setNovoRetornoOpen] = useState(false);

  const debouncedSearch = useDebounced(filters.q);
  const debouncedProspectSearch = useDebounced(prospectFilters.q);
  const companyId = currentCompanyId ?? "";

  /* Escopo efetivo dos filtros: "Meu calendário" (§2) restringe ao
     vendedor autenticado; os demais filtros valem para todas as abas. */
  const effectiveFilters = useMemo<CrmFilters>(() => {
    const vendedor = onlyMine ? (user?.id ?? "todos") : filters.vendedor;
    /* A empresa vem SEMPRE do contexto de autenticação — nunca de um estado
       que possa estar desatualizado (o id vazio faria o banco responder
       `invalid input syntax for type uuid: ""`).
       A busca textual usa o valor com DEBOUNCE: digitar dispara uma
       consulta por tecla ao banco sem necessidade. */
    return { ...filters, q: debouncedSearch, vendedor, companyId };
  }, [filters, onlyMine, user?.id, companyId, debouncedSearch]);

  const resultOptions = useMemo(() => {
    const fromDb = classifications
      .filter((c) => c.categoria === "resultado")
      .sort((a, b) => a.ordem - b.ordem);
    if (fromDb.length) return fromDb.map((c) => ({ value: c.valor, label: c.rotulo }));
    return RESULT_OPTIONS;
  }, [classifications]);

  /* ---------- Carga inicial: empresa, vendedores e dicionário ---------- */

  /**
   * Traduz o erro de carga em uma mensagem exibível. O cliente do Supabase
   * devolve um objeto simples (não é `Error`), então a causa real — por
   * exemplo, a view do CRM ainda não instalada no banco — precisa ser lida
   * do próprio erro.
   */
  const reportLoadError = useCallback((err: unknown, fallback: string) => {
    console.error("[CRM] Erro ao carregar os registros:", err);
    if (isCrmSchemaMissing(err)) setSchemaError(CRM_SCHEMA_MISSING_MESSAGE);
    toast.error(crmLoadErrorMessage(err, fallback));
  }, []);

  useEffect(() => {
    if (!companyId) return;
    let disposed = false;
    void fetchCompany(companyId).then((company) => {
      if (disposed) return;
      setTimeZone(company.timezone);
      /* A âncora da agenda segue o fuso da empresa (§4). */
      setAgendaAnchor((prev) => prev || localDate(company.timezone));
    });
    void fetchSellers(companyId).then((rows) => {
      if (!disposed) setSellers(rows);
    });
    void fetchClassifications().then((rows) => {
      if (!disposed) setClassifications(rows);
    });
    /* A lista de prospecções alimenta o seletor do formulário de
       atendimento (ETAPA 3) — o prospect é uma opção de cliente em
      _trânsito, sem duplicar o cadastro de clientes. */
    void fetchProspects({ companyId, limit: 200 })
      .then((res) => {
        if (!disposed) setProspects(res.rows);
      })
      .catch((err) => {
        if (disposed) return;
        reportLoadError(err, "Não foi possível carregar as prospecções.");
      });
    setFilters((prev) => ({ ...prev, companyId }));
    setProspectFilters((prev) => ({ ...prev, companyId }));
    return () => {
      disposed = true;
    };
  }, [companyId, reportLoadError]);

  /* ---------- Indicadores ---------- */
  const loadIndicators = useCallback(async () => {
    if (!companyId) return;
    setLoadingIndicators(true);
    const data = await fetchCrmIndicators(companyId, timeZone, effectiveFilters);
    setIndicators(data);
    setLoadingIndicators(false);
  }, [companyId, timeZone, effectiveFilters]);

  useEffect(() => {
    void loadIndicators();
  }, [loadIndicators]);

  /* ---------- Listagens (filtros e paginação aplicados no banco) ---------- */

  const loadRows = useCallback(async () => {
    if (!companyId) return;
    setLoadingRows(true);
    const offset = page * PAGE_SIZE;
    const base = { ...effectiveFilters, companyId };
    const window = periodWindow(timeZone, base.periodo);

    try {
      if (tab === "agenda") {
        /* A agenda consulta apenas a janela visionada (dia, semana ou mês) —
           nunca o histórico inteiro (§12). Os vencidos vêm em uma consulta
           à parte, sem limite de data, para nunca sumirem da tela (§5). */
        const recordKinds = base.tipo === "todos" ? COMPROMISSOS : [base.tipo];
        const agenda = await fetchAppointments({
          filters: { ...base, tipo: "todos" },
          window: agendaWindow(timeZone, agendaView, agendaAnchor || localDate(timeZone)),
          recordKinds,
          limit: 400,
          count: true,
          order: "asc",
        });
        setAgendaRows(agenda.rows);
        setAgendaCount(agenda.count);

        const vencidos = await fetchAppointments({
          filters: { ...base, tipo: "todos", situacao: "vencido" },
          recordKinds,
          limit: 100,
          order: "asc",
        });
        setAgendaOverdue(vencidos.rows);
        setSchemaError(null);
      } else if (tab === "followup") {
        /* Os cinco agrupamentos são cinco consultas ao banco (janela +
           situação); o "último atendimento" do cliente vem em lote (§12). */
        const buckets = await fetchFollowUpBuckets({
          filters: { ...base, tipo: "todos" },
          timeZone,
          limit: 60,
          recordKinds: COMPROMISSOS,
        });
        setFollowBuckets(buckets);
        const customerIds: string[] = [];
        (Object.keys(buckets) as (keyof FollowUpBuckets)[]).forEach((key) => {
          buckets[key].rows.forEach((row) => {
            if (row.customer_id) customerIds.push(row.customer_id);
          });
        });
        setLastCompleted(await fetchLastCompletedByCustomer(customerIds));
        setSchemaError(null);
      } else if (tab === "atendimentos") {
        const { rows, count } = await fetchCustomerInteractions({
          filters: base,
          window,
          limit: PAGE_SIZE,
          offset,
          count: true,
          order: "desc",
        });
        setAtendRows(rows);
        setAtendCount(count);
        const followUps = await fetchFollowUpsOf(rows.map((r) => r.id));
        const map: Record<string, Appointment> = {};
        followUps.forEach((f) => {
          if (f.follow_up_of) map[f.follow_up_of] = f;
        });
        setFollowUpMap(map);
        setSchemaError(null);
      } else if (tab === "historico" || tab === "prospec") {
        /* A linha do tempo comercial (§8) e a listagem de prospecções
           (§7) têm consultas próprias — carregadas nos efeitos
           dedicados abaixo. */
      } else if (tab === "alertas" || tab === "desempenho") {
        /* A central de alertas (§1) e o painel gerencial (§3) têm
           consultas próprias e agregadas — carregadas nos efeitos
           dedicados abaixo. Nada é carregado aqui para não duplicar
           consultas nem carregar históricos integrais (§10). */
      } else {
        // VISÃO GERAL: compromissos de hoje e pendentes
        const hoje = localPeriodBounds(timeZone, "dia");
        const { rows: today } = await fetchAppointments({
          filters: { ...base, tipo: "todos", situacao: "todos" },
          window: { start: hoje.start, end: hoje.end },
          limit: 8,
          order: "asc",
        });
        setAgendaRows(today);
        const { rows: pending } = await fetchAppointments({
          filters: { ...base, tipo: "todos", situacao: "pendente" },
          window: null,
          limit: 8,
          order: "asc",
        });
        setFollowRows(pending);
        setSchemaError(null);
      }
    } catch (err) {
      reportLoadError(err, "Não foi possível carregar os registros.");
    } finally {
      setLoadingRows(false);
    }
  }, [
    companyId,
    effectiveFilters,
    page,
    tab,
    timeZone,
    agendaView,
    agendaAnchor,
    reportLoadError,
  ]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  /* ---------- ETAPA 5 — listagem de prospecções (§7) ---------- */
  const prospectQueryFilters = useMemo<ProspectListFilters>(
    () => ({ ...prospectFilters, q: debouncedProspectSearch, companyId }),
    [prospectFilters, debouncedProspectSearch, companyId],
  );

  const loadProspectRows = useCallback(async () => {
    if (!companyId) return;
    setLoadingProspects(true);
    try {
      const { rows, count } = await fetchProspectOverview({
        filters: prospectQueryFilters,
        limit: PAGE_SIZE,
        offset: prospectPage * PAGE_SIZE,
        count: true,
      });
      setProspectRows(rows);
      setProspectTotal(count);
    } catch (err) {
      reportLoadError(err, "Não foi possível carregar as prospecções.");
    } finally {
      setLoadingProspects(false);
    }
  }, [companyId, prospectQueryFilters, prospectPage, reportLoadError]);

  const loadProspectIndicators = useCallback(async () => {
    if (!companyId) return;
    setLoadingProspectIndicators(true);
    try {
      const data = await fetchProspectIndicators(prospectQueryFilters, timeZone);
      setProspectIndicators(data);
    } finally {
      setLoadingProspectIndicators(false);
    }
  }, [companyId, prospectQueryFilters, timeZone]);

  useEffect(() => {
    void loadProspectRows();
  }, [loadProspectRows]);

  useEffect(() => {
    void loadProspectIndicators();
  }, [loadProspectIndicators]);

  /* ---------- ETAPA 5 — linha do tempo comercial (§8) ---------- */
  const loadTimeline = useCallback(async () => {
    if (!companyId) return;
    setLoadingRows(true);
    try {
      const { rows, count } = await fetchCommercialTimeline({
        companyId,
        vendedor: onlyMine ? (user?.id ?? "todos") : effectiveFilters.vendedor,
        canal: effectiveFilters.canal,
        resultado: effectiveFilters.resultado,
        window: periodWindow(timeZone, effectiveFilters.periodo),
        limit: PAGE_SIZE,
        offset: timelinePage * PAGE_SIZE,
        count: true,
        order: timelineOrder,
      });
      setTimelineRows(rows);
      setTimelineTotal(count);
    } catch (err) {
      reportLoadError(err, "Não foi possível carregar o histórico.");
    } finally {
      setLoadingRows(false);
    }
  }, [
    companyId,
    onlyMine,
    user?.id,
    effectiveFilters,
    timeZone,
    timelinePage,
    timelineOrder,
    reportLoadError,
  ]);

  useEffect(() => {
    void loadTimeline();
  }, [loadTimeline]);

  /* ---------- ETAPA 6 — central de alertas (§1) ----------
     Os alertas são materializados no banco pela RPC `crm_sync_alerts`
     (sem duplicar: `dedupe_key` por compromisso/prospecção) e lidos pela
     RPC `crm_alerts_center`, que aplica a visibilidade por perfil.
     A sincronização roda apenas na aba de alertas e sob demanda —
     sem polling excessivo. */
  const loadAlerts = useCallback(
    async (sincronizar = false) => {
      if (!companyId) return;
      if (sincronizar) setRefreshingAlerts(true);
      else setLoadingAlerts(true);
      try {
        if (sincronizar) {
          await syncAlerts(companyId, PROXIMIDADE_MINUTOS);
        }
        setAlerts(await fetchAlertCenter(companyId));
        setSchemaError(null);
      } catch (err) {
        reportLoadError(err, "Não foi possível carregar os alertas.");
      } finally {
        setLoadingAlerts(false);
        setRefreshingAlerts(false);
      }
    },
    [companyId, reportLoadError],
  );

  useEffect(() => {
    if (tab !== "alertas") return;
    void loadAlerts(false);
  }, [tab, loadAlerts]);

  /* ---------- Atualização em tempo real (sem recarregar a aplicação) ---------- */
  const refreshRef = useRef<() => void>(() => {});
  refreshRef.current = () => {
    void loadIndicators();
    void loadRows();
  };

  useEffect(() => {
    if (!companyId) return;
    const channel = supabase
      .channel(`crm-agenda-${companyId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "service_interactions",
          filter: `company_id=eq.${companyId}`,
        },
        () => refreshRef.current(),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "crm_prospects",
          filter: `company_id=eq.${companyId}`,
        },
        () => refreshRef.current(),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [companyId]);

  /* ---------- Relógio do vencimento (§4/§6) ----------
     A situação vencida é derivada do relógio atual; o ticker mantém a agenda
     e o follow-up em dia sem depender de atualização manual nem apenas do
     realtime. */
  useEffect(() => {
    const timer = window.setInterval(() => refreshRef.current(), 60000);
    return () => window.clearInterval(timer);
  }, []);

  /* ---------- Ponte com o cabeçalho do CRM (abertura dos formulários) ---------- */
  useEffect(() => {
    const handleRequest = () => {
      if (consumeOpenCrmFormRequest("atendimento")) openNewAtendimento();
      if (consumeOpenCrmFormRequest("prospeccao")) setProspectFormOpen(true);
    };
    handleRequest();
    return subscribeOpenCrmForm(handleRequest);
  }, []);

  /* Estado dos formulários para quem consulta a ponte. */
  useEffect(() => {
    setCrmFormOpen("atendimento", formOpen);
  }, [formOpen]);
  useEffect(() => {
    setCrmFormOpen("prospeccao", prospectFormOpen);
  }, [prospectFormOpen]);

  /* ---------- Ações ---------- */
  function updateFilter<K extends keyof CrmFilters>(key: K, value: CrmFilters[K]) {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(0);
  }

  function goToTab(next: TabKey) {
    setTab(next);
    setPage(0);
    setProspectPage(0);
    setTimelinePage(0);
    setFilters((prev) => ({ ...prev, tipo: TAB_TIPO[next] }));
  }

  function openNewAtendimento() {
    setEditing(null);
    setEditingFollowUp(null);
    setFormOpen(true);
  }

  async function openAtendimentoDetail(row: CustomerInteraction) {
    setDetailRow(row);
    setDetailFollowUp(null);
    setDetailOpen(true);
    if (row.next_appointment_id) {
      const followUp = await fetchAppointmentById(row.next_appointment_id);
      setDetailFollowUp(followUp);
    }
  }

  function startEditing(row: CustomerInteraction, followUp: Appointment | null) {
    setEditing(row);
    setEditingFollowUp(followUp);
    setDetailOpen(false);
    setFormOpen(true);
  }

  function afterChange() {
    void loadIndicators();
    void loadRows();
    void loadProspectRows();
    void loadProspectIndicators();
    void loadTimeline();
    if (tab === "alertas") void loadAlerts(false);
  }

  /* ---------- ETAPA 6 — ações da central de alertas (§1) ---------- */

  /** Abre o compromisso relacionado ao alerta (compromissos e retornos). */
  async function openAlertInteraction(interactionId: string) {
    const row = await fetchAppointmentById(interactionId);
    if (!row) {
      toast.info("Este registro não está mais disponível.");
      return;
    }
    openCompromisso(row);
  }

  /** Abre a prospecção relacionada ao alerta. */
  async function openAlertProspect(prospectId: string) {
    const row = await fetchProspectOverviewById(companyId, prospectId);
    if (!row) {
      toast.info("Esta prospecção não está mais disponível.");
      return;
    }
    openProspectDetail(row);
  }

  /**
   * Marca o alerta como visto (ou desfaz). Apenas estado de leitura:
   * NÃO conclui o compromisso nem altera a etapa da prospecção.
   */
  async function toggleAlertViewed(alert: CrmAlertCenterItem, viewed: boolean) {
    try {
      await markAlertViewed(companyId, alert.id, viewed);
      setAlerts((prev) =>
        prev.map((row) =>
          row.id === alert.id
            ? { ...row, viewed_at: viewed ? new Date().toISOString() : null }
            : row,
        ),
      );
      toast.success(
        viewed
          ? "Alerta marcado como visto. O compromisso continua pendente."
          : "Alerta marcado como não visto.",
      );
    } catch (err) {
      console.error("[CRM] Erro ao marcar o alerta como visto:", err);
      toast.error(
        err instanceof Error ? err.message : "Não foi possível marcar o alerta como visto.",
      );
    }
  }

  /* ---------- ETAPA 5 — ações das prospecções (§3, §4, §5, §6, §9) ---------- */

  /** Abre o detalhe da prospecção com o histórico de evolução. */
  function openProspectDetail(row: ProspectOverview) {
    setSelectedProspect(row);
    setProspectDetailOpen(true);
  }

  /** §4 — registra um atendimento vinculado ao prospect (formulário da ETAPA 3). */
  function startProspectAtendimento(row: ProspectOverview) {
    setProspectDetailOpen(false);
    setAttendeeProspect(row);
    setEditing(null);
    setEditingFollowUp(null);
    setOriginAppointment(null);
    setFormOpen(true);
  }

  /** §4 — programa o próximo contato (compromisso da agenda da ETAPA 4). */
  function startProspectSchedule(row: ProspectOverview) {
    setProspectDetailOpen(false);
    setSelectedProspect(row);
    setScheduleDialogOpen(true);
  }

  /** §3 — atualiza a etapa do funil (com motivo obrigatório na perda). */
  function startProspectStage(row: ProspectOverview) {
    setProspectDetailOpen(false);
    setSelectedProspect(row);
    setStageDialogOpen(true);
  }

  /** §4 — alteração do cadastro do prospect, conforme permissões. */
  function startProspectEdit(row: ProspectOverview) {
    setProspectDetailOpen(false);
    setEditingProspect(row);
    setProspectFormOpen(true);
  }

  /** §5 — conversão do prospect em cliente. */
  function startProspectConvert(row: ProspectOverview) {
    setProspectDetailOpen(false);
    setSelectedProspect(row);
    setConvertDialogOpen(true);
  }

  /** §9 — histórico completo do prospect (e do cliente já vinculado). */
  function startProspectHistory(row: ProspectOverview) {
    setProspectDetailOpen(false);
    setHistoryCustomer({
      id: row.customer_id ?? row.id,
      name: row.customer_name ?? row.company_name,
    });
  }

  /** §9 — histórico individual do cliente, a partir de atendimentos/agenda. */
  function openCustomerHistory(customerId: string | null, customerName: string | null) {
    if (!customerId) {
      toast.info("Este registro ainda não está vinculado a um cliente.");
      return;
    }
    setHistoryCustomer({ id: customerId, name: customerName ?? "cliente" });
  }

  /** Filtra a listagem pela etapa clicada no indicador (§1). */
  function filterProspectStage(stage: string) {
    setProspectFilters((prev) => ({ ...prev, etapa: stage }));
    setProspectPage(0);
    goToTab("prospec");
  }

  /* ---------- Compromissos (ETAPA 4 — §7/§8/§9/§10) ---------- */

  /** Permissão de edição do compromisso: gestores veem tudo; o vendedor
      comum só edita os compromissos que lhe são atribuídos ou que criou. */
  function canEditRow(row: Appointment): boolean {
    if (canManageCrm) return true;
    const uid = user?.id;
    return !!uid && (row.assigned_to === uid || row.created_by === uid);
  }

  function openCompromisso(row: Appointment) {
    setCompromissoRow(row);
    setCompromissoOpen(true);
  }

  /** §7 — abre o formulário de atendimento já preenchido com o compromisso. */
  function startRegisterContact(row: Appointment) {
    setCompromissoOpen(false);
    setEditing(null);
    setEditingFollowUp(null);
    setOriginAppointment(row);
    setFormOpen(true);
  }

  function startReschedule(row: Appointment) {
    setCompromissoOpen(false);
    setReagendarRow(row);
  }

  function startCancel(row: Appointment) {
    setCompromissoOpen(false);
    setCancelarRow(row);
  }

  /**
   * §7 — depois de salvo o contato a partir do follow-up: o atendimento já
   * está gravado e vinculado ao compromisso de origem; o compromisso é
   * concluído quando o retorno foi efetivamente realizado (§7.2) e, em
   * seguida, pergunta-se ao vendedor sobre um novo retorno (§7.4).
   */
  async function handleAtendimentoSaved(info: {
    id: string;
    followUpId: string | null;
    result?: string | null;
    notes?: string | null;
  }) {
    const origem = originAppointment;
    setOriginAppointment(null);
    afterChange();
    if (!origem) return;

    const sucesso = isSuccessfulContact(info.result);
    if (sucesso) {
      try {
        await registerContact({
          interactionId: origem.id,
          result: info.result ?? null,
          notes: info.notes ?? null,
          close: true,
        });
      } catch (err) {
        console.error("[CRM] Erro ao concluir o compromisso de origem:", err);
        toast.error(
          "O contato foi registrado, mas o compromisso de origem não pôde ser concluído.",
        );
      }
      afterChange();
    }
    setRetornoPrompt({
      open: true,
      interactionId: info.id,
      originId: origem.id,
      sucesso,
      channel: origem.channel ?? null,
      objective: origem.objective ?? null,
    });
  }

  function agendarNovoRetorno() {
    setNovoRetornoOpen(true);
  }

  function naoAgendarNovoRetorno() {
    setNovoRetornoOpen(false);
    setRetornoPrompt(null);
    afterChange();
  }

  /**
   * §7.5 — quando o contato não foi realizado e o vendedor agenda um novo
   * retorno, o compromisso anterior sai das pendências ativas com
   * justificativa; o histórico é preservado (nada é apagado).
   */
  async function handleNovoRetornoAgendado(_followUpId: string | null) {
    const prompt = retornoPrompt;
    setNovoRetornoOpen(false);
    setRetornoPrompt(null);
    if (prompt && !prompt.sucesso) {
      try {
        await cancelAppointment(
          prompt.originId,
          "Contato não realizado — novo retorno agendado.",
        );
      } catch (err) {
        console.error("[CRM] Erro ao encerrar o compromisso anterior:", err);
        toast.error(
          "O retorno foi agendado, mas o compromisso anterior permaneceu como pendente.",
        );
      }
    }
    afterChange();
  }

  const indicatorCards = [
    {
      key: "hoje",
      label: "Atendimentos de hoje",
      short: "Hoje",
      value: indicators.hoje,
      icon: CalendarClock,
      tone: "text-[#0a84ff]",
      onClick: () => {
        setAgendaView("dia");
        setAgendaAnchor(localDate(timeZone));
        goToTab("agenda");
        setFilters((prev) => ({ ...prev, situacao: "todos", tipo: "todos" }));
      },
    },
    {
      key: "pendentes",
      label: "Pendentes",
      short: "Pendentes",
      value: indicators.pendentes,
      icon: ClipboardList,
      tone: "text-emerald-700",
      onClick: () => {
        goToTab("followup");
        setFilters((prev) => ({ ...prev, situacao: "pendente", tipo: "todos" }));
      },
    },
    {
      key: "vencidos",
      label: "Vencidos",
      short: "Vencidos",
      value: indicators.vencidos,
      icon: Target,
      tone: "text-red-600",
      onClick: () => {
        setAgendaView("dia");
        setAgendaAnchor(localDate(timeZone));
        goToTab("agenda");
        setFilters((prev) => ({ ...prev, situacao: "todos", tipo: "todos" }));
      },
    },
    {
      key: "proximos",
      label: "Próximos retornos",
      short: "Retornos",
      value: indicators.proximosRetornos,
      icon: TrendingUp,
      tone: "text-[#5e5ce6]",
      onClick: () => {
        setAgendaView("semana");
        setAgendaAnchor(localDate(timeZone));
        goToTab("agenda");
        setFilters((prev) => ({ ...prev, situacao: "pendente", tipo: "todos" }));
      },
    },
    {
      key: "concluidos",
      label: "Concluídos no mês",
      short: "Concluídos",
      value: indicators.concluidosMes,
      icon: ClipboardList,
      tone: "text-emerald-700",
      onClick: () => {
        goToTab("historico");
        setFilters((prev) => ({ ...prev, periodo: "mes", situacao: "todos", tipo: "atendimento" }));
      },
    },
    {
      key: "prospec",
      label: "Prospecções em andamento",
      short: "Prospecções",
      value: indicators.prospectosAndamento,
      icon: Users,
      tone: "text-[#ff9f0a]",
      onClick: () => {
        goToTab("prospec");
        setFilters((prev) => ({ ...prev, situacao: "todos", periodo: "todos" }));
      },
    },
  ];

  const activeCount =
    (onlyMine || filters.vendedor !== "todos" ? 1 : 0) +
    (filters.tipoVendedor !== "todos" ? 1 : 0) +
    (filters.canal !== "todos" ? 1 : 0) +
    (filters.resultado !== "todos" ? 1 : 0) +
    (filters.situacao !== "todos" ? 1 : 0) +
    (filters.periodo !== "todos" ? 1 : 0);

  /** Etiquetas dos filtros ativos (removíveis): mostram o que está
      restringindo a lista sem precisar abrir o painel de filtros. */
  const activeChips: { key: string; label: string; clear: () => void }[] = [];
  if (onlyMine) {
    activeChips.push({
      key: "meu",
      label: "Meu calendário",
      clear: () => {
        setOnlyMine(false);
        updateFilter("vendedor", "todos");
      },
    });
  } else if (filters.vendedor !== "todos") {
    const seller = sellers.find((s) => s.user_id === filters.vendedor);
    activeChips.push({
      key: "vendedor",
      label: `Vendedor: ${seller?.name ?? "selecionado"}`,
      clear: () => updateFilter("vendedor", "todos"),
    });
  }
  if (filters.tipoVendedor !== "todos") {
    activeChips.push({
      key: "tipo",
      label: `Tipo: ${SELLER_TYPE_LABEL[filters.tipoVendedor] ?? filters.tipoVendedor}`,
      clear: () => updateFilter("tipoVendedor", "todos"),
    });
  }
  if (filters.canal !== "todos") {
    activeChips.push({
      key: "canal",
      label: `Canal: ${CHANNEL_LABEL[filters.canal] ?? filters.canal}`,
      clear: () => updateFilter("canal", "todos"),
    });
  }
  if (filters.resultado !== "todos") {
    activeChips.push({
      key: "resultado",
      label: `Resultado: ${RESULT_LABEL[filters.resultado] ?? filters.resultado}`,
      clear: () => updateFilter("resultado", "todos"),
    });
  }
  if (filters.situacao !== "todos") {
    activeChips.push({
      key: "situacao",
      label: `Situação: ${
        SITUACAO_OPTIONS.find((o) => o.value === filters.situacao)?.label ?? filters.situacao
      }`,
      clear: () => updateFilter("situacao", "todos"),
    });
  }
  if (filters.periodo !== "todos") {
    activeChips.push({
      key: "periodo",
      label: `Período: ${
        PERIODO_OPTIONS.find((o) => o.value === filters.periodo)?.label ?? filters.periodo
      }`,
      clear: () => updateFilter("periodo", "todos"),
    });
  }

  /** Etiquetas dos filtros da listagem de prospecções (§7). */
  const prospectChips: { key: string; label: string; clear: () => void }[] = [];
  if (prospectFilters.vendedor !== "todos") {
    const seller = sellers.find((s) => s.user_id === prospectFilters.vendedor);
    prospectChips.push({
      key: "pvendedor",
      label: `Vendedor: ${seller?.name ?? "selecionado"}`,
      clear: () => setProspectFilters((prev) => ({ ...prev, vendedor: "todos" })),
    });
  }
  if (prospectFilters.tipoVendedor !== "todos") {
    prospectChips.push({
      key: "ptipo",
      label: `Tipo: ${
        SELLER_TYPE_LABEL[prospectFilters.tipoVendedor] ?? prospectFilters.tipoVendedor
      }`,
      clear: () => setProspectFilters((prev) => ({ ...prev, tipoVendedor: "todos" })),
    });
  }
  if (prospectFilters.origem !== "todos") {
    prospectChips.push({
      key: "porigem",
      label: `Origem: ${
        PROSPECT_ORIGIN_OPTIONS.find((o) => o.value === prospectFilters.origem)?.label ??
        prospectFilters.origem
      }`,
      clear: () => setProspectFilters((prev) => ({ ...prev, origem: "todos" })),
    });
  }
  if (prospectFilters.etapa !== "todos") {
    prospectChips.push({
      key: "petapa",
      label: `Etapa: ${
        PROSPECT_STAGE_OPTIONS.find((o) => o.value === prospectFilters.etapa)?.label ??
        prospectFilters.etapa
      }`,
      clear: () => setProspectFilters((prev) => ({ ...prev, etapa: "todos" })),
    });
  }
  if (prospectFilters.cidade) {
    prospectChips.push({
      key: "pcidade",
      label: `Cidade: ${prospectFilters.cidade}`,
      clear: () => setProspectFilters((prev) => ({ ...prev, cidade: "" })),
    });
  }
  if (prospectFilters.followUp !== "todos") {
    prospectChips.push({
      key: "pretorno",
      label: `Retorno: ${
        PROSPECT_FOLLOWUP_OPTIONS.find((o) => o.value === prospectFilters.followUp)?.label ??
        prospectFilters.followUp
      }`,
      clear: () => setProspectFilters((prev) => ({ ...prev, followUp: "todos" })),
    });
  }
  if (prospectFilters.periodo !== "todos") {
    prospectChips.push({
      key: "pperiodo",
      label: `Período: ${
        PERIODO_OPTIONS.find((o) => o.value === prospectFilters.periodo)?.label ??
        prospectFilters.periodo
      }`,
      clear: () => setProspectFilters((prev) => ({ ...prev, periodo: "todos" })),
    });
  }

  const prospectActiveCount = prospectChips.length;

  const today = localDate(timeZone);

  /** Total de compromissos pendentes exibidos nos cinco agrupamentos. */
  const followBucketsTotal = useMemo(() => {
    if (!followBuckets) return 0;
    return (Object.keys(followBuckets) as (keyof FollowUpBuckets)[]).reduce(
      (total, key) => total + (followBuckets[key]?.count ?? 0),
      0,
    );
  }, [followBuckets]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {/* Cabeçalho compacto: voltar, título e ações em uma faixa só. */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Link
          to="/app/$slug/orders"
          params={{ slug }}
          aria-label="Voltar para Vendas"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0a84ff] text-white transition active:scale-95 lg:h-auto lg:w-auto lg:gap-1 lg:rounded-none lg:bg-transparent lg:text-muted-foreground lg:hover:text-foreground"
        >
          <ArrowLeft className="h-5 w-5 lg:h-4 lg:w-4" strokeWidth={2.5} />
          <span className="hidden text-sm lg:inline">Vendas</span>
        </Link>
        <h1 className="text-lg font-semibold tracking-tight sm:text-xl">Agendamentos</h1>

        <div className="ml-auto flex w-full items-center gap-2 sm:w-auto">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={() => {
              setRefreshing(true);
              afterChange();
              window.setTimeout(() => setRefreshing(false), 400);
            }}
            disabled={refreshing}
            aria-label="Atualizar"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Atualizar</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="flex-1 sm:flex-none"
            onClick={() => {
              setEditingProspect(null);
              setProspectFormOpen(true);
            }}
          >
            <UserPlus className="mr-2 h-4 w-4" /> Nova Prospecção
          </Button>
          <Button
            type="button"
            size="sm"
            className="flex-1 sm:flex-none"
            onClick={openNewAtendimento}
          >
            <Plus className="mr-2 h-4 w-4" /> Novo Atendimento
          </Button>
        </div>
      </div>

      {/* Aviso de banco desatualizado — orienta a instalação do módulo
          do CRM no Supabase (migrations pendentes) sem esconder a causa. */}
      {schemaError ? (
        <div className="mb-4 flex flex-wrap items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Não foi possível carregar os registros</p>
            <p className="mt-0.5 text-amber-800">{schemaError}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setSchemaError(null);
              afterChange();
            }}
          >
            <RefreshCw className="mr-2 h-4 w-4" /> Tentar novamente
          </Button>
        </div>
      ) : null}

      {/* Indicadores — faixa compacta (uma linha), cada atalho leva à
          tela correspondente. */}
      <div className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
        {indicatorCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.key}
              type="button"
              title={card.label}
              onClick={card.onClick}
              className="flex items-center gap-2 rounded-lg border border-black/[0.06] bg-white px-2 py-1.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-emerald-600/40"
            >
              <Icon className={`h-4 w-4 shrink-0 ${card.tone}`} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[10px] font-medium uppercase tracking-wide text-slate-500">
                  {card.short}
                </span>
                <span className="block text-lg font-semibold leading-tight tabular-nums text-slate-900">
                  {loadingIndicators ? "—" : card.value}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Busca e filtros — as abas de alertas (§1) e desempenho (§3)
          possuem controles próprios e não compartilham esta barra.
          Os controles ficam recolhidos por padrão: só a busca aparece e
          os filtros ativos viram etiquetas removíveis. */}
      {tab === "alertas" || tab === "desempenho" ? null : (
      <div className={`${filterCardClass} mb-3 space-y-2`}>
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={tab === "prospec" ? prospectFilters.q : filters.q}
              onChange={(e) =>
                tab === "prospec"
                  ? setProspectFilters((prev) => ({ ...prev, q: e.target.value }))
                  : updateFilter("q", e.target.value)
              }
              placeholder={
                tab === "prospec"
                  ? "Buscar por empresa, telefone ou responsável..."
                  : "Buscar por cliente, empresa, telefone ou assunto..."
              }
              className="h-9 pl-9"
              aria-label="Buscar atendimentos"
            />
          </div>
          {tab === "prospec" ? null : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 shrink-0"
              onClick={() => setFiltrosAbertos((v) => !v)}
              aria-expanded={filtrosAbertos}
              aria-label="Filtros"
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span className="hidden sm:inline">Filtros</span>
              {activeCount > 0 ? (
                <span className="ml-1 rounded-full bg-emerald-700 px-1.5 text-[10px] tabular-nums text-white">
                  {activeCount}
                </span>
              ) : null}
            </Button>
          )}
        </div>

        {tab === "prospec" || activeChips.length === 0 ? null : (
          <div className="flex flex-wrap items-center gap-1.5">
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.clear}
                className="inline-flex items-center gap-1 rounded-full border border-emerald-600/30 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 transition hover:bg-emerald-100"
              >
                {chip.label}
                <X className="h-3 w-3" />
              </button>
            ))}
          </div>
        )}

        <div
          className={cn(
            "grid gap-x-4 sm:grid-cols-2",
            tab !== "prospec" && filtrosAbertos ? "grid" : "hidden",
          )}
        >
          <ConditionRow id="filtro-vendedor" label="Vendedor">
            <Select
              value={onlyMine ? "meu" : filters.vendedor}
              onValueChange={(v) => {
                if (v === "meu") {
                  setOnlyMine(true);
                  updateFilter("vendedor", "todos");
                  return;
                }
                setOnlyMine(false);
                updateFilter("vendedor", v);
              }}
            >
              <SelectTrigger id="filtro-vendedor" className={filterTriggerClass}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os vendedores</SelectItem>
                <SelectItem value="meu">Meu calendário</SelectItem>
                {sellers.map((s) => (
                  <SelectItem key={s.user_id} value={s.user_id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </ConditionRow>

          <ConditionRow id="filtro-tipo-vendedor" label="Tipo de vendedor">
            <Select
              value={filters.tipoVendedor}
              onValueChange={(v) => updateFilter("tipoVendedor", v)}
            >
              <SelectTrigger id="filtro-tipo-vendedor" className={filterTriggerClass}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos</SelectItem>
                <SelectItem value="interno">{SELLER_TYPE_LABEL.interno}</SelectItem>
                <SelectItem value="externo">{SELLER_TYPE_LABEL.externo}</SelectItem>
              </SelectContent>
            </Select>
          </ConditionRow>

          <ConditionRow id="filtro-canal" label="Canal">
            <Select value={filters.canal} onValueChange={(v) => updateFilter("canal", v)}>
              <SelectTrigger id="filtro-canal" className={filterTriggerClass}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos</SelectItem>
                {CHANNEL_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </ConditionRow>

          <ConditionRow id="filtro-resultado" label="Resultado">
            <Select value={filters.resultado} onValueChange={(v) => updateFilter("resultado", v)}>
              <SelectTrigger id="filtro-resultado" className={filterTriggerClass}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos</SelectItem>
                {resultOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </ConditionRow>

          <ConditionRow id="filtro-situacao" label="Situação">
            <Select
              value={filters.situacao}
              onValueChange={(v) => updateFilter("situacao", v as CrmFilters["situacao"])}
            >
              <SelectTrigger id="filtro-situacao" className={filterTriggerClass}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SITUACAO_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </ConditionRow>

          {/* A agenda e o follow-up têm a própria navegação de período
              (diária/semanal/mensal e os cinco agrupamentos). */}
          {tab === "agenda" || tab === "followup" ? null : (
            <ConditionRow id="filtro-periodo" label="Período">
              <SegmentedControl
                ariaLabel="Período"
                value={filters.periodo}
                onChange={(v) => updateFilter("periodo", v)}
                options={PERIODO_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
              />
            </ConditionRow>
          )}
        </div>

        {tab === "prospec" || activeCount === 0 ? null : (
          <div className="flex items-center justify-end gap-2 border-t border-black/[0.06] pt-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-[11px]"
              onClick={() => {
                setFilters((prev) => ({
                  ...defaultFilters(companyId),
                  q: prev.q,
                  tipo: prev.tipo,
                }));
                setOnlyMine(false);
                setPage(0);
              }}
            >
              Limpar filtros
            </Button>
          </div>
        )}
      </div>
      )}

      {/* Abas */}
      <Tabs value={tab} onValueChange={(value) => goToTab(value as TabKey)}>
        <TabsList className="mb-3 flex w-full flex-wrap gap-1">
          <TabsTrigger value="visao">Visão geral</TabsTrigger>
          <TabsTrigger value="agenda">Agenda</TabsTrigger>
          <TabsTrigger value="atendimentos">Atendimentos</TabsTrigger>
          <TabsTrigger value="followup">Follow-up</TabsTrigger>
          <TabsTrigger value="prospec">Prospecções</TabsTrigger>
          <TabsTrigger value="historico">Histórico</TabsTrigger>
          <TabsTrigger value="alertas">Alertas</TabsTrigger>
          <TabsTrigger value="desempenho">Desempenho</TabsTrigger>
        </TabsList>

        {/* ---------------- VISÃO GERAL ---------------- */}
        <TabsContent value="visao" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-black/[0.06] bg-white p-3">
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Compromissos de hoje</h2>
              {loadingRows ? (
                <p className="flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando...
                </p>
              ) : agendaRows.length ? (
                <ul className="divide-y divide-black/[0.06]">
                  {agendaRows.map((row) => (
                    <li key={row.id} className="py-2">
                      <p className="truncate text-sm font-medium text-slate-800">
                        {row.subject || row.customer_name || "Compromisso"}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {fmtTime(row.scheduled_at, timeZone)} ·{" "}
                        {row.customer_name || row.prospect_company_name || "—"} ·{" "}
                        {CHANNEL_LABEL[row.channel ?? ""] ?? row.channel}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500">Nenhum compromisso para hoje.</p>
              )}
            </div>

            <div className="rounded-xl border border-black/[0.06] bg-white p-3">
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Pendentes</h2>
              {loadingRows ? (
                <p className="flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando...
                </p>
              ) : followRows.length ? (
                <ul className="divide-y divide-black/[0.06]">
                  {followRows.map((row) => (
                    <li key={row.id} className="py-2">
                      <p className="truncate text-sm font-medium text-slate-800">
                        {row.subject || row.customer_name || "Compromisso"}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {fmtDate(row.scheduled_at, timeZone)} {fmtTime(row.scheduled_at, timeZone)} ·{" "}
                        {STATUS_LABEL[row.status_derived] ?? row.status}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500">Nenhum compromisso pendente.</p>
              )}
            </div>
          </div>
        </TabsContent>

        {/* ---------------- AGENDA (ETAPA 4 — §1/§5/§6) ---------------- */}
        <TabsContent value="agenda">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {loadingRows ? "Carregando..." : `${agendaCount} compromisso(s) no período`}
            </p>
            <Select
              value={filters.tipo}
              onValueChange={(v) => updateFilter("tipo", v as CrmFilters["tipo"])}
            >
              <SelectTrigger className="h-8 w-[190px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {AGENDA_TIPO_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <AgendaPanel
            rows={agendaRows}
            overdueRows={agendaOverdue}
            timeZone={timeZone}
            loading={loadingRows}
            view={agendaView}
            anchor={agendaAnchor || localDate(timeZone)}
            onViewChange={(view) => setAgendaView(view)}
            onAnchorChange={(anchor) => setAgendaAnchor(anchor)}
            onOpen={openCompromisso}
            onRegisterContact={startRegisterContact}
            onReschedule={startReschedule}
          />
        </TabsContent>

        {/* ---------------- ATENDIMENTOS (ETAPA 3) ---------------- */}
        <TabsContent value="atendimentos">
          <p className="mb-2 text-xs text-muted-foreground">
            {loadingRows
              ? "Carregando..."
              : `${atendCount} atendimento(s) registrado(s) · ${today}`}
          </p>
          <AtendimentosTable
            rows={atendRows}
            timeZone={timeZone}
            followUps={followUpMap}
            loading={loadingRows}
            onOpen={(row) => void openAtendimentoDetail(row)}
            onHistory={(row) => openCustomerHistory(row.customer_id, row.customer_name)}
          />
          <Pagination page={page} count={atendCount} onChange={setPage} loading={loadingRows} />
        </TabsContent>

        {/* ---------------- FOLLOW-UP (ETAPA 4 — §3) ---------------- */}
        <TabsContent value="followup">
          <p className="mb-2 text-xs text-muted-foreground">
            {loadingRows
              ? "Carregando..."
              : `${followBucketsTotal} compromisso(s) aguardando retorno`}
          </p>
          <FollowUpPanel
            buckets={followBuckets}
            lastCompleted={lastCompleted}
            timeZone={timeZone}
            loading={loadingRows}
            onOpen={openCompromisso}
            onRegisterContact={startRegisterContact}
            onReschedule={startReschedule}
          />
        </TabsContent>

        {/* ---------------- PROSPECÇÕES (ETAPA 5 — §1, §3, §7, §11) ---------------- */}
        <TabsContent value="prospec">
          {/* Filtros da listagem de prospecções (§7) — recolhidos por padrão
              e resumidos em etiquetas removíveis. */}
          <div className={`${filterCardClass} mb-3 space-y-2`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-1.5 text-[11px] font-medium text-emerald-700"
                onClick={() => setFiltrosProspectAbertos((v) => !v)}
                aria-expanded={filtrosProspectAbertos}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Filtros de prospecção
                {prospectActiveCount > 0 ? (
                  <span className="rounded-full bg-emerald-700 px-1.5 text-[10px] tabular-nums text-white">
                    {prospectActiveCount}
                  </span>
                ) : null}
              </Button>
              {prospectChips.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {prospectChips.map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={chip.clear}
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-600/30 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 transition hover:bg-emerald-100"
                    >
                      {chip.label}
                      <X className="h-3 w-3" />
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <div
              className={cn(
                "grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3",
                filtrosProspectAbertos ? "grid" : "hidden",
              )}
            >
              <ConditionRow id="pf-vendedor" label="Vendedor">
                <Select
                  value={prospectFilters.vendedor}
                  onValueChange={(v) => {
                    setProspectFilters((prev) => ({ ...prev, vendedor: v }));
                    setProspectPage(0);
                  }}
                >
                  <SelectTrigger id="pf-vendedor" className={filterTriggerClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos os vendedores</SelectItem>
                    {sellers.map((s) => (
                      <SelectItem key={s.user_id} value={s.user_id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </ConditionRow>

              <ConditionRow id="pf-tipo" label="Tipo de vendedor">
                <Select
                  value={prospectFilters.tipoVendedor}
                  onValueChange={(v) => {
                    setProspectFilters((prev) => ({ ...prev, tipoVendedor: v }));
                    setProspectPage(0);
                  }}
                >
                  <SelectTrigger id="pf-tipo" className={filterTriggerClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos</SelectItem>
                    <SelectItem value="interno">{SELLER_TYPE_LABEL.interno}</SelectItem>
                    <SelectItem value="externo">{SELLER_TYPE_LABEL.externo}</SelectItem>
                  </SelectContent>
                </Select>
              </ConditionRow>

              <ConditionRow id="pf-origem" label="Origem">
                <Select
                  value={prospectFilters.origem}
                  onValueChange={(v) => {
                    setProspectFilters((prev) => ({ ...prev, origem: v }));
                    setProspectPage(0);
                  }}
                >
                  <SelectTrigger id="pf-origem" className={filterTriggerClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todas as origens</SelectItem>
                    {PROSPECT_ORIGIN_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </ConditionRow>

              <ConditionRow id="pf-etapa" label="Etapa">
                <Select
                  value={prospectFilters.etapa}
                  onValueChange={(v) => {
                    setProspectFilters((prev) => ({ ...prev, etapa: v }));
                    setProspectPage(0);
                  }}
                >
                  <SelectTrigger id="pf-etapa" className={filterTriggerClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROSPECT_STAGE_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </ConditionRow>

              <ConditionRow id="pf-cidade" label="Cidade">
                <Input
                  id="pf-cidade"
                  value={prospectFilters.cidade}
                  onChange={(e) => {
                    setProspectFilters((prev) => ({ ...prev, cidade: e.target.value }));
                    setProspectPage(0);
                  }}
                  placeholder="Filtrar por cidade"
                  className={filterTriggerClass}
                />
              </ConditionRow>

              <ConditionRow id="pf-retorno" label="Retorno">
                <Select
                  value={prospectFilters.followUp}
                  onValueChange={(v) => {
                    setProspectFilters((prev) => ({
                      ...prev,
                      followUp: v as ProspectListFilters["followUp"],
                    }));
                    setProspectPage(0);
                  }}
                >
                  <SelectTrigger id="pf-retorno" className={filterTriggerClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROSPECT_FOLLOWUP_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </ConditionRow>

              <ConditionRow id="pf-periodo" label="Período">
                <SegmentedControl
                  ariaLabel="Período das prospecções"
                  value={prospectFilters.periodo}
                  onChange={(v) => {
                    setProspectFilters((prev) => ({ ...prev, periodo: v }));
                    setProspectPage(0);
                  }}
                  options={PERIODO_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                />
              </ConditionRow>
            </div>
          </div>

          <ProspectPanel
            rows={prospectRows}
            count={prospectTotal}
            loading={loadingProspects}
            timeZone={timeZone}
            indicators={prospectIndicators}
            indicatorsLoading={loadingProspectIndicators}
            onOpen={openProspectDetail}
            onFilterStage={filterProspectStage}
          />
          <Pagination
            page={prospectPage}
            count={prospectTotal}
            onChange={setProspectPage}
            loading={loadingProspects}
          />
        </TabsContent>

        {/* ---------------- HISTÓRICO (ETAPA 5 — §8) ---------------- */}
        <TabsContent value="historico">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {loadingRows ? "Carregando..." : `${timelineTotal} registro(s) no histórico`}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setTimelineOrder((prev) => (prev === "desc" ? "asc" : "desc"));
                setTimelinePage(0);
              }}
            >
              <ArrowDownUp className="mr-2 h-3.5 w-3.5" />
              {timelineOrder === "desc" ? "Mais recente → antiga" : "Mais antiga → recente"}
            </Button>
          </div>
          <CommercialTimeline
            events={timelineRows}
            timeZone={timeZone}
            loading={loadingRows}
            emptyMessage="Nenhum registro no histórico para os filtros selecionados."
          />
          <Pagination
            page={timelinePage}
            count={timelineTotal}
            onChange={setTimelinePage}
            loading={loadingRows}
          />
        </TabsContent>

        {/* ---------------- ALERTAS (ETAPA 6 — §1) ---------------- */}
        <TabsContent value="alertas">
          <AlertsCenter
            alerts={alerts}
            loading={loadingAlerts}
            timeZone={timeZone}
            refreshing={refreshingAlerts}
            onRefresh={() => void loadAlerts(true)}
            onOpenInteraction={(id) => void openAlertInteraction(id)}
            onOpenProspect={(id) => void openAlertProspect(id)}
            onToggleViewed={(alert, viewed) => void toggleAlertViewed(alert, viewed)}
          />
        </TabsContent>

        {/* ---------------- DESEMPENHO COMERCIAL (ETAPA 6 — §3, §4, §5, §6, §7) ---------------- */}
        <TabsContent value="desempenho">
          <ManagementDashboardPanel
            companyId={companyId}
            timeZone={timeZone}
            sellers={sellers}
            canManage={canManageCrm}
          />
        </TabsContent>
      </Tabs>

      {/* Formulários */}
      <AtendimentoForm
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) {
            setEditing(null);
            setEditingFollowUp(null);
            setOriginAppointment(null);
            setAttendeeProspect(null);
          }
        }}
        companyId={companyId}
        timeZone={timeZone}
        userId={user?.id ?? null}
        canAssignOthers={canManageCrm}
        sellers={sellers}
        prospects={prospects}
        resultOptions={resultOptions}
        editing={editing}
        existingFollowUp={editingFollowUp}
        originAppointment={originAppointment}
        defaultProspect={
          attendeeProspect
            ? {
                id: attendeeProspect.id,
                company_name: attendeeProspect.company_name,
                phone: attendeeProspect.phone,
                customer_id: attendeeProspect.customer_id,
                customer_name: attendeeProspect.customer_name,
              }
            : null
        }
        onSaved={(info) => void handleAtendimentoSaved(info)}
      />

      <ProspectForm
        open={prospectFormOpen}
        onOpenChange={(open) => {
          setProspectFormOpen(open);
          if (!open) setEditingProspect(null);
        }}
        companyId={companyId}
        userId={user?.id ?? null}
        sellers={sellers}
        canAssignOthers={canManageCrm}
        editing={editingProspect}
        onSaved={afterChange}
      />

      {/* Detalhe da prospecção (ETAPA 5 — §4 e §9) */}
      <ProspectDetail
        open={prospectDetailOpen}
        onOpenChange={setProspectDetailOpen}
        companyId={companyId}
        prospect={selectedProspect}
        timeZone={timeZone}
        canEdit={canManageCrm}
        onRegisterAtendimento={startProspectAtendimento}
        onScheduleContact={startProspectSchedule}
        onEdit={startProspectEdit}
        onChangeStage={startProspectStage}
        onConvert={startProspectConvert}
        onViewHistory={startProspectHistory}
        onChanged={afterChange}
      />

      {/* Atualização de etapa do funil (ETAPA 5 — §3 e §6) */}
      <ProspectStageDialog
        open={stageDialogOpen}
        onOpenChange={setStageDialogOpen}
        prospect={selectedProspect}
        onDone={afterChange}
      />

      {/* Conversão em cliente (ETAPA 5 — §5) */}
      <ProspectConvertDialog
        open={convertDialogOpen}
        onOpenChange={setConvertDialogOpen}
        companyId={companyId}
        prospect={selectedProspect}
        onDone={afterChange}
      />

      {/* Programação do próximo contato (ETAPA 5 — §4) */}
      <ProspectScheduleDialog
        open={scheduleDialogOpen}
        onOpenChange={setScheduleDialogOpen}
        companyId={companyId}
        timeZone={timeZone}
        prospect={selectedProspect}
        currentUserId={user?.id ?? null}
        canAssignOthers={canManageCrm}
        onDone={afterChange}
      />

      {/* Histórico individual do cliente (ETAPA 5 — §9) */}
      <CustomerHistoryDialog
        open={!!historyCustomer}
        onOpenChange={(open) => {
          if (!open) setHistoryCustomer(null);
        }}
        companyId={companyId}
        customerId={historyCustomer?.id ?? null}
        customerName={historyCustomer?.name ?? null}
        timeZone={timeZone}
        sellers={sellers}
        currentUserId={user?.id ?? null}
        canViewAllSellers={canManageCrm}
      />

      <AtendimentoDetail
        open={detailOpen}
        onOpenChange={setDetailOpen}
        interaction={detailRow}
        followUp={detailFollowUp}
        timeZone={timeZone}
        canEdit={canManageCrm}
        onEdit={() => {
          if (detailRow) startEditing(detailRow, detailFollowUp);
        }}
        onOpenCommitment={() => {
          setDetailOpen(false);
          goToTab("agenda");
          toast.info("O compromisso vinculado está na aba Agenda.");
        }}
        onChanged={afterChange}
      />

      {/* Compromissos (ETAPA 4 — §8/§9/§10) */}
      <CompromissoDetail
        open={compromissoOpen}
        onOpenChange={setCompromissoOpen}
        appointment={compromissoRow}
        timeZone={timeZone}
        canEdit={compromissoRow ? canEditRow(compromissoRow) : false}
        onRegisterContact={startRegisterContact}
        onReschedule={startReschedule}
        onCancel={startCancel}
        onViewHistory={openCustomerHistory}
      />

      <ReagendarForm
        open={!!reagendarRow}
        onOpenChange={(open) => {
          if (!open) setReagendarRow(null);
        }}
        appointment={reagendarRow}
        timeZone={timeZone}
        onDone={afterChange}
      />

      <CancelarForm
        open={!!cancelarRow}
        onOpenChange={(open) => {
          if (!open) setCancelarRow(null);
        }}
        appointment={cancelarRow}
        onDone={afterChange}
      />

      {/* §7 — novo retorno vinculado ao contato registrado */}
      <RetornoPrompt
        open={!!retornoPrompt && !novoRetornoOpen}
        onOpenChange={(open) => {
          if (!open) setRetornoPrompt(null);
        }}
        sucesso={retornoPrompt?.sucesso ?? false}
        onAgendar={agendarNovoRetorno}
        onNaoAgendar={naoAgendarNovoRetorno}
      />

      <ProgramarRetornoDialog
        open={novoRetornoOpen}
        onOpenChange={(open) => {
          if (!open) setNovoRetornoOpen(false);
        }}
        interactionId={retornoPrompt?.interactionId ?? null}
        timeZone={timeZone}
        defaultObjective={retornoPrompt?.objective ?? null}
        defaultChannel={retornoPrompt?.channel ?? null}
        onDone={(followUpId) => void handleNovoRetornoAgendado(followUpId)}
      />
    </div>
  );
}

/* =========================================================
   Componentes auxiliares da página
   ========================================================= */

function Pagination({
  page,
  count,
  onChange,
  loading,
}: {
  page: number;
  count: number;
  onChange: (page: number) => void;
  loading: boolean;
}) {
  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  if (count === 0) return null;
  return (
    <div className="mt-3 flex items-center justify-between gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onChange(Math.max(0, page - 1))}
        disabled={page === 0 || loading}
      >
        <ChevronLeft className="mr-1 h-4 w-4" /> Anterior
      </Button>
      <span className="text-xs text-muted-foreground">
        Página {page + 1} de {totalPages}
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onChange(Math.min(totalPages - 1, page + 1))}
        disabled={page + 1 >= totalPages || loading}
      >
        Próxima <ChevronRight className="ml-1 h-4 w-4" />
      </Button>
    </div>
  );
}

function AtendimentosTable({
  rows,
  timeZone,
  followUps,
  loading,
  onOpen,
  onHistory,
}: {
  rows: CustomerInteraction[];
  timeZone: string;
  followUps: Record<string, Appointment>;
  loading: boolean;
  onOpen: (row: CustomerInteraction) => void;
  /** ETAPA 5 — §9: abre o histórico individual do cliente. */
  onHistory?: (row: CustomerInteraction) => void;
}) {
  if (loading) {
    return (
      <p className="flex items-center gap-2 rounded-xl border border-black/[0.06] bg-white p-4 text-xs text-slate-500">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando atendimentos...
      </p>
    );
  }
  if (!rows.length) {
    return (
      <p className="rounded-xl border border-black/[0.06] bg-white p-4 text-xs text-slate-500">
        Nenhum atendimento encontrado para os filtros selecionados.
      </p>
    );
  }

  return (
    <>
      {/* Mobile: cards (sem rolagem horizontal) */}
      <ul className="space-y-2 md:hidden">
        {rows.map((row) => {
          const followUp = followUps[row.id];
          return (
            <li key={row.id}>
              <button
                type="button"
                onClick={() => onOpen(row)}
                className="w-full rounded-xl border border-black/[0.06] bg-white px-3 py-2.5 text-left transition hover:border-emerald-600/40"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-medium text-slate-800">
                    {row.customer_name || row.prospect_company_name || "Atendimento"}
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    {CHANNEL_LABEL[row.channel ?? ""] ?? row.channel}
                  </Badge>
                </span>
                <span className="mt-0.5 block text-[11px] text-slate-500">
                  {fmtDate(row.scheduled_at, timeZone)} · {fmtTime(row.scheduled_at, timeZone)} ·{" "}
                  {row.seller_name || "—"}
                </span>
                <span className="mt-0.5 block truncate text-[12px] text-slate-700">
                  {row.subject || "—"}
                </span>
                <span className="mt-0.5 block text-[11px] text-slate-500">
                  Resultado: {row.result ? (RESULT_LABEL[row.result] ?? row.result) : "—"} · Retorno:{" "}
                  {followUp
                    ? `${fmtDate(followUp.scheduled_at, timeZone)} ${fmtTime(followUp.scheduled_at, timeZone)}`
                    : "—"}
                </span>
                {onHistory ? (
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      onHistory(row);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.stopPropagation();
                        onHistory(row);
                      }
                    }}
                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700"
                  >
                    <History className="h-3 w-3" /> Histórico do cliente
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>

      {/* Desktop: tabela */}
      <div className="hidden overflow-x-auto rounded-xl border border-black/[0.06] bg-white md:block">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-black/[0.06] text-[10px] uppercase tracking-wide text-slate-500">
              <th className="px-3 py-2 font-medium">Data</th>
              <th className="px-3 py-2 font-medium">Hora</th>
              <th className="px-3 py-2 font-medium">Cliente</th>
              <th className="px-3 py-2 font-medium">Vendedor</th>
              <th className="px-3 py-2 font-medium">Tipo</th>
              <th className="px-3 py-2 font-medium">Canal</th>
              <th className="px-3 py-2 font-medium">Assunto</th>
              <th className="px-3 py-2 font-medium">Resultado</th>
              <th className="px-3 py-2 font-medium">Próximo retorno</th>
              {onHistory ? <th className="px-3 py-2 font-medium">Histórico</th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const followUp = followUps[row.id];
              return (
                <tr
                  key={row.id}
                  onClick={() => onOpen(row)}
                  className="cursor-pointer border-b border-black/[0.04] last:border-b-0 transition hover:bg-black/[0.02]"
                >
                  <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                    {fmtDate(row.scheduled_at, timeZone)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                    {fmtTime(row.scheduled_at, timeZone)}
                  </td>
                  <td className="max-w-[220px] truncate px-3 py-2 font-medium text-slate-800">
                    {row.customer_name || row.prospect_company_name || "—"}
                  </td>
                  <td className="max-w-[160px] truncate px-3 py-2 text-slate-700">
                    {row.seller_name || "—"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                    {row.seller_type ? (SELLER_TYPE_LABEL[row.seller_type] ?? row.seller_type) : "—"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                    {CHANNEL_LABEL[row.channel ?? ""] ?? row.channel}
                  </td>
                  <td className="max-w-[200px] truncate px-3 py-2 text-slate-700">{row.subject || "—"}</td>
                  <td className="max-w-[180px] truncate px-3 py-2 text-slate-700">
                    {row.result ? (RESULT_LABEL[row.result] ?? row.result) : "—"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                    {followUp
                      ? `${fmtDate(followUp.scheduled_at, timeZone)} ${fmtTime(followUp.scheduled_at, timeZone)}`
                      : "—"}
                  </td>
                  {onHistory ? (
                    <td className="whitespace-nowrap px-3 py-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onHistory(row);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700"
                      >
                        <History className="h-3 w-3" /> Ver histórico
                      </button>
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
