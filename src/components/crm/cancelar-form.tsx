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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cancelAppointment, crmLoadErrorMessage, type Appointment } from "@/lib/crm-commercial";

/**
 * ETAPA 4 — §9: cancelamento de compromisso.
 *
 * O motivo é obrigatório (o banco rejeita o cancelamento sem justificativa).
 * Nada é apagado: o atendimento de origem e o histórico permanecem.
 */
export type CancelarFormProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appointment: Appointment | null;
  onDone: () => void;
};

export function CancelarForm({ open, onOpenChange, appointment, onDone }: CancelarFormProps) {
  const [motivo, setMotivo] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMotivo("");
    setError(null);
  }, [open]);

  async function submit() {
    if (!appointment) return;
    if (motivo.trim().length < 3) {
      const message = "Informe o motivo do cancelamento.";
      setError(message);
      toast.error(message);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await cancelAppointment(appointment.id, motivo.trim());
      toast.success("Compromisso cancelado. O histórico foi preservado.");
      onDone();
      onOpenChange(false);
    } catch (err) {
      const message = crmLoadErrorMessage(err, "Não foi possível cancelar o compromisso.");
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancelar compromisso</DialogTitle>
          <DialogDescription>
            O compromisso sai das pendências ativas, mas o atendimento de origem e o histórico
            permanecem registrados. Informe o motivo (obrigatório).
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1">
          <Label htmlFor="cancelar-motivo" className="text-[11px] font-medium text-slate-600">
            Motivo do cancelamento
          </Label>
          <Textarea
            id="cancelar-motivo"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            rows={3}
            placeholder="Ex.: cliente adiou a visita para a próxima semana"
          />
          {error ? <p className="text-[11px] text-red-600">{error}</p> : null}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Voltar
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => void submit()}
            disabled={saving}
          >
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Cancelar compromisso
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
