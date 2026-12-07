import { useEffect, useState } from "react";
import {
  CalendarClock,
  ClipboardList,
  History,
  Loader2,
  Phone,
  PhoneCall,
  RefreshCw,
  UserRound,
  XCircle,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SituacaoBadge } from "@/components/crm/situacao-badge";
import {
  CHANNEL_LABEL,
  HISTORY_ACTION_LABEL,
  RESULT_LABEL,
  SELLER_TYPE_LABEL,
  VISIT_LOCATION_LABEL,
  fetchAppointmentById,
  fetchCustomerInteractionsOf,
  fetchInteractionHistory,
  fmtDate,
  fmtDateTime,
  fmtTime,
  maskPhone,
  type Appointment,
  type CustomerInteraction,
  type InteractionHistory,
} from "@/lib/crm-commercial";

/**
 * ETAPA 4 — §10: detalhes do compromisso.
 *
 * Identificação do cliente, dados de contato, vendedor responsável (com o
 * perfil interno/externo), canal, assunto, descrição, data/hora programados,
 * situação atual, atendimento que originou o compromisso, histórico de
 * reagendamentos e observações — com as ações conforme a situação.
 */
export type CompromissoDetailProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appointment: Appointment | null;
  timeZone: string;
  canEdit: boolean;
  onRegisterContact: (row: Appointment) => void;
  onReschedule: (row: Appointment) => void;
  onCancel: (row: Appointment) => void;
  /** ETAPA 5 — §9: abre o histórico comercial completo do cliente. */
  onViewHistory?: (customerId: string, customerName: string | null) => void;
};

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(96px,34%)_1fr] gap-2 py-1.5">
      <span className="text-[11px] font-medium text-slate-500">{label}</span>
      <span className="text-[13px] text-slate-800">{value ?? "—"}</span>
    </div>
  );
}

