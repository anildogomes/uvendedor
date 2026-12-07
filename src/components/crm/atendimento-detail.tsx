import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  CalendarClock,
  ClipboardList,
  ExternalLink,
  History,
  Loader2,
  Phone,
  UserRound,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  CHANNEL_LABEL,
  RESULT_LABEL,
  SELLER_TYPE_LABEL,
  STATUS_LABEL,
  VISIT_LOCATION_LABEL,
  cancelAppointment,
  crmLoadErrorMessage,
  fetchInteractionHistory,
  fmtDate,
  fmtTime,
  type Appointment,
  type CustomerInteraction,
  type InteractionHistory,
} from "@/lib/crm-commercial";
import {
  CommercialAuditTrail,
  toAuditTrailEntries,
  useAuditActorNames,
} from "@/components/crm/commercial-audit";

/**
 * ETAPA 3 — detalhes do atendimento: dados do cliente, responsável, canal,
 * resultado, próximo contato e a situação do compromisso relacionado.
 */

export type AtendimentoDetailProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  interaction: CustomerInteraction | null;
  followUp: Appointment | null;
  timeZone: string;
  canEdit: boolean;
  onEdit: () => void;
  onOpenCommitment: (appointmentId: string) => void;
  onChanged: () => void;
};

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(96px,34%)_1fr] gap-2 py-1.5">
      <span className="text-[11px] font-medium text-slate-500">{label}</span>
      <span className="text-[13px] text-slate-800">{value ?? "—"}</span>
    </div>
  );
}

