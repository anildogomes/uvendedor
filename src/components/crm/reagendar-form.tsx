import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CalendarClock, Loader2 } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CHANNEL_OPTIONS,
  crmLoadErrorMessage,
  localDate,
  localDateTimeParts,
  rescheduleAppointment,
  updateAppointment,
  zonedToUtc,
  type Appointment,
} from "@/lib/crm-commercial";

/**
 * ETAPA 4 — §8: reagendamento de um compromisso.
 *
 * A data/hora anterior é preservada no histórico (gravado pelo banco) junto
 * com o autor da alteração; nenhum registro é duplicado.
 */
export type ReagendarFormProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appointment: Appointment | null;
  timeZone: string;
  onDone: () => void;
};

export function ReagendarForm({
  open,
  onOpenChange,
  appointment,
  timeZone,
  onDone,
}: ReagendarFormProps) {
  const [data, setData] = useState("");
  const [hora, setHora] = useState("");
  const [canal, setCanal] = useState("whatsapp");
  const [objetivo, setObjetivo] = useState("");
  const [justificativa, setJustificativa] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !appointment) return;
    const atual = localDateTimeParts(timeZone, appointment.scheduled_at);
    const hoje = localDate(timeZone);
    setData(atual.date || hoje);
    setHora(atual.time || "09:00");
    setCanal(appointment.channel ?? "whatsapp");
    setObjetivo(appointment.objective ?? "");
    setJustificativa("");
    setError(null);
  }, [open, appointment, timeZone]);

  async function submit() {
    if (!appointment) return;
    if (!data || !hora) {
      setError("Informe a nova data e o novo horário do compromisso.");
      toast.error("Informe a nova data e o novo horário do compromisso.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const scheduledAt = zonedToUtc(data, hora, timeZone);
      await rescheduleAppointment(
        appointment.id,
        scheduledAt,
        justificativa.trim() || "Reagendamento informado pelo vendedor.",
      );
      await updateAppointment(appointment.id, {
        channel: canal,
        objective: objetivo.trim() || "Retorno comercial",
      });
      toast.success("Compromisso reagendado. O histórico anterior foi preservado.");
      onDone();
      onOpenChange(false);
    } catch (err) {
      const message = crmLoadErrorMessage(err, "Não foi possível reagendar o compromisso.");
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  if (!appointment) return null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-lg">
        <SheetHeader className="border-b border-black/[0.06] px-4 py-4 text-left">
          <SheetTitle className="text-base font-semibold">Reagendar compromisso</SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            Data e hora anteriores ficam registradas no histórico do compromisso.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-3 px-4 py-4">
          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          ) : null}

          <div className="rounded-lg border border-black/[0.06] bg-black/[0.02] px-3 py-2 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <CalendarClock className="h-3.5 w-3.5" />
              Compromisso atual:{" "}
              {(() => {
                const atual = localDateTimeParts(timeZone, appointment.scheduled_at);
                return atual.date ? `${atual.date} às ${atual.time}` : "—";
              })()}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="reagendar-data" className="text-[11px] font-medium text-slate-600">
                Nova data
              </Label>
              <Input
                id="reagendar-data"
                type="date"
                value={data}
                onChange={(e) => setData(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="reagendar-hora" className="text-[11px] font-medium text-slate-600">
                Novo horário
              </Label>
              <Input
                id="reagendar-hora"
                type="time"
                value={hora}
                onChange={(e) => setHora(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="reagendar-canal" className="text-[11px] font-medium text-slate-600">
              Canal previsto
            </Label>
            <Select value={canal} onValueChange={(value) => setCanal(value)}>
              <SelectTrigger id="reagendar-canal">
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
            <Label htmlFor="reagendar-objetivo" className="text-[11px] font-medium text-slate-600">
              Objetivo do retorno
            </Label>
            <Input
              id="reagendar-objetivo"
              value={objetivo}
              onChange={(e) => setObjetivo(e.target.value)}
              placeholder="Ex.: enviar cotação revisada"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="reagendar-justificativa" className="text-[11px] font-medium text-slate-600">
              Justificativa (opcional)
            </Label>
            <Textarea
              id="reagendar-justificativa"
              value={justificativa}
              onChange={(e) => setJustificativa(e.target.value)}
              rows={3}
              placeholder="Motivo do reagendamento"
            />
          </div>
        </div>

        <SheetFooter className="sticky bottom-0 flex-col gap-2 border-t border-black/[0.06] bg-white px-4 py-3 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
            className="w-full sm:w-auto"
          >
            Voltar
          </Button>
          <Button
            type="button"
            onClick={() => void submit()}
            disabled={saving}
            className="w-full sm:w-auto"
          >
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Confirmar reagendamento
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
