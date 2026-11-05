import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { formatInterval, imageUploaderStats, type ImageUploadEvent } from "@/lib/image-uploader-stats";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const PERIODS = [
  { key: "today", label: "Hoje" },
  { key: "yesterday", label: "Ontem" },
  { key: "7d", label: "7 dias" },
  { key: "30d", label: "30 dias" },
] as const;
type PeriodKey = (typeof PERIODS)[number]["key"];

function range(p: PeriodKey): { from: Date; to: Date } {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const day = 86_400_000;
  if (p === "today") return { from: start, to: new Date(start.getTime() + day) };
  if (p === "yesterday") return { from: new Date(start.getTime() - day), to: start };
  const n = p === "7d" ? 6 : 29;
  return { from: new Date(start.getTime() - n * day), to: new Date(start.getTime() + day) };
}

export function ImageUploadersPanel({ companyId }: { companyId: string | null }) {
  const [period, setPeriod] = useState<PeriodKey>("today");
  const { data, isPending, isError } = useQuery({
    queryKey: ["image-uploaders", companyId, period],
    enabled: Boolean(companyId),
    staleTime: 30_000,
    queryFn: async () => {
      const { from, to } = range(period);
      // Membership-checked function: every CRM member sees uploader stats without full audit access.
      const { data: rows, error } = await supabase.rpc("company_image_uploads", {
        _company: companyId ?? "", _from: from.toISOString(), _to: to.toISOString(),
      });
      if (error) throw error;
      return (rows ?? []) as ImageUploadEvent[];
    },
  });
  if (!companyId) return null;
  const stats = data ? imageUploaderStats(data) : [];

  return (
    <section aria-label="Usuários inserindo imagens" className="rounded-lg border border-border bg-card p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground"><Users className="h-4 w-4" /> Quem está inserindo imagens</h2>
        <div role="tablist" className="flex gap-1">
          {PERIODS.map((p) => (
            <button key={p.key} role="tab" aria-selected={period === p.key} onClick={() => setPeriod(p.key)}
              className={cn("rounded-md px-2 py-1 text-xs", period === p.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>
              {p.label}
            </button>
          ))}
        </div>
      </div>
      {isPending ? <Skeleton className="h-16 w-full" /> : isError ? (
        <p className="text-sm text-muted-foreground">Não foi possível carregar os usuários.</p>
      ) : stats.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma imagem inserida neste período.</p>
      ) : (
        <ul className="divide-y divide-border">
          {stats.map((s) => (
            <li key={s.key} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
              <span className="truncate font-medium text-foreground">{s.name}</span>
              <span className="flex gap-4 text-muted-foreground">
                <span><strong className="text-foreground">{s.uploads}</strong> imagens</span>
                <span title="Intervalo médio entre imagens (pausas acima de 30 min não contam)">média {formatInterval(s.avgIntervalMs)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
