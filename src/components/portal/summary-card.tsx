import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * ETAPA 7 — Cartão de indicador do resumo (home do lojista).
 *
 * Componente reutilizável: os valores chegam prontos do backend
 * (`b2b_my_summary`), nada é calculado no navegador.
 */

interface SummaryCardProps {
  label: string;
  value: string;
  hint?: string;
  icon?: LucideIcon;
  to?: string;
  className?: string;
}

export function SummaryCard({ label, value, hint, icon: Icon, className }: SummaryCardProps) {
  return (
    <div
      className={cn(
        "flex flex-col justify-between gap-2 rounded-xl border bg-card p-4 shadow-sm",
        className,
      )}
    >
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        {Icon ? <Icon className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
        <span className="truncate">{label}</span>
      </div>
      <p className="text-2xl font-semibold leading-tight tracking-tight">{value}</p>
      {hint ? <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
