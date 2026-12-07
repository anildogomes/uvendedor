import { CalendarClock, Clock, PhoneCall, RefreshCw, Target, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SituacaoBadge } from "@/components/crm/situacao-badge";
import {
  AGENDA_VIEW_OPTIONS,
  CHANNEL_LABEL,
  FOLLOW_UP_BUCKETS,
  PROXIMIDADE_MINUTOS,
  RESULT_LABEL,
  SELLER_TYPE_LABEL,
  agendaPeriodLabel,
  fmtDate,
  fmtTime,
  localDate,
  proximidadeMinutos,
  setProximidadeMinutos,
  type AgendaView,
  type Appointment,
  type CustomerInteraction,
  type FollowUpBuckets,
} from "@/lib/crm-commercial";

/** Antecedências oferecidas para o alerta de proximidade (§6). */
const PROXIMIDADE_OPCOES = [5, 10, 15, 30, 60];

/**
 * ETAPA 4 — §1/§5/§13: painel da Agenda (diária, semanal e mensal).
 *
 * A lista é organizada por dia; os compromissos vencidos ficam sempre no
 * topo, com indicador de atraso e ações rápidas (registrar contato e
 * reagendar). No mobile tudo vira lista de cartões — sem rolagem horizontal.
 */
export type AgendaPanelProps = {
  rows: Appointment[];
  overdueRows: Appointment[];
  timeZone: string;
  loading: boolean;
  view: AgendaView;
  anchor: string;
  onViewChange: (view: AgendaView) => void;
  onAnchorChange: (anchor: string) => void;
  onOpen: (row: Appointment) => void;
  onRegisterContact: (row: Appointment) => void;
  onReschedule: (row: Appointment) => void;
};

function clienteDe(row: Appointment): string {
  return (
    row.customer_name ?? row.prospect_company_name ?? row.prospect_name ?? "Cliente não informado"
  );
}

function Vendedor({ row }: { row: Appointment }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <UserRound className="h-3 w-3 text-slate-400" />
      <span className="truncate">{row.seller_name ?? row.assigned_to ?? "—"}</span>
      {row.seller_type ? (
        <Badge variant="outline" className="text-[10px]">
          {SELLER_TYPE_LABEL[row.seller_type] ?? row.seller_type}
        </Badge>
      ) : null}
    </span>
  );
}

/** Linha de um compromisso (usada tanto na lista do dia quanto no mobile). */
function CompromissoItem({
  row,
  timeZone,
  onOpen,
  onRegisterContact,
  onReschedule,
  showDate = false,
}: {
  row: Appointment;
  timeZone: string;
  onOpen: (row: Appointment) => void;
  onRegisterContact: (row: Appointment) => void;
  onReschedule: (row: Appointment) => void;
  showDate?: boolean;
}) {
  const vencido = row.status_derived === "vencido";
  return (
    <li
      className={
        vencido
          ? "rounded-xl border border-red-200 bg-red-50/60 px-3 py-2.5"
          : "rounded-xl border border-black/[0.06] bg-white px-3 py-2.5"
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => onOpen(row)}
          className="min-w-0 flex-1 text-left"
        >
          <span className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[12px] font-semibold tabular-nums text-slate-700">
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              {fmtTime(row.scheduled_at, timeZone)}
              {showDate ? ` · ${fmtDate(row.scheduled_at, timeZone)}` : ""}
            </span>
            <span className="truncate text-sm font-medium text-slate-900">
              {row.subject || clienteDe(row)}
            </span>
          </span>
          <span className="mt-1 block truncate text-[12px] text-slate-600">
            {clienteDe(row)}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
            <Vendedor row={row} />
            <span>{CHANNEL_LABEL[row.channel ?? ""] ?? row.channel ?? "—"}</span>
            {row.objective ? <span className="truncate">{row.objective}</span> : null}
          </span>
        </button>
        <SituacaoBadge row={row} showDelay />
      </div>
      {vencido ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={() => onRegisterContact(row)}>
            <PhoneCall className="mr-1.5 h-3.5 w-3.5" /> Registrar contato
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => onReschedule(row)}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Reagendar
          </Button>
        </div>
      ) : null}
    </li>
  );
}

