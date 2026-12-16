import { Crown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Alerta de "conteúdo exclusivo para membros" da loja virtual privada.
 *
 * É mostrado quando o visitante (sem vínculo aprovado) clica em "Ver preço"
 * no card do produto. Ao escolher "CADASTRAR AGORA" ou "Faça Login", o alerta
 * fecha e o modal de acesso a preços (login / cadastro por CNPJ) aparece.
 */
export function StoreMembersOnlyDialog({
  open,
  onOpenChange,
  companyName,
  logoUrl,
  primaryColor,
  onContinue,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyName: string;
  logoUrl?: string | null;
  primaryColor?: string | null;
  /** Chamado ao escolher cadastro ("signup") ou login ("signin"). */
  onContinue: (mode: "signin" | "signup") => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[92vh] w-[94vw] max-w-[calc(100vw-1rem)] overflow-y-auto p-6 sm:w-[min(92vw,460px)] sm:max-w-[460px]"
        style={primaryColor ? { borderTop: `4px solid ${primaryColor}` } : undefined}
      >
        <div className="flex flex-col items-center gap-1 pb-2">
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={companyName}
              className="h-10 w-10 shrink-0 rounded object-contain"
            />
          ) : null}
          <span
            className="truncate text-sm font-medium text-muted-foreground"
            style={primaryColor ? { color: primaryColor } : undefined}
          >
            {companyName}
          </span>
        </div>

        <div className="space-y-5 py-2 text-center">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-yellow-100 text-yellow-500">
            <Crown className="h-8 w-8" aria-hidden />
          </div>

          <div className="space-y-2">
            <DialogTitle className="text-lg font-bold leading-snug text-foreground">
              Este é um conteúdo exclusivo para membros!
            </DialogTitle>
            <DialogDescription className="text-sm text-foreground">
              Cadastre-se para se tornar um membro e ganhe acesso imediato
            </DialogDescription>
          </div>

          <Button
            type="button"
            className="w-full rounded-full bg-emerald-600 py-6 text-sm font-bold uppercase tracking-wide text-white hover:bg-emerald-700"
            onClick={() => onContinue("signup")}
          >
            Cadastrar agora
          </Button>

          <button
            type="button"
            className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
            onClick={() => onContinue("signin")}
          >
            Já possui uma conta?{" "}
            <span className="font-semibold text-primary underline">Faça Login</span>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
