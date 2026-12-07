import { useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  History,
  Loader2,
  Pencil,
  PhoneCall,
  RefreshCw,
  TrendingUp,
  UserCheck,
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
import { Separator } from "@/components/ui/separator";
import {
  CHANNEL_LABEL,
  PROSPECT_ORIGIN_LABEL,
  PROSPECT_STATUS_LABEL,
  RESULT_LABEL,
  SELLER_TYPE_LABEL,
  fetchCommercialTimeline,
  fetchProspectHistory,
  fmtDate,
  fmtDateTime,
  maskPhone,
  type ProspectHistory,
  type ProspectOverview,
  type TimelineEvent,
} from "@/lib/crm-commercial";
import {
  CommercialAuditTrail,
  toAuditTrailEntries,
  useAuditActorNames,
} from "@/components/crm/commercial-audit";
import { cn } from "@/lib/utils";

/**
 * Detalhe da prospecção (ETAPA 5 — §4 e §9).
 *
 * Reúne a identificação do prospect, a etapa atual, o histórico de
 * alterações do funil, os contatos anteriores e os compromissos
 * pendentes, com ações rápidas de acompanhamento.
 */

function InfoItem({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wide text-slate-500">{label}</p>
      <p className="truncate text-[12px] text-slate-800">{value ?? "—"}</p>
    </div>
  );
}

export function ProspectDetail({
  open,
  onOpenChange,
  companyId,
  prospect,
  timeZone,
  canEdit,
  onRegisterAtendimento,
  onScheduleContact,
  onEdit,
  onChangeStage,
  onConvert,
  onViewHistory,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  prospect: ProspectOverview | null;
  timeZone: string;
  canEdit: boolean;
  onRegisterAtendimento: (prospect: ProspectOverview) => void;
  onScheduleContact: (prospect: ProspectOverview) => void;
  onEdit: (prospect: ProspectOverview) => void;
  onChangeStage: (prospect: ProspectOverview) => void;
  onConvert: (prospect: ProspectOverview) => void;
  onViewHistory: (prospect: ProspectOverview) => void;
  onChanged: () => void;
}) {
  const [history, setHistory] = useState<ProspectHistory[]>([]);
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [loading, setLoading] = useState(false);

  const auditEntries = useMemo(
    () => toAuditTrailEntries(history, "prospeccao"),
    [history],
  );
  const actorNames = useAuditActorNames(auditEntries.map((entry) => entry.actor_id));

  useEffect(() => {
    if (!open || !prospect) return;
    let active = true;
    setLoading(true);
    void (async () => {
      const [hist, timeline] = await Promise.all([
        fetchProspectHistory(prospect.id),
        fetchCommercialTimeline({
          companyId,
          prospectId: prospect.id,
          limit: 20,
          order: "desc",
        }),
      ]);
      if (!active) return;
      setHistory(hist);
      setEvents(timeline.rows);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [open, prospect, companyId]);

  const encerrada =
    prospect?.status === "convertido" ||
    prospect?.status === "perdido" ||
    prospect?.status === "sem_interesse";

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-lg">
        <SheetHeader className="border-b border-black/[0.06] px-4 py-4 text-left">
          <SheetTitle className="text-base font-semibold">
            {prospect?.company_name ?? "Prospecção"}
          </SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            {prospect
              ? `${PROSPECT_STATUS_LABEL[prospect.status] ?? prospect.status} · ${
                  prospect.owner_name ?? "Sem vendedor definido"
                }`
              : "Detalhes do prospect"}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-4 px-4 py-4">
          {/* ---------- Identificação ---------- */}
          <div className="grid grid-cols-2 gap-3">
            <InfoItem label="Responsável" value={prospect?.contact_name} />
            <InfoItem label="CNPJ / CPF" value={prospect?.document} />
            <InfoItem label="Telefone" value={prospect?.phone ? maskPhone(prospect.phone) : null} />
            <InfoItem
              label="WhatsApp"
              value={prospect?.whatsapp ? maskPhone(prospect.whatsapp) : null}
            />
            <InfoItem label="E-mail" value={prospect?.email} />
            <InfoItem
              label="Cidade / UF"
              value={
                prospect
                  ? [prospect.city, prospect.state].filter(Boolean).join(" / ") || null
                  : null
              }
            />
            <InfoItem label="Endereço" value={prospect?.address} />
            <InfoItem
              label="Tipo do vendedor"
              value={
                prospect?.seller_type_resolved
                  ? (SELLER_TYPE_LABEL[prospect.seller_type_resolved] ??
                    prospect.seller_type_resolved)
                  : null
              }
            />
            <InfoItem
              label="Origem"
              value={
                prospect?.origin ? (PROSPECT_ORIGIN_LABEL[prospect.origin] ?? prospect.origin) : null
              }
            />
            <InfoItem
              label="Data da prospecção"
              value={prospect?.prospect_date ? fmtDate(prospect.prospect_date, timeZone) : null}
            />
          </div>

          {prospect?.opportunity ? (
            <div>
              <p className="text-[10px] uppercase tracking-wide text-slate-500">Oportunidade</p>
              <p className="text-[12px] text-slate-800">{prospect.opportunity}</p>
            </div>
          ) : null}

          {prospect?.customer_id ? (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2">
              <UserCheck className="h-4 w-4 shrink-0 text-emerald-700" />
              <p className="min-w-0 truncate text-[12px] font-medium text-emerald-900">
                Convertido em cliente: {prospect.customer_name ?? "cliente vinculado"}
              </p>
            </div>
          ) : null}

          {prospect?.status === "perdido" || prospect?.status === "sem_interesse" ? (
            <div className="rounded-lg border border-red-200 bg-red-50/60 px-3 py-2">
              <p className="text-[12px] font-medium text-red-800">
                Motivo: {prospect.loss_reason ?? "—"}
              </p>
              {prospect.loss_notes ? (
                <p className="mt-0.5 text-[11px] text-red-700">{prospect.loss_notes}</p>
              ) : null}
              {prospect.lost_at ? (
                <p className="mt-0.5 text-[11px] text-red-700">
                  Registrado em {fmtDateTime(prospect.lost_at, timeZone)}
                </p>
              ) : null}
            </div>
          ) : null}

          <Separator />

          {/* ---------- Acompanhamento ---------- */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <CalendarClock className="h-4 w-4 text-emerald-700" /> Acompanhamento
              </h3>
            </div>
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-black/[0.06] bg-white p-3">
              <InfoItem
                label="Último contato"
                value={prospect?.last_contact_at ? fmtDateTime(prospect.last_contact_at, timeZone) : null}
              />
              <InfoItem
                label="Próximo contato"
                value={
                  prospect?.next_contact_at_view
                    ? fmtDateTime(prospect.next_contact_at_view, timeZone)
                    : null
                }
              />
              <InfoItem label="Resultado do último contato" value={prospect?.last_contact_result} />
              <InfoItem label="Canal do último contato" value={prospect?.last_contact_channel} />
            </div>
            {prospect?.next_contact_id ? (
              <div className="rounded-lg border border-black/[0.06] bg-white p-3">
                <p className="text-[10px] uppercase tracking-wide text-slate-500">
                  Compromisso pendente
                </p>
                <p className="text-[12px] font-medium text-slate-800">
                  {prospect.next_contact_objective ?? "Retorno programado"}
                </p>
                <p className="text-[11px] text-slate-500">
                  {fmtDateTime(prospect.next_contact_at_view, timeZone)} ·{" "}
                  {prospect.next_contact_status === "vencido" ? "vencido" : "agendado"}
                </p>
              </div>
            ) : (
              <p className="rounded-lg border border-black/[0.06] bg-white p-3 text-[12px] text-slate-500">
                Nenhum compromisso pendente — programe o próximo contato para não perder o retorno.
              </p>
            )}
          </div>

          <Separator />

          {/* ---------- Histórico de alterações ---------- */}
          <div className="space-y-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <RefreshCw className="h-4 w-4 text-emerald-700" /> Evolução comercial
            </h3>
            {loading ? (
              <p className="flex items-center gap-2 text-[12px] text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando histórico...
              </p>
            ) : (
              <CommercialAuditTrail
                entries={auditEntries}
                timeZone={timeZone}
                actorNames={actorNames}
                statusLabels={PROSPECT_STATUS_LABEL}
                emptyMessage="Nenhuma alteração registrada ainda."
              />
            )}
          </div>

          <Separator />

          {/* ---------- Contatos anteriores ---------- */}
          <div className="space-y-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <PhoneCall className="h-4 w-4 text-emerald-700" /> Contatos anteriores
            </h3>
            {loading ? (
              <p className="flex items-center gap-2 text-[12px] text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando contatos...
              </p>
            ) : events.length ? (
              <ul className="space-y-2">
                {events.map((event) => (
                  <li key={event.event_id} className="rounded-lg border border-black/[0.06] bg-white px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-[12px] font-medium text-slate-800">
                        {event.subject || event.channel || "Contato"}
                      </p>
                      <p className="whitespace-nowrap text-[11px] text-slate-500">
                        {fmtDateTime(event.event_at, timeZone)}
                      </p>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {event.channel ? (CHANNEL_LABEL[event.channel] ?? event.channel) : "—"} ·{" "}
                      {event.seller_name ?? "—"}
                    </p>
                    {event.result ? (
                      <p className="mt-0.5 text-[11px] text-slate-600">
                        Resultado: {RESULT_LABEL[event.result] ?? event.result}
                      </p>
                    ) : null}
                    {event.description ? (
                      <p className="mt-0.5 text-[11px] text-slate-600">{event.description}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-lg border border-black/[0.06] bg-white p-3 text-[12px] text-slate-500">
                Nenhum contato registrado para esta prospecção.
              </p>
            )}
          </div>
        </div>

        <SheetFooter className="flex-col gap-2 border-t border-black/[0.06] bg-white px-4 py-3">
          <div className="grid w-full grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => prospect && onRegisterAtendimento(prospect)}
              disabled={!prospect}
            >
              <PhoneCall className="mr-2 h-4 w-4" /> Registrar atendimento
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => prospect && onScheduleContact(prospect)}
              disabled={!prospect || encerrada}
            >
              <CalendarClock className="mr-2 h-4 w-4" /> Programar contato
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => prospect && onChangeStage(prospect)}
              disabled={!prospect || encerrada}
            >
              <TrendingUp className="mr-2 h-4 w-4" /> Atualizar etapa
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => prospect && onEdit(prospect)}
              disabled={!prospect || !canEdit}
            >
              <Pencil className="mr-2 h-4 w-4" /> Alterar cadastro
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => prospect && onConvert(prospect)}
              disabled={!prospect || !!prospect?.customer_id}
            >
              <UserCheck className="mr-2 h-4 w-4" /> Converter em cliente
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => prospect && onViewHistory(prospect)}
              disabled={!prospect}
            >
              <History className="mr-2 h-4 w-4" /> Histórico completo
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
