import { useEffect, useState } from "react";
import {
  HISTORY_ACTION_LABEL,
  auditDiff,
  fetchActorNames,
  fmtDateTime,
  formatAuditValue,
  type CommercialAuditEntry,
} from "@/lib/crm-commercial";

/**
 * ETAPA 6 — §9 Auditoria comercial.
 *
 * Camada de apresentação da trilha de auditoria: cada operação registrada
 * pelo banco exibe o responsável pela ação, a data/hora, a operação, o
 * registro relacionado e os valores anteriores e novos (antes → depois).
 *
 * A trilha é alimentada pelas linhas de histórico já carregadas pelas telas
 * (`service_interaction_history` e `crm_prospect_history`), portanto não
 * exige consultas extras ao banco (§10 — prevenção de consultas repetitivas).
 */

export type AuditTrailEntry = CommercialAuditEntry & {
  /** Assunto do registro relacionado (disponível na trilha de atendimento). */
  subject?: string | null;
  from_scheduled_at?: string | null;
  to_scheduled_at?: string | null;
};

/** Formato mínimo aceito pelo conversor de linhas de histórico. */
type HistoryLikeRow = {
  id: string;
  action: string;
  from_status?: string | null;
  to_status?: string | null;
  notes?: string | null;
  actor_id?: string | null;
  created_at: string;
  previous_values?: unknown;
  new_values?: unknown;
  interaction_subject?: string | null;
  from_scheduled_at?: string | null;
  to_scheduled_at?: string | null;
};

/** Converte linhas de histórico do banco em entradas de auditoria comercial. */
export function toAuditTrailEntries(
  rows: HistoryLikeRow[],
  source: "atendimento" | "prospeccao",
): AuditTrailEntry[] {
  return rows.map((row) => ({
    id: row.id,
    source,
    action: row.action,
    from_status: row.from_status ?? null,
    to_status: row.to_status ?? null,
    notes: row.notes ?? null,
    actor_id: row.actor_id ?? null,
    created_at: row.created_at,
    previous_values: (row.previous_values as Record<string, unknown> | null) ?? null,
    new_values: (row.new_values as Record<string, unknown> | null) ?? null,
    subject: row.interaction_subject ?? null,
    from_scheduled_at: row.from_scheduled_at ?? null,
    to_scheduled_at: row.to_scheduled_at ?? null,
  }));
}

/** Cache em memória dos nomes dos responsáveis (evita consultas repetitivas). */
const actorNameCache = new Map<string, string>();

/** Resolve os nomes dos responsáveis por uma única consulta de perfis. */
export function useAuditActorNames(
  actorIds: (string | null | undefined)[],
): Record<string, string> {
  const key = [...new Set(actorIds.filter((id): id is string => !!id))].sort().join(",");
  const [names, setNames] = useState<Record<string, string>>({});

  useEffect(() => {
    const ids = key ? key.split(",") : [];
    if (!ids.length) {
      setNames({});
      return;
    }

    const cached: Record<string, string> = {};
    const missing: string[] = [];
    ids.forEach((id) => {
      const name = actorNameCache.get(id);
      if (name) cached[id] = name;
      else missing.push(id);
    });

    if (!missing.length) {
      setNames(cached);
      return;
    }

    let active = true;
    void fetchActorNames(missing).then((result) => {
      Object.entries(result).forEach(([id, name]) => actorNameCache.set(id, name));
      if (!active) return;
      const merged: Record<string, string> = { ...cached };
      ids.forEach((id) => {
        const name = actorNameCache.get(id);
        if (name) merged[id] = name;
      });
      setNames(merged);
    });

    return () => {
      active = false;
    };
  }, [key]);

  return names;
}

export type AuditDiffListProps = {
  previous: Record<string, unknown> | null;
  next: Record<string, unknown> | null;
  actorNames?: Record<string, string>;
};

/** Lista de alterações campo a campo (valores anteriores → novos). */
export function AuditDiffList({
  previous,
  next,
  actorNames = {},
}: AuditDiffListProps) {
  const items = auditDiff(previous, next, (value) => {
    if (typeof value === "string" && actorNames[value]) return actorNames[value];
    return formatAuditValue(value);
  });

  if (!items.length) return null;

  return (
    <ul className="mt-1 space-y-0.5 rounded-lg border border-black/[0.06] bg-slate-50/70 px-2 py-1.5">
      {items.map((item) => (
        <li key={item.campo} className="text-[11px] text-slate-600">
          <span className="font-medium text-slate-700">{item.campo}:</span>{" "}
          <span className="text-slate-500 line-through decoration-slate-300">{item.anterior}</span>{" "}
          <span className="text-slate-400">→</span>{" "}
          <span className="font-medium text-emerald-700">{item.novo}</span>
        </li>
      ))}
    </ul>
  );
}

export type CommercialAuditTrailProps = {
  entries: AuditTrailEntry[];
  timeZone: string;
  actorNames?: Record<string, string>;
  statusLabels?: Record<string, string>;
  emptyMessage?: string;
  showSubject?: boolean;
};

/** Trilha de auditoria comercial com responsável, data, operação e diferenças. */
export function CommercialAuditTrail({
  entries,
  timeZone,
  actorNames = {},
  statusLabels,
  emptyMessage = "Sem registros de auditoria.",
  showSubject = false,
}: CommercialAuditTrailProps) {
  if (!entries.length) {
    return <p className="text-[13px] text-slate-500">{emptyMessage}</p>;
  }

  return (
    <ol className="space-y-2">
      {entries.map((entry) => {
        const actor = entry.actor_id
          ? (actorNames[entry.actor_id] ?? "Usuário")
          : "Sistema";
        const transition =
          statusLabels && (entry.from_status || entry.to_status)
            ? `${entry.from_status ? (statusLabels[entry.from_status] ?? entry.from_status) : "—"} → ${
                entry.to_status ? (statusLabels[entry.to_status] ?? entry.to_status) : "—"
              }`
            : null;

        return (
          <li key={entry.id} className="border-l-2 border-emerald-200 pl-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <p className="text-[13px] font-medium text-slate-800">
                {HISTORY_ACTION_LABEL[entry.action] ?? entry.action}
              </p>
              <p className="text-[11px] text-slate-500">
                {fmtDateTime(entry.created_at, timeZone)}
              </p>
            </div>
            <p className="text-[11px] text-slate-500">
              {actor}
              {entry.notes ? ` · ${entry.notes}` : ""}
            </p>
            {showSubject && entry.subject ? (
              <p className="text-[11px] text-slate-500">Registro: {entry.subject}</p>
            ) : null}
            {transition ? (
              <p className="text-[11px] text-slate-500">{transition}</p>
            ) : null}
            {entry.from_scheduled_at && entry.to_scheduled_at ? (
              <p className="text-[11px] text-slate-500">
                De {fmtDateTime(entry.from_scheduled_at, timeZone)} para{" "}
                {fmtDateTime(entry.to_scheduled_at, timeZone)}
              </p>
            ) : null}
            <AuditDiffList
              previous={entry.previous_values}
              next={entry.new_values}
              actorNames={actorNames}
            />
          </li>
        );
      })}
    </ol>
  );
}
