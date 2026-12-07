import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  CHANNEL_OPTIONS,
  createAppointment,
  crmLoadErrorMessage,
  localDate,
  zonedToUtc,
  type ProspectOverview,
} from "@/lib/crm-commercial";

/**
 * Programação do próximo contato do prospect (ETAPA 5 — §4).
 *
 * O contato é gravado como um COMPROMISSO da agenda (a mesma estrutura da
 * ETAPA 4 — `service_interactions`), nunca em uma tabela paralela de
 * follow-up: é exatamente esse compromisso que a listagem de prospecções
 * mostra como "próximo contato".
 */
export function ProspectScheduleDialog({
  open,
  onOpenChange,
  companyId,
  timeZone,
  prospect,
  currentUserId,
  canAssignOthers,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  timeZone: string;
  prospect: ProspectOverview | null;
  currentUserId?: string | null;
  canAssignOthers?: boolean;
  onDone: () => void;
}) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("09:00");
  const [channel, setChannel] = useState("whatsapp");
  const [objective, setObjective] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const today = localDate(timeZone);
    setDate(today);
    setTime("09:00");
    setChannel("whatsapp");
    setObjective("");
  }, [open, timeZone]);

  async function schedule() {
    if (!prospect) return;
    if (!date || !time) {
      toast.error("Informe a data e a hora do próximo contato.");
      return;
    }
    setSaving(true);
    try {
      // Responsável: o dono da prospecção. Quem não pode atribuir a
      // terceiros registra o compromisso em nome próprio — o vínculo com
      // a prospecção continua garantido pelo `prospect_id`.
      const ownerId = prospect.owner_id ?? null;
      const podeAtribuir = Boolean(
        canAssignOthers || !ownerId || ownerId === currentUserId,
      );
      await createAppointment(companyId, {
        record_kind: "agendamento",
        customer_id: prospect.customer_id ?? null,
        prospect_id: prospect.id,
        prospect_name: prospect.company_name,
        prospect_phone: prospect.phone ?? null,
        assigned_to: podeAtribuir ? ownerId : null,
        subject: `Retorno — ${prospect.company_name}`,
        objective: objective.trim() || `Retorno do prospect ${prospect.company_name}`,
        channel,
        // Horário da empresa (o navegador pode estar em outro fuso).
        scheduled_at: zonedToUtc(date, time, timeZone),
        // Compromisso futuro: "aberto" é a situação válida do enum
        // `service_status`; "vencido" é DERIVADO (nunca gravado).
        status: "aberto",
      });
      toast.success("Próximo contato programado.");
      onDone();
      onOpenChange(false);
    } catch (err) {
      toast.error(crmLoadErrorMessage(err, "Não foi possível programar o contato."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Programar próximo contato</DialogTitle>
          <DialogDescription>
            {prospect
              ? `${prospect.company_name} — o compromisso entra na agenda e vira o próximo contato da prospecção.`
              : "Programe o retorno da prospecção."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="ps-data" className="text-[11px] font-medium text-slate-600">
                Data
              </Label>
              <Input
                id="ps-data"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ps-hora" className="text-[11px] font-medium text-slate-600">
                Hora
              </Label>
              <Input
                id="ps-hora"
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="ps-canal" className="text-[11px] font-medium text-slate-600">
              Canal
            </Label>
            <Select value={channel} onValueChange={setChannel}>
              <SelectTrigger id="ps-canal" className="h-9 text-[13px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CHANNEL_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="ps-objetivo" className="text-[11px] font-medium text-slate-600">
              Objetivo do contato
            </Label>
            <Input
              id="ps-objetivo"
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              placeholder="Ex.: enviar proposta comercial"
            />
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button type="button" onClick={() => void schedule()} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Programar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
