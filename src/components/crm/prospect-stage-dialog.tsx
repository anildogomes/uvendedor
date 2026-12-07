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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  LOSS_REASON_OPTIONS,
  PROSPECT_STAGE_ORDER,
  PROSPECT_STATUS_LABEL,
  setProspectStage,
  type ProspectOverview,
} from "@/lib/crm-commercial";

/**
 * Atualização da etapa do funil (ETAPA 5 — §3 e §6).
 *
 * A mudança é gravada pela RPC `crm_set_prospect_stage`, que registra
 * etapa anterior, nova etapa, data, usuário responsável e observação —
 * nada do histórico anterior é apagado. A perda exige motivo.
 */
export function ProspectStageDialog({
  open,
  onOpenChange,
  prospect,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  prospect: ProspectOverview | null;
  onDone: () => void;
}) {
  const [stage, setStage] = useState<string>("");
  const [reason, setReason] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStage(prospect?.status ?? "novo");
    setReason("");
    setNotes("");
  }, [open, prospect]);

  const perda = stage === "perdido" || stage === "sem_interesse";

  async function save() {
    if (!prospect) return;
    if (perda && !reason) {
      toast.error("Informe o motivo da perda.");
      return;
    }
    setSaving(true);
    try {
      await setProspectStage({
        prospectId: prospect.id,
        stage,
        reason: perda ? reason : null,
        notes: notes.trim() || null,
      });
      toast.success("Etapa da prospecção atualizada.");
      onDone();
      onOpenChange(false);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Não foi possível atualizar a etapa da prospecção.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Atualizar etapa</DialogTitle>
          <DialogDescription>
            {prospect
              ? `${prospect.company_name} · etapa atual: ${
                  PROSPECT_STATUS_LABEL[prospect.status] ?? prospect.status
                }`
              : "Selecione a nova etapa da prospecção."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="crm-stage-nova" className="text-[11px] font-medium text-slate-600">
              Nova etapa
            </Label>
            <Select value={stage} onValueChange={setStage}>
              <SelectTrigger id="crm-stage-nova" className="h-9 text-[13px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PROSPECT_STAGE_ORDER.filter((value) => value !== "convertido").map((value) => (
                  <SelectItem key={value} value={value}>
                    {PROSPECT_STATUS_LABEL[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-[#94A3B8]">
              A conversão em cliente é feita pela ação “Converter em cliente” (preserva o histórico e
              não duplica o cadastro).
            </p>
          </div>

          {perda ? (
            <div className="space-y-1">
              <Label htmlFor="crm-stage-motivo" className="text-[11px] font-medium text-slate-600">
                Motivo da perda *
              </Label>
              <Select value={reason} onValueChange={setReason}>
                <SelectTrigger id="crm-stage-motivo" className="h-9 text-[13px]">
                  <SelectValue placeholder="Selecione o motivo" />
                </SelectTrigger>
                <SelectContent>
                  {LOSS_REASON_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          <div className="space-y-1">
            <Label htmlFor="crm-stage-obs" className="text-[11px] font-medium text-slate-600">
              Observação
            </Label>
            <Textarea
              id="crm-stage-obs"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="O que motivou a mudança de etapa?"
            />
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button type="button" onClick={() => void save()} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Atualizar etapa
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