export function AgendaPanel({
  rows,
  overdueRows,
  timeZone,
  loading,
  view,
  anchor,
  onViewChange,
  onAnchorChange,
  onOpen,
  onRegisterContact,
  onReschedule,
}: AgendaPanelProps) {
  const hoje = localDate(timeZone);
  const periodo = agendaPeriodLabel(timeZone, view, anchor);

  /* Antecedência do alerta de proximidade, configurável (§6). */
  const [minutos, setMinutos] = useState(PROXIMIDADE_MINUTOS);
  useEffect(() => {
    setMinutos(proximidadeMinutos());
  }, []);

  /* Agrupamento por dia (a âncora define o dia inicial da visualização). */
  const porDia = new Map<string, Appointment[]>();
  rows.forEach((row) => {
    if (!row.scheduled_at) return;
    const dia = localDate(timeZone, new Date(row.scheduled_at));
    const lista = porDia.get(dia) ?? [];
    lista.push(row);
    porDia.set(dia, lista);
  });
  const dias = [...porDia.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const jaListados = new Set(overdueRows.map((row) => row.id));

  return (
    <div className="space-y-3">
      {/* Navegação da agenda */}
      <div className={`${"rounded-xl border border-black/[0.06] bg-white p-2"}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-grid grid-flow-col auto-cols-auto gap-0.5 rounded-lg bg-[#F1F5F9] p-px">
            {AGENDA_VIEW_OPTIONS.map((option) => {
              const active = option.value === view;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onViewChange(option.value)}
                  className={
                    active
                      ? "rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                      : "rounded-md px-2.5 py-1 text-[11px] font-semibold text-[#64748B] hover:bg-white/70"
                  }
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onAnchorChange(shift(view, anchor, -1))}
            >
              Anterior
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onAnchorChange(hoje)}
            >
              Hoje
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onAnchorChange(shift(view, anchor, 1))}
            >
              Próximo
            </Button>
          </div>
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-[12px] font-medium text-slate-700">
          <CalendarClock className="h-3.5 w-3.5 text-emerald-700" /> {periodo}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label
            htmlFor="agenda-proximidade"
            className="text-[11px] text-slate-500"
          >
            Alerta de proximidade
          </label>
          <Select
            value={String(minutos)}
            onValueChange={(v) => {
              const m = Number(v);
              setProximidadeMinutos(m);
              setMinutos(m);
            }}
          >
            <SelectTrigger
              id="agenda-proximidade"
              className="h-7 w-[110px] text-[11px]"
              aria-label="Antecedência do alerta de proximidade"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PROXIMIDADE_OPCOES.map((m) => (
                <SelectItem key={m} value={String(m)}>
                  {m} min
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-[11px] text-slate-400">
            “Próximo do horário” aparece até {minutos} min antes do compromisso.
          </span>
        </div>
      </div>

      {loading ? (
        <p className="rounded-xl border border-black/[0.06] bg-white p-4 text-xs text-slate-500">
          Carregando agenda...
        </p>
      ) : (
        <div className="space-y-3">
          {/* Vencidos — sempre no topo, nunca somem silenciosamente */}
          {overdueRows.length ? (
            <section>
              <h3 className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-red-700">
                <Target className="h-3.5 w-3.5" /> Vencidos ({overdueRows.length})
              </h3>
              <ul className="space-y-2">
                {overdueRows.map((row) => (
                  <CompromissoItem
                    key={row.id}
                    row={row}
                    timeZone={timeZone}
                    onOpen={onOpen}
                    onRegisterContact={onRegisterContact}
                    onReschedule={onReschedule}
                    showDate
                  />
                ))}
              </ul>
            </section>
          ) : null}

          {dias.length ? (
            dias.map(([dia, lista]) => (
              <section key={dia}>
                <h3 className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-slate-500">
                  {fmtDate(`${dia}T12:00:00Z`, "UTC")}
                </h3>
                <ul className="space-y-2">
                  {lista
                    .filter((row) => !jaListados.has(row.id))
                    .map((row) => (
                      <CompromissoItem
                        key={row.id}
                        row={row}
                        timeZone={timeZone}
                        onOpen={onOpen}
                        onRegisterContact={onRegisterContact}
                        onReschedule={onReschedule}
                      />
                    ))}
                </ul>
              </section>
            ))
          ) : overdueRows.length ? null : (
            <p className="rounded-xl border border-black/[0.06] bg-white p-4 text-xs text-slate-500">
              Nenhum compromisso no período selecionado.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Navegação simples (mantida aqui para não duplicar a regra do fuso). */
function shift(view: AgendaView, anchor: string, direction: -1 | 1): string {
  const base = view === "mes" ? `${anchor.slice(0, 7)}-01` : anchor;
  if (view === "dia") {
    const d = new Date(`${base}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + direction);
    return d.toISOString().slice(0, 10);
  }
  if (view === "semana") {
    const d = new Date(`${base}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + direction * 7);
    return d.toISOString().slice(0, 10);
  }
  const [year, month] = base.split("-");
  const total = Number(year) * 12 + (Number(month) - 1) + direction;
  const y = Math.floor(total / 12);
  const m = (((total % 12) + 12) % 12) + 1;
  return `${y}-${String(m).padStart(2, "0")}-01`;
}

/**
 * ETAPA 4 — §3: painel de follow-up com os cinco agrupamentos
 * (vencidos, para hoje, para amanhã, próximos 7 dias e futuros).
 */
export type FollowUpPanelProps = {
  buckets: FollowUpBuckets | null;
  lastCompleted: Record<string, CustomerInteraction>;
  timeZone: string;
  loading: boolean;
  onOpen: (row: Appointment) => void;
  onRegisterContact: (row: Appointment) => void;
  onReschedule: (row: Appointment) => void;
};

export function FollowUpPanel({
  buckets,
  lastCompleted,
  timeZone,
  loading,
  onOpen,
  onRegisterContact,
  onReschedule,
}: FollowUpPanelProps) {
  if (loading && !buckets) {
    return (
      <p className="rounded-xl border border-black/[0.06] bg-white p-4 text-xs text-slate-500">
        Carregando follow-ups...
      </p>
    );
  }
  if (!buckets) return null;

  return (
    <div className="space-y-4">
      {FOLLOW_UP_BUCKETS.map((bucket) => {
        const data = buckets[bucket.value];
        const rows = data?.rows ?? [];
        const count = data?.count ?? 0;
        const destacado = bucket.value === "vencidos";
        return (
          <section
            key={bucket.value}
            className={
              destacado && count
                ? "rounded-xl border border-red-200 bg-red-50/40 p-2.5"
                : "rounded-xl border border-black/[0.06] bg-white p-2.5"
            }
          >
            <header className="mb-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3
                  className={
                    destacado
                      ? "flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-red-700"
                      : "text-[12px] font-semibold uppercase tracking-wide text-slate-600"
                  }
                >
                  {destacado ? <Target className="h-3.5 w-3.5" /> : null}
                  {bucket.label}
                </h3>
                <p className="truncate text-[11px] text-slate-400">{bucket.hint}</p>
              </div>
              <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-700">
                {count}
              </span>
            </header>

            {rows.length ? (
              <ul className="space-y-2">
                {rows.map((row) => {
                  const ultimo = row.customer_id ? lastCompleted[row.customer_id] : undefined;
                  return (
                    <li
                      key={row.id}
                      className="rounded-xl border border-black/[0.06] bg-white px-3 py-2.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onOpen(row)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-medium text-slate-900">
                              {clienteDe(row)}
                            </span>
                            {row.customer_phone ? (
                              <span className="text-[11px] text-slate-500">
                                {row.customer_phone}
                              </span>
                            ) : null}
                          </span>
                          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                            <span className="tabular-nums">
                              {fmtDate(row.scheduled_at, timeZone)} ·{" "}
                              {fmtTime(row.scheduled_at, timeZone)}
                            </span>
                            <Vendedor row={row} />
                            <span>{CHANNEL_LABEL[row.channel ?? ""] ?? row.channel ?? "—"}</span>
                          </span>
                          {row.objective ? (
                            <span className="mt-0.5 block truncate text-[12px] text-slate-700">
                              {row.objective}
                            </span>
                          ) : null}
                          <span className="mt-0.5 block truncate text-[11px] text-slate-400">
                            Último atendimento:{" "}
                            {ultimo
                              ? `${ultimo.subject ?? "Atendimento"} · ${
                                  ultimo.result
                                    ? (RESULT_LABEL[ultimo.result] ?? ultimo.result)
                                    : "sem resultado"
                                } · ${fmtDate(ultimo.completed_at ?? ultimo.scheduled_at, timeZone)}`
                              : "sem atendimento registrado"}
                          </span>
                        </button>
                        <SituacaoBadge row={row} showDelay />
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Button type="button" size="sm" onClick={() => onRegisterContact(row)}>
                          <PhoneCall className="mr-1.5 h-3.5 w-3.5" /> Registrar contato
                        </Button>
                        <Button type="button" size="sm" variant="outline" onClick={() => onReschedule(row)}>
                          <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Reagendar
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="rounded-lg bg-black/[0.02] px-3 py-2 text-[11px] text-slate-400">
                Nenhum compromisso neste agrupamento.
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}
