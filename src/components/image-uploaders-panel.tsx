import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { imageUploaderStats } from "@/lib/image-uploader-stats";
import { imageUploadersQueryOptions, type ImageUploadPeriod } from "@/lib/image-uploaders-query";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const PERIODS = [
  { key: "today", label: "Hoje" },
  { key: "yesterday", label: "Ontem" },
  { key: "7d", label: "7 dias" },
  { key: "30d", label: "30 dias" },
] as const;
export function ImageUploadersPanel({ companyId }: { companyId: string | null }) {
  const [period, setPeriod] = useState<ImageUploadPeriod>("today");
  const { data, isPending, isError } = useQuery(imageUploadersQueryOptions(companyId, period));
  if (!companyId) return null;
  const stats = data ? imageUploaderStats(data.filter((e) => e.user_id)) : [];

  return (
    <section aria-label="Usuários inserindo imagens" className="h-full min-w-0 rounded-2xl border border-border/60 bg-card/70 p-3 shadow-sm backdrop-blur">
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
        <p className="text-sm text-muted-foreground">Nenhuma imagem nova inserida neste período.</p>
      ) : (
        <ul className="divide-y divide-border">
          {stats.map((s) => (
            <li key={s.key} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
              <span className="truncate font-medium text-foreground">{s.name}</span>
              <span className="flex gap-4 text-muted-foreground">
                <span><strong className="text-foreground">{s.uploads}</strong> imagens</span>
                {(period === "today" || period === "yesterday") && (
                  <span>Última às <strong className="text-foreground">{new Date(s.lastAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</strong></span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[11px] leading-snug text-muted-foreground/80">
        {
          "Conta apenas a primeira imagem de cada produto: trocar a imagem de um produto que já tinha imagem não entra na contagem."
        }
      </p>
    </section>
  );
}
