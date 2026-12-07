import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { agendaTone, agendaToneLabel, atrasoLabel, type AgendaTone } from "@/lib/crm-commercial";

/**
 * ETAPA 4 — §5/§6: cores dos alertas visuais.
 *   azul = agendado · amarelo = próximo do horário · vermelho = vencido
 *   verde = concluído · cinza = cancelado
 */
export const TONE_CLASS: Record<AgendaTone, string> = {
  agendado: "border-[#0a84ff]/30 bg-[#0a84ff]/10 text-[#0a84ff]",
  proximo: "border-amber-300 bg-amber-100 text-amber-800",
  vencido: "border-red-300 bg-red-100 text-red-700",
  concluido: "border-emerald-300 bg-emerald-100 text-emerald-800",
  cancelado: "border-slate-300 bg-slate-100 text-slate-600",
};

export type ToneRow = {
  status_derived?: string | null;
  status?: string | null;
  scheduled_at?: string | null;
};

/**
 * Selo da situação efetiva (regra única de vencimento).
 * Quando `showDelay` é true e o compromisso está vencido, mostra também o
 * tempo de atraso — o vencido nunca desaparece silenciosamente.
 */
export function SituacaoBadge({
  row,
  showDelay = false,
  className,
}: {
  row: ToneRow;
  showDelay?: boolean;
  className?: string;
}) {
  const tone = agendaTone(row);
  const delay = showDelay && tone === "vencido" ? atrasoLabel(row.scheduled_at) : null;

  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5", className)}>
      <Badge variant="outline" className={cn("text-[10px] font-semibold", TONE_CLASS[tone])}>
        {agendaToneLabel(tone)}
      </Badge>
      {delay ? (
        <span className="text-[10px] font-semibold uppercase tracking-wide text-red-600">
          atraso de {delay}
        </span>
      ) : null}
    </span>
  );
}
