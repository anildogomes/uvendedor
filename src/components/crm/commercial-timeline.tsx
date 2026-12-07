import { Loader2 } from "lucide-react";
import {
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  MessageCircle,
  Phone,
  RefreshCw,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  CHANNEL_LABEL,
  RESULT_LABEL,
  SELLER_TYPE_LABEL,
  TIMELINE_KIND_LABEL,
  fmtDate,
  fmtTime,
  type TimelineEvent,
} from "@/lib/crm-commercial";
import { cn } from "@/lib/utils";

/**
 * Linha do tempo comercial (ETAPA 5 — §8).
 *
 * Reúne, em ordem cronológica, atendimentos, WhatsApp, telefone, redes
 * sociais, visitas, prospecções, follow-ups, reagendamentos, conversões e
 * cancelamentos. Cada registro mostra data, hora, vendedor, tipo de
 * vendedor, canal, assunto, descrição, resultado e próxima ação.
 *
 * A lista é vertical (mobile e desktop) e os dados já chegam ordenados
 * pelo banco.
 */

function KindIcon({ kind }: { kind: string }) {
  const cls = "h-3.5 w-3.5";
  switch (kind) {
    case "atendimento":
      return <MessageCircle className={cls} />;
    case "agendamento":
      return <CalendarClock className={cls} />;
    case "follow_up":
      return <RefreshCw className={cls} />;
    case "concluido":
    case "resultado_registrado":
      return <CheckCircle2 className={cls} />;
    case "cancelado":
      return <Trash2 className={cls} />;
    case "convertido":
      return <Sparkles className={cls} />;
    case "criado":
      return <UserPlus className={cls} />;
    case "perdido":
      return <Trash2 className={cls} />;
    default:
      return <ClipboardList className={cls} />;
  }
}

function toneFor(kind: string): string {
  switch (kind) {
    case "convertido":
      return "text-emerald-700 bg-emerald-50 border-emerald-200";
    case "perdido":
    case "cancelado":
      return "text-red-700 bg-red-50 border-red-200";
    case "concluido":
    case "resultado_registrado":
      return "text-emerald-700 bg-white border-emerald-200";
    case "reagendado":
      return "text-amber-700 bg-amber-50 border-amber-200";
    default:
      return "text-[#0a84ff] bg-white border-[#0a84ff]/30";
  }
}

export function CommercialTimeline({
  events,
  timeZone,
  loading = false,
  emptyMessage = "Nenhum registro no histórico.",
}: {
  events: TimelineEvent[];
  timeZone: string;
  loading?: boolean;
  emptyMessage?: string;
}) {
  if (loading) {
    return (
      <p className="flex items-center gap-2 rounded-xl border border-black/[0.06] bg-white p-4 text-xs text-slate-500">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando histórico...
      </p>
    );
  }
  if (!events.length) {
    return (
      <p className="rounded-xl border border-black/[0.06] bg-white p-4 text-xs text-slate-500">
        {emptyMessage}
      </p>
    );
  }

  return (
    <ol className="relative space-y-3 pl-6">
      <span
        aria-hidden
        className="absolute left-[9px] top-1 bottom-1 w-px bg-black/[0.08]"
      />
      {events.map((event) => (
        <li key={`${event.event_kind}-${event.event_id}`} className="relative">
          <span
            aria-hidden
            className={cn(
              "absolute -left-6 top-1 grid h-5 w-5 place-items-center rounded-full border bg-white",
              toneFor(event.event_kind),
            )}
          >
            <KindIcon kind={event.event_kind} />
          </span>

          <div className="rounded-xl border border-black/[0.06] bg-white p-2.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-[11px] font-semibold text-slate-900">
                {fmtDate(event.event_at, timeZone)} · {fmtTime(event.event_at, timeZone)}
              </span>
              <Badge variant="outline" className="text-[10px]">
                {TIMELINE_KIND_LABEL[event.event_kind] ?? event.event_kind}
              </Badge>
              {event.channel ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                  {event.channel === "whatsapp" ? (
                    <MessageCircle className="h-3 w-3" />
                  ) : event.channel === "telefone" ? (
                    <Phone className="h-3 w-3" />
                  ) : (
                    <Users className="h-3 w-3" />
                  )}
                  {CHANNEL_LABEL[event.channel] ?? event.channel}
                </span>
              ) : null}
            </div>

            <p className="mt-1 text-[13px] font-medium text-slate-800">
              {event.subject || event.customer_name || event.prospect_name || "Registro comercial"}
            </p>

            <p className="text-[11px] text-slate-500">
              {[
                event.customer_name ?? event.prospect_name ?? null,
                event.seller_name ?? null,
                event.seller_type ? (SELLER_TYPE_LABEL[event.seller_type] ?? event.seller_type) : null,
              ]
                .filter(Boolean)
                .join(" · ") || "—"}
            </p>

            {event.description ? (
              <p className="mt-1 whitespace-pre-line text-[12px] text-slate-700">
                {event.description}
              </p>
            ) : null}

            {event.result ? (
              <p className="mt-1 text-[12px] text-slate-700">
                <span className="font-medium">Resultado:</span>{" "}
                {RESULT_LABEL[event.result] ?? event.result}
                {event.result_notes ? ` — ${event.result_notes}` : ""}
              </p>
            ) : null}

            {event.notes && event.notes !== event.result_notes ? (
              <p className="mt-1 whitespace-pre-line text-[12px] text-slate-600">{event.notes}</p>
            ) : null}

            {event.next_action ? (
              <p className="mt-1 text-[12px] text-emerald-700">
                <span className="font-medium">Próxima ação:</span> {event.next_action}
              </p>
            ) : null}

            {event.status_derived && event.status_derived !== "vencido" ? (
              <p className="mt-1 text-[11px] text-slate-400">
                Situação: {event.status_derived}
              </p>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
