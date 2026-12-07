import { useMemo, useState } from "react";
import { Bell, CheckCheck, Eye, Loader2, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ALERT_SEVERITY_LABEL,
  ALERT_TYPE_LABEL,
  SELLER_TYPE_LABEL,
  STATUS_LABEL,
  fmtDateTime,
  type AlertSeverity,
  type CrmAlertCenterItem,
} from "@/lib/crm-commercial";
import { cn } from "@/lib/utils";

/**
 * Central de alertas (ETAPA 6 — §1).
 *
 * Cada alerta exibe: tipo, cliente/prospect, vendedor responsável,
 * data/hora, descrição e a ação correspondente. Clicar abre o
 * compromisso ou a prospecção relacionada.
 *
 * "Marcar como visto" é apenas estado de leitura: NÃO conclui o
 * compromisso nem altera a etapa da prospecção (aviso explícito na tela).
 */

const SEVERITY_TONE: Record<AlertSeverity, string> = {
  critico: "border-red-200 bg-red-50 text-red-700",
  atencao: "border-amber-200 bg-amber-50 text-amber-800",
  info: "border-emerald-200 bg-emerald-50 text-emerald-800",
};

type FiltroAlerta = "todos" | "nao_vistos" | "criticos" | "vencidos";

const FILTROS: { value: FiltroAlerta; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "nao_vistos", label: "Não vistos" },
  { value: "criticos", label: "Críticos" },
  { value: "vencidos", label: "Vencidos" },
];

function severityBadge(severity: AlertSeverity) {
  return (
    <Badge variant="outline" className={cn("text-[10px]", SEVERITY_TONE[severity])}>
      {ALERT_SEVERITY_LABEL[severity] ?? severity}
    </Badge>
  );
}

