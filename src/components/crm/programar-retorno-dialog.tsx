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
  registerContact,
  zonedToUtc,
} from "@/lib/crm-commercial";

/**
 * ETAPA 4 — §7:-programar um novo retorno a partir do contato registrado.
 *
 * O retorno é gravado pelo banco vinculado à interação atual
 * (`follow_up_of` = atendimento de origem), nunca duplicando o compromisso
 * anterior.
 */
export type ProgramarRetornoDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Atendimento que originou o novo retorno. */
  interactionId: string | null;
  timeZone: string;
  defaultObjective?: string | null;
  defaultChannel?: string | null;
  onDone: (followUpId: string | null) => void;
};

export function ProgramarRetornoDialog({
  open,
  onOpenChange,
  interactionId,
  timeZone,
  defaultObjective,
  defaultChannel,
  onDone,
}: ProgramarRetornoDialogProps) {
  const [data, setData] = useState("");
  const [hora, setHora] = useState("");
  const [canal, setCanal] = useState("whatsapp");
  const [objetivo, setObjetivo] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const hoje = localDate(timeZone);
    const agora = localDateTimeParts(timeZone, new Date().toISOString());
    setData(hoje);
    setHora(agora.time || "09:00");
    setCanal(defaultChannel ?? "whatsapp");
    setObjetivo(defaultObjective ?? "");
    setError(null);
  }, [open, timeZone, defaultObjective, defaultChannel]);

  async function submit() {
    if (!interactionId) return;
    if (!data || !hora) {
      const message = "Informe a data e a hora do novo retorno.";
      setError(message);
      toast.error(message);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const registered = await registerContact({
        interactionId,
        next: {
          scheduled_at: zonedToUtc(data, hora, timeZone),
          channel: canal,
          objective: objetivo.trim() || "Retorno comercial",
        },
      });
      toast.success("Novo retorno agendado e vinculado ao contato registrado.");
      onDone(registered.follow_up_id);
      onOpenChange(false);
    } catch (err) {
      const message = crmLoadErrorMessage(err, "Não foi possível agendar o retorno.");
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
          <DialogTitle>Programar novo retorno</DialogTitle>
          <DialogDescription>
            O retorno fica vinculado ao contato que acabou de ser registrado.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="retorno-dialog-data" className="text-[11px] font-medium text-slate-600">
                Data
              </Label>
              <Input
                id="retorno-dialog-data"
                type="date"
                value={data}
                onChange={(e) => setData(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="retorno-dialog-hora" className="text-[11px] font-medium text-slate-600">
                Hora
              </Label>
              <Input
                id="retorno-dialog-hora"
                type="time"
                value={hora}
                onChange={(e) => setHora(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="retorno-dialog-canal" className="text-[11px] font-medium text-slate-600">
              Canal previsto
            </Label>
            <Select value={canal} onValueChange={(value) => setCanal(value)}>
              <SelectTrigger id="retorno-dialog-canal">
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
            <Label htmlFor="retorno-dialog-objetivo" className="text-[11px] font-medium text-slate-600">
              Objetivo do retorno
            </Label>
            <Input
              id="retorno-dialog-objetivo"
              value={objetivo}
              onChange={(e) => setObjetivo(e.target.value)}
              placeholder="Ex.: cobrar a proposta enviada"
            />
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Agora não
          </Button>
          <Button type="button" onClick={() => void submit()} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Agendar retorno
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