export function AtendimentoDetail({
  open,
  onOpenChange,
  interaction,
  followUp,
  timeZone,
  canEdit,
  onEdit,
  onOpenCommitment,
  onChanged,
}: AtendimentoDetailProps) {
  const [history, setHistory] = useState<InteractionHistory[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);

  const auditEntries = useMemo(
    () => toAuditTrailEntries(history, "atendimento"),
    [history],
  );
  const actorNames = useAuditActorNames(auditEntries.map((entry) => entry.actor_id));

  useEffect(() => {
    if (!open || !interaction) return;
    const ids = [interaction.id, followUp?.id].filter(Boolean) as string[];
    setLoadingHistory(true);
    void fetchInteractionHistory(ids).then((rows) => {
      setHistory(rows);
      setLoadingHistory(false);
    });
  }, [open, interaction, followUp]);

  async function confirmCancelFollowUp() {
    if (!followUp) return;
    if (cancelReason.trim().length < 3) {
      toast.error("Informe o motivo do cancelamento do retorno.");
      return;
    }
    setCancelling(true);
    try {
      await cancelAppointment(followUp.id, cancelReason.trim());
      toast.success("Retorno cancelado. O atendimento foi preservado.");
      setCancelOpen(false);
      setCancelReason("");
      onChanged();
      onOpenChange(false);
    } catch (err) {
      toast.error(crmLoadErrorMessage(err, "Não foi possível cancelar o retorno."));
    } finally {
      setCancelling(false);
    }
  }

  if (!interaction) return null;

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-xl">
          <SheetHeader className="border-b border-black/[0.06] px-4 py-4 text-left">
            <SheetTitle className="text-base font-semibold">Detalhes do atendimento</SheetTitle>
            <SheetDescription className="text-xs text-muted-foreground">
              Registro do contato comercial e do compromisso gerado.
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 space-y-4 px-4 py-4">
            <section className="rounded-xl border border-black/[0.06] p-3">
              <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900">
                <UserRound className="h-4 w-4 text-emerald-700" /> Cliente
              </h3>
              <Row label="Nome" value={interaction.customer_name ?? "Não informado"} />
              <Row label="Documento" value={interaction.customer_document ?? "—"} />
              <Row label="Telefone" value={interaction.customer_phone ?? "—"} />
              <Row label="Cidade" value={interaction.customer_city ?? "—"} />
              <Row
                label="Prospecção"
                value={
                  interaction.prospect_company_name ??
                  interaction.prospect_contact_name ??
                  "—"
                }
              />
            </section>

            <section className="rounded-xl border border-black/[0.06] p-3">
              <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900">
                <ClipboardList className="h-4 w-4 text-emerald-700" /> Atendimento
              </h3>
              <Row
                label="Responsável"
                value={
                  <span className="flex flex-wrap items-center gap-2">
                    {interaction.seller_name ?? "—"}
                    {interaction.seller_type ? (
                      <Badge variant="outline" className="text-[10px]">
                        {SELLER_TYPE_LABEL[interaction.seller_type] ?? interaction.seller_type}
                      </Badge>
                    ) : null}
                  </span>
                }
              />
              <Row
                label="Data / hora"
                value={`${fmtDate(interaction.scheduled_at, timeZone)} às ${fmtTime(
                  interaction.scheduled_at,
                  timeZone,
                )}`}
              />
              <Row label="Canal" value={CHANNEL_LABEL[interaction.channel ?? ""] ?? interaction.channel} />
              <Row label="Assunto" value={interaction.subject ?? "—"} />
              <Row
                label="Descrição"
                value={
                  <span className="whitespace-pre-wrap text-[13px]">{interaction.description ?? "—"}</span>
                }
              />
              <Row
                label="Resultado"
                value={
                  interaction.result ? (
                    <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
                      {RESULT_LABEL[interaction.result] ?? interaction.result}
                    </Badge>
                  ) : (
                    "—"
                  )
                }
              />
              <Row
                label="Observações"
                value={
                  <span className="whitespace-pre-wrap text-[13px]">{interaction.result_notes ?? "—"}</span>
                }
              />
              <Row label="Situação" value={STATUS_LABEL[interaction.status] ?? interaction.status} />
            </section>

            <section className="rounded-xl border border-black/[0.06] p-3">
              <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900">
                <CalendarClock className="h-4 w-4 text-emerald-700" /> Próximo contato
              </h3>
              {followUp ? (
                <>
                  <Row
                    label="Compromisso"
                    value={`${fmtDate(followUp.scheduled_at, timeZone)} às ${fmtTime(
                      followUp.scheduled_at,
                      timeZone,
                    )}`}
                  />
                  <Row
                    label="Canal previsto"
                    value={CHANNEL_LABEL[followUp.channel ?? ""] ?? followUp.channel}
                  />
                  <Row label="Objetivo" value={followUp.objective ?? "—"} />
                  <Row
                    label="Local"
                    value={
                      followUp.visit_location
                        ? (VISIT_LOCATION_LABEL[followUp.visit_location] ?? followUp.visit_location)
                        : "—"
                    }
                  />
                  <Row
                    label="Situação"
                    value={
                      <span className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="text-[10px]">
                          {STATUS_LABEL[followUp.status] ?? followUp.status}
                        </Badge>
                        {followUp.status_derived === "vencido" ? (
                          <Badge className="bg-red-100 text-red-700 hover:bg-red-100">Vencido</Badge>
                        ) : null}
                      </span>
                    }
                  />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onOpenCommitment(followUp.id)}
                    >
                      <ExternalLink className="mr-2 h-3.5 w-3.5" /> Consultar compromisso
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-red-600 hover:bg-red-50 hover:text-red-700"
                      onClick={() => setCancelOpen(true)}
                    >
                      Cancelar retorno
                    </Button>
                  </div>
                </>
              ) : (
                <p className="text-[13px] text-slate-500">
                  Este atendimento não possui retorno agendado.
                </p>
              )}
            </section>

            <section className="rounded-xl border border-black/[0.06] p-3">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900">
                <History className="h-4 w-4 text-emerald-700" /> Histórico
              </h3>
              {loadingHistory ? (
                <p className="flex items-center gap-2 text-[13px] text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando histórico...
                </p>
              ) : (
                <CommercialAuditTrail
                  entries={auditEntries}
                  timeZone={timeZone}
                  actorNames={actorNames}
                  statusLabels={STATUS_LABEL}
                  showSubject
                  emptyMessage="Sem registros de histórico."
                />
              )}
            </section>

            {interaction.customer_phone ? (
              <a
                href={`tel:${interaction.customer_phone.replace(/\D/g, "")}`}
                className="inline-flex items-center gap-2 text-[13px] font-medium text-emerald-700 underline-offset-4 hover:underline"
              >
                <Phone className="h-3.5 w-3.5" /> Ligar para o cliente
              </a>
            ) : null}
          </div>

          <div className="sticky bottom-0 flex flex-col gap-2 border-t border-black/[0.06] bg-white px-4 py-3 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Fechar
            </Button>
            {canEdit ? (
              <Button type="button" onClick={onEdit}>
                Editar atendimento
              </Button>
            ) : null}
          </div>
        </SheetContent>
      </Sheet>

      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cancelar retorno</DialogTitle>
            <DialogDescription>
              O atendimento original é preservado; apenas o compromisso de retorno será cancelado. Informe o motivo.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            rows={3}
            placeholder="Motivo do cancelamento"
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCancelOpen(false)}>
              Voltar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void confirmCancelFollowUp()}
              disabled={cancelling}
            >
              {cancelling ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Cancelar retorno
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
