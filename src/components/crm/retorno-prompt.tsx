import { CalendarPlus, PhoneCall } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

/**
 * ETAPA 4 — §7.4: após registrar o contato, perguntar se o vendedor deseja
 * agendar um novo retorno. O novo retorno é criado vinculado à interação
 * atual, sem duplicar o compromisso anterior.
 */
export type RetornoPromptProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** O contato foi efetivamente realizado? */
  sucesso: boolean;
  onAgendar: () => void;
  onNaoAgendar: () => void;
};

export function RetornoPrompt({
  open,
  onOpenChange,
  sucesso,
  onAgendar,
  onNaoAgendar,
}: RetornoPromptProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PhoneCall className="h-4 w-4 text-emerald-700" /> Contato registrado
          </DialogTitle>
          <DialogDescription>
            {sucesso
              ? "O retorno foi realizado e o compromisso de origem foi concluído. Deseja agendar um novo retorno para este cliente?"
              : "A ocorrência foi registrada, mas o contato não foi realizado — o compromisso continua pendente. Deseja agendar um novo retorno?"}
          </DialogDescription>
        </DialogHeader>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onNaoAgendar}>
            Não agendar
          </Button>
          <Button type="button" onClick={onAgendar}>
            <CalendarPlus className="mr-2 h-4 w-4" /> Sim, agendar retorno
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
