import { useState } from "react";
import { ChevronDown, ClipboardList, History } from "lucide-react";
import { DistribuidorLojistasTable } from "@/components/distribuidor-lojistas-table";
import { AccessRequestsLegacyTable } from "@/components/access-requests-legacy-table";
import { cn } from "@/lib/utils";

/**
 * Aba "Lojistas" da tela "Personalizar loja".
 *
 * Uma única lista de lojistas (a fila unificada, que já reúne os pedidos
 * por usuário e por CNPJ) com filtros, busca e decisão em um clique.
 * A fila legada com o histórico de decisões fica escondida atrás de um
 * painel expansível — evita repetir as mesmas linhas duas vezes na tela.
 */
export function LojistasTab({ companyId }: { companyId: string }) {
  const [historicoAberto, setHistoricoAberto] = useState(false);

  return (
    <div className="space-y-5">
      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <div className="mb-4 flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <ClipboardList className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold leading-tight">Lojistas da sua loja</h2>
            <p className="text-xs text-muted-foreground">
              Quem pediu acesso à loja virtual. Aprovar libera os preços para aquele lojista —
              somente nesta distribuidora.
            </p>
          </div>
        </div>

        <DistribuidorLojistasTable companyId={companyId} />
      </section>

      <section className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <button
          type="button"
          onClick={() => setHistoricoAberto((value) => !value)}
          aria-expanded={historicoAberto}
          className="flex w-full items-center gap-3 p-5 text-left transition hover:bg-muted/40"
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
            <History className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold leading-tight">
              Histórico de decisões
            </span>
            <span className="block text-xs text-muted-foreground">
              Aprovação, recusa e bloqueio com justificativa — a fila legada de pedidos por CNPJ.
            </span>
          </span>
          <ChevronDown
            className={cn(
              "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
              historicoAberto && "rotate-180",
            )}
          />
        </button>

        {historicoAberto ? (
          <div className="border-t p-5">
            <AccessRequestsLegacyTable companyId={companyId} />
          </div>
        ) : null}
      </section>
    </div>
  );
}