export function AlertsCenter({
  alerts,
  loading,
  timeZone,
  refreshing,
  onRefresh,
  onOpenInteraction,
  onOpenProspect,
  onToggleViewed,
}: {
  alerts: CrmAlertCenterItem[];
  loading: boolean;
  timeZone: string;
  refreshing: boolean;
  onRefresh: () => void;
  onOpenInteraction: (interactionId: string) => void;
  onOpenProspect: (prospectId: string) => void;
  onToggleViewed: (alert: CrmAlertCenterItem, viewed: boolean) => void;
}) {
  const [filtro, setFiltro] = useState<FiltroAlerta>("todos");

  const visiveis = useMemo(() => {
    if (filtro === "nao_vistos") return alerts.filter((a) => !a.viewed_at);
    if (filtro === "criticos") return alerts.filter((a) => a.severity === "critico");
    if (filtro === "vencidos") {
      return alerts.filter(
        (a) => a.status_derived === "vencido" || a.type === "vencido",
      );
    }
    return alerts;
  }, [alerts, filtro]);

  const naoVistos = alerts.filter((a) => !a.viewed_at).length;

  function abrir(alert: CrmAlertCenterItem) {
    if (alert.interaction_id) {
      onOpenInteraction(alert.interaction_id);
      return;
    }
    if (alert.prospect_id) {
      onOpenProspect(alert.prospect_id);
    }
  }

  return (
    <div className="space-y-3">
      {/* Cabeçalho da central */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-emerald-700" />
          <h2 className="text-sm font-semibold text-slate-900">Central de alertas</h2>
          {naoVistos > 0 ? (
            <Badge variant="outline" className="border-red-200 bg-red-50 text-[10px] text-red-700">
              {naoVistos} não visto(s)
            </Badge>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <div className="flex flex-wrap gap-1">
            {FILTROS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setFiltro(option.value)}
                className={cn(
                  "h-7 rounded-md px-2 text-[11px] font-medium transition",
                  filtro === option.value
                    ? "bg-emerald-700 text-white"
                    : "bg-black/[0.04] text-slate-600 hover:bg-black/[0.08]",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-[11px]"
            onClick={onRefresh}
            disabled={refreshing}
          >
            <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", refreshing && "animate-spin")} />
            Sincronizar
          </Button>
        </div>
      </div>

      {/* Aviso obrigatório: visualizar ≠ concluir */}
      <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
        Marcar um alerta como visto apenas registra a leitura da notificação. Isso{" "}
        <strong>não conclui o compromisso</strong> nem altera a etapa da prospecção — a conclusão
        continua sendo feita no registro do atendimento.
      </p>

      {loading ? (
        <p className="flex items-center gap-2 rounded-xl border border-black/[0.06] bg-white p-4 text-xs text-slate-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando alertas...
        </p>
      ) : visiveis.length ? (
        <>
          {/* Mobile: cards */}
          <ul className="space-y-2 md:hidden">
            {visiveis.map((alert) => (
              <li
                key={alert.id}
                className={cn(
                  "rounded-xl border bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]",
                  alert.severity === "critico"
                    ? "border-red-200"
                    : alert.severity === "atencao"
                      ? "border-amber-200"
                      : "border-black/[0.06]",
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-slate-800">
                    {ALERT_TYPE_LABEL[alert.type] ?? alert.title ?? alert.type}
                  </span>
                  {severityBadge(alert.severity)}
                  {alert.viewed_at ? (
                    <Badge variant="outline" className="border-black/[0.08] text-[10px] text-slate-500">
                      <CheckCheck className="mr-1 h-3 w-3" /> Visto
                    </Badge>
                  ) : null}
                </div>
                <p className="mt-1 truncate text-xs text-slate-700">
                  {alert.client_name ?? "—"}
                </p>
                <p className="text-[11px] text-slate-500">
                  {[
                    alert.seller_name,
                    alert.seller_type ? (SELLER_TYPE_LABEL[alert.seller_type] ?? alert.seller_type) : null,
                    alert.scheduled_at ? fmtDateTime(alert.scheduled_at, timeZone) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "—"}
                </p>
                {alert.body ? (
                  <p className="mt-1 text-[11px] text-slate-600">{alert.body}</p>
                ) : null}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 text-[11px]"
                    disabled={!alert.interaction_id && !alert.prospect_id}
                    onClick={() => abrir(alert)}
                  >
                    {alert.action_label ?? "Abrir registro"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-[11px]"
                    onClick={() => onToggleViewed(alert, !alert.viewed_at)}
                  >
                    <Eye className="mr-1.5 h-3.5 w-3.5" />
                    {alert.viewed_at ? "Marcar como não visto" : "Marcar como visto"}
                  </Button>
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop: tabela */}
          <div className="hidden overflow-x-auto rounded-xl border border-black/[0.06] bg-white md:block">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-black/[0.06] text-[10px] uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2 font-medium">Tipo</th>
                  <th className="px-3 py-2 font-medium">Cliente / Prospect</th>
                  <th className="px-3 py-2 font-medium">Vendedor responsável</th>
                  <th className="px-3 py-2 font-medium">Data / hora</th>
                  <th className="px-3 py-2 font-medium">Descrição</th>
                  <th className="px-3 py-2 font-medium">Situação</th>
                  <th className="px-3 py-2 font-medium">Ação</th>
                  <th className="px-3 py-2 font-medium">Leitura</th>
                </tr>
              </thead>
              <tbody>
                {visiveis.map((alert) => (
                  <tr
                    key={alert.id}
                    className="border-b border-black/[0.04] transition last:border-b-0 hover:bg-black/[0.02]"
                  >
                    <td className="px-3 py-2">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-slate-800">
                          {ALERT_TYPE_LABEL[alert.type] ?? alert.title ?? alert.type}
                        </span>
                        {severityBadge(alert.severity)}
                      </span>
                    </td>
                    <td className="max-w-[200px] truncate px-3 py-2 text-slate-700">
                      {alert.client_name ?? "—"}
                    </td>
                    <td className="max-w-[170px] truncate px-3 py-2 text-slate-700">
                      {alert.seller_name ?? "—"}
                      {alert.seller_type ? (
                        <span className="ml-1 text-[10px] text-slate-500">
                          {SELLER_TYPE_LABEL[alert.seller_type] ?? alert.seller_type}
                        </span>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                      {alert.scheduled_at ? fmtDateTime(alert.scheduled_at, timeZone) : "—"}
                    </td>
                    <td className="max-w-[280px] truncate px-3 py-2 text-slate-600">
                      {alert.body ?? "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                      {alert.status_derived ? (STATUS_LABEL[alert.status_derived] ?? alert.status_derived) : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <Button
                        type="button"
                        size="sm"
                        className="h-7 text-[11px]"
                        disabled={!alert.interaction_id && !alert.prospect_id}
                        onClick={() => abrir(alert)}
                      >
                        {alert.action_label ?? "Abrir"}
                      </Button>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-[11px]"
                        onClick={() => onToggleViewed(alert, !alert.viewed_at)}
                      >
                        <Eye className="mr-1.5 h-3.5 w-3.5" />
                        {alert.viewed_at ? "Visto" : "Marcar visto"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="rounded-xl border border-black/[0.06] bg-white p-4 text-xs text-slate-500">
          Nenhum alerta para exibir. Os próximos compromissos, retornos do dia, prospecções
          aguardando contato e prospecções sem acompanhamento aparecem aqui automaticamente.
        </p>
      )}
    </div>
  );
}