export function CompromissoDetail({
  open,
  onOpenChange,
  appointment,
  timeZone,
  canEdit,
  onRegisterContact,
  onReschedule,
  onCancel,
  onViewHistory,
}: CompromissoDetailProps) {
  const [history, setHistory] = useState<InteractionHistory[]>([]);
  const [origin, setOrigin] = useState<Appointment | null>(null);
  const [customerHistory, setCustomerHistory] = useState<CustomerInteraction[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !appointment) return;
    let disposed = false;
    setLoading(true);
    setOrigin(null);
    setCustomerHistory([]);
    void fetchInteractionHistory([appointment.id]).then((rows) => {
      if (disposed) return;
      setHistory(rows);
      setLoading(false);
    });
    if (appointment.follow_up_of) {
      void fetchAppointmentById(appointment.follow_up_of).then((row) => {
        if (!disposed) setOrigin(row);
      });
    }
    if (appointment.customer_id) {
      void fetchCustomerInteractionsOf(appointment.customer_id, 8).then((rows) => {
        if (!disposed) setCustomerHistory(rows);
      });
    }
    return () => {
      disposed = true;
    };
  }, [open, appointment]);

  if (!appointment) return null;

  const cliente =
    appointment.customer_name ??
    appointment.prospect_company_name ??
    appointment.prospect_name ??
    "Não informado";
  const pendente =
    appointment.status_derived !== "concluido" && appointment.status_derived !== "cancelado";
  const reagendamentos = history.filter((h) => h.action === "reagendado");

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-xl">
        <SheetHeader className="border-b border-black/[0.06] px-4 py-4 text-left">
          <SheetTitle className="text-base font-semibold">Detalhes do compromisso</SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            {cliente} · {appointment.subject ?? "Sem assunto"}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-4 px-4 py-4">
          {/* Situação atual */}
          <section className="rounded-xl border border-black/[0.06] p-3">
            <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <CalendarClock className="h-4 w-4 text-emerald-700" /> Situação
            </h3>
            <Row
              label="Situação atual"
              value={<SituacaoBadge row={appointment} showDelay />}
            />
            <Row
              label="Programado para"
              value={`${fmtDate(appointment.scheduled_at, timeZone)} às ${fmtTime(
                appointment.scheduled_at,
                timeZone,
              )}`}
            />
            <Row label="Canal previsto" value={CHANNEL_LABEL[appointment.channel ?? ""] ?? appointment.channel} />
            <Row label="Assunto" value={appointment.subject ?? "—"} />
            <Row
              label="Descrição"
              value={
                <span className="whitespace-pre-wrap text-[13px]">{appointment.description ?? "—"}</span>
              }
            />
            <Row label="Objetivo do contato" value={appointment.objective ?? "—"} />
            <Row
              label="Local"
              value={
                appointment.visit_location
                  ? (VISIT_LOCATION_LABEL[appointment.visit_location] ?? appointment.visit_location)
                  : "—"
              }
            />
          </section>

          {/* Cliente */}
          <section className="rounded-xl border border-black/[0.06] p-3">
            <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <UserRound className="h-4 w-4 text-emerald-700" /> Cliente
            </h3>
            <Row label="Nome" value={cliente} />
            <Row
              label="Telefone"
              value={
                appointment.customer_phone ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <span>{maskPhone(appointment.customer_phone)}</span>
                    <a
                      href={`tel:${appointment.customer_phone.replace(/\D/g, "")}`}
                      className="inline-flex items-center gap-1 text-[12px] font-medium text-emerald-700 hover:underline"
                    >
                      <Phone className="h-3 w-3" /> Ligar
                    </a>
                  </span>
                ) : (
                  "—"
                )
              }
            />
            <Row label="Documento" value={appointment.customer_document ?? "—"} />
            <Row label="Cidade" value={appointment.customer_city ?? "—"} />
          </section>

          {/* Responsável */}
          <section className="rounded-xl border border-black/[0.06] p-3">
            <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <ClipboardList className="h-4 w-4 text-emerald-700" /> Responsável
            </h3>
            <Row
              label="Vendedor"
              value={
                <span className="flex flex-wrap items-center gap-2">
                  {appointment.seller_name ?? "—"}
                  {appointment.seller_type ? (
                    <Badge variant="outline" className="text-[10px]">
                      {SELLER_TYPE_LABEL[appointment.seller_type] ?? appointment.seller_type}
                    </Badge>
                  ) : null}
                </span>
              }
            />
            <Row label="Criado em" value={fmtDateTime(appointment.created_at, timeZone)} />
            {appointment.rescheduled_at ? (
              <Row
                label="Reagendado em"
                value={`${fmtDateTime(appointment.rescheduled_at, timeZone)}`}
              />
            ) : null}
            {appointment.cancel_reason ? (
              <Row
                label="Motivo do cancelamento"
                value={
                  <span className="whitespace-pre-wrap text-[13px]">{appointment.cancel_reason}</span>
                }
              />
            ) : null}
            {appointment.result_notes ? (
              <Row
                label="Observações"
                value={
                  <span className="whitespace-pre-wrap text-[13px]">{appointment.result_notes}</span>
                }
              />
            ) : null}
          </section>

          {/* Registro de origem */}
          <section className="rounded-xl border border-black/[0.06] p-3">
            <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <History className="h-4 w-4 text-emerald-700" /> Atendimento de origem
            </h3>
            {origin ? (
              <>
                <Row label="Origem" value={origin.subject ?? "—"} />
                <Row
                  label="Data / hora"
                  value={`${fmtDate(origin.scheduled_at, timeZone)} às ${fmtTime(
                    origin.scheduled_at,
                    timeZone,
                  )}`}
                />
                <Row label="Canal" value={CHANNEL_LABEL[origin.channel ?? ""] ?? origin.channel} />
                <Row
                  label="Resultado"
                  value={
                    origin.result ? (RESULT_LABEL[origin.result] ?? origin.result) : "—"
                  }
                />
              </>
            ) : appointment.follow_up_of ? (
              <p className="flex items-center gap-2 text-[13px] text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando origem...
              </p>
            ) : (
              <p className="text-[13px] text-slate-500">
                Este compromisso não tem atendimento de origem — foi criado diretamente na agenda.
              </p>
            )}
          </section>

          {/* Histórico de reagendamentos */}
          <section className="rounded-xl border border-black/[0.06] p-3">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <RefreshCw className="h-4 w-4 text-emerald-700" /> Histórico de reagendamentos
            </h3>
            {loading ? (
              <p className="flex items-center gap-2 text-[13px] text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando histórico...
              </p>
            ) : reagendamentos.length ? (
              <ol className="space-y-2">
                {reagendamentos.map((item) => (
                  <li key={item.id} className="border-l-2 border-amber-200 pl-3">
                    <p className="text-[13px] font-medium text-slate-800">
                      {HISTORY_ACTION_LABEL[item.action] ?? item.action}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {fmtDateTime(item.created_at, timeZone)}
                    </p>
                    {item.from_scheduled_at ? (
                      <p className="text-[11px] text-slate-500">
                        De {fmtDateTime(item.from_scheduled_at, timeZone)} para{" "}
                        {fmtDateTime(item.to_scheduled_at, timeZone)}
                      </p>
                    ) : null}
                    {item.notes ? <p className="text-[11px] text-slate-500">{item.notes}</p> : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-[13px] text-slate-500">Este compromisso nunca foi reagendado.</p>
            )}
          </section>

          {/* Histórico comercial do cliente */}
          {appointment.customer_id ? (
            <section className="rounded-xl border border-black/[0.06] p-3">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900">
                <PhoneCall className="h-4 w-4 text-emerald-700" /> Histórico comercial do cliente
                {onViewHistory && appointment.customer_id ? (
                  <button
                    type="button"
                    onClick={() =>
                      onViewHistory(appointment.customer_id as string, appointment.customer_name)
                    }
                    className="ml-auto text-[11px] font-medium text-emerald-700 underline-offset-2 hover:underline"
                  >
                    Ver histórico completo
                  </button>
                ) : null}
              </h3>
              {customerHistory.length ? (
                <ul className="divide-y divide-black/[0.06]">
                  {customerHistory.map((row) => (
                    <li key={row.id} className="py-1.5">
                      <p className="text-[13px] font-medium text-slate-800">
                        {row.subject ?? "Atendimento"}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {fmtDate(row.completed_at ?? row.scheduled_at, timeZone)}
                        {row.result ? ` · ${RESULT_LABEL[row.result] ?? row.result}` : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-slate-500">Nenhum atendimento registrado para o cliente.</p>
              )}
            </section>
          ) : null}
        </div>

        <SheetFooter className="sticky bottom-0 flex-col gap-2 border-t border-black/[0.06] bg-white px-4 py-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
          {canEdit && pendente ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => onReschedule(appointment)}
              >
                <RefreshCw className="mr-2 h-3.5 w-3.5" /> Reagendar
              </Button>
              <Button
                type="button"
                variant="outline"
                className="text-red-600 hover:bg-red-50 hover:text-red-700"
                onClick={() => onCancel(appointment)}
              >
                <XCircle className="mr-2 h-3.5 w-3.5" /> Cancelar
              </Button>
              <Button type="button" onClick={() => onRegisterContact(appointment)}>
                <PhoneCall className="mr-2 h-3.5 w-3.5" /> Registrar contato
              </Button>
            </>
          ) : null}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
