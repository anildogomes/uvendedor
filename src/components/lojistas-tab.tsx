import { ClipboardList } from "lucide-react";
import { DistribuidorLojistasTable } from "@/components/distribuidor-lojistas-table";

/**
 * Aba "Lojistas" da tela "Personalizar loja".
 *
 * Objetivo da tela (único): gerenciar os lojistas que pediram acesso à
 * loja virtual privada — autorizar, recusar ou pausar.
 *
 * Não há mais uma segunda seção de "Histórico de decisões": ela mostrava
 * as mesmas pessoas da fila unificada e só duplicava a informação na tela.
 * O histórico continua registrado no banco e nos logs; aqui o gestor vê
 * apenas a fila atual com a decisão pendente.
 */
export function LojistasTab({
  companyId,
  lojaNome = "",
  lojaSlug = "",
}: {
  companyId: string;
  /** Nome da loja virtual escolhida pela distribuidora. */
  lojaNome?: string;
  /** Slug da loja virtual (endereço /store/<slug>), usado no link de acesso. */
  lojaSlug?: string;
}) {
  return (
    <div className="space-y-5">
      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <div className="mb-4 flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <ClipboardList className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold leading-tight">Acessos de lojistas</h2>
            <p className="text-xs text-muted-foreground">
              Lojistas que pediram acesso à loja virtual. Autorize, recuse ou pause o acesso —
              vale somente para esta distribuidora.
            </p>
          </div>
        </div>

        <DistribuidorLojistasTable
          companyId={companyId}
          lojaNome={lojaNome}
          lojaSlug={lojaSlug}
        />
      </section>
    </div>
  );
}
