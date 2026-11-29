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

function initials(name: string) {
  return name.split(" ").filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "?";
}

export function ImageUploadersPanel({ companyId }: { companyId: string | null }) {
  const [period, setPeriod] = useState<ImageUploadPeriod>("today");
  const { data, isPending, isError } = useQuery(imageUploadersQueryOptions(companyId, period));
  if (!companyId) return null;
  const stats = data ? imageUploaderStats(data.filter((e) => e.user_id)) : [];

  return (
    <section
      aria-label="Usuários inserindo imagens"
      className="rounded-[24px] border border-white/80 bg-white/66 p-4 shadow-[0_18px_50px_rgba(0,0,0,0.08)] backdrop-blur-2xl backdrop-saturate-150"
    >
      <div className="mb-4 flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-[#0a84ff]/12 text-[#0064d8] shadow-sm">
          <Users className="h-5 w-5 stroke-[2.1]" />
        </span>
        <h2 className="text-[17px] font-semibold tracking-[-0.025em] text-foreground">Quem está inserindo imagens</h2>
      </div>
      <div role="tablist" className="mb-4 grid grid-cols-4 gap-1 rounded-[12px] bg-black/[0.06] p-1">
        {PERIODS.map((p) => (
          <button
            key={p.key}
            role="tab"
            aria-selected={period === p.key}
            onClick={() => setPeriod(p.key)}
            className={cn(
              "rounded-[9px] px-2 py-1.5 text-xs font-semibold transition",
              period === p.key ? "bg-white text-black shadow-sm" : "text-black/55 hover:text-black",
            )}
          >
            {p.label}
          </button>
        ))}
      </div>
      {isPending ? (
        <Skeleton className="h-16 w-full rounded-2xl" />
      ) : isError ? (
        <p className="py-3 text-center text-sm text-muted-foreground">Não foi possível carregar os usuários.</p>
      ) : stats.length === 0 ? (
        <p className="py-3 text-center text-sm text-muted-foreground">Nenhuma imagem inserida neste período.</p>
      ) : (
        <ul className="overflow-hidden rounded-[18px] bg-white/60">
          {stats.map((s, i) => (
            <li key={s.key} className={cn("flex items-center gap-3 px-3 py-3", i > 0 && "border-t border-black/[0.055]")}>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#0a84ff]/12 text-sm font-semibold text-[#0064d8]">
                {initials(s.name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold tracking-[-0.02em] text-foreground">{s.name}</p>
                {(period === "today" || period === "yesterday") && (
                  <p className="text-xs text-muted-foreground">
                    Última às {new Date(s.lastAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                  </p>
                )}
              </div>
              <div className="text-right">
                <p className="text-xl font-bold leading-none tabular-nums tracking-[-0.03em] text-foreground">{s.uploads}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">imagens</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
