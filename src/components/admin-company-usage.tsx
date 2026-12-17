import { useCallback, useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Building2,
  Database,
  FileWarning,
  HardDrive,
  ImageOff,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  getCompanyUsage,
  type CompanyUsageResult,
  type CompanyUsageRow,
} from "@/lib/company-usage.functions";

const PLAN_LABELS: Record<string, string> = {
  free: "Free",
  premium: "Premium",
  special: "Special",
  vip: "Vip",
  supreme: "Supreme",
  vitalicio: "Vitalício",
};

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  const decimals = value >= 100 || i === 0 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: decimals })} ${units[i]}`;
}

function fmtDateTime(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function thumbCoverage(c: CompanyUsageRow): number {
  if (c.productsWithImage <= 0) return 100;
  const withThumb = Math.max(0, c.productsWithImage - c.productsWithoutThumbnail);
  return Math.round((withThumb / c.productsWithImage) * 100);
}

function totalEgress(c: CompanyUsageRow): number {
  return c.browserEgressBytes30d + c.serverEgressBytes30d;
}

type SortKey = "storage" | "egress" | "products" | "noThumb";

/**
 * Visão por distribuidora (aba do administrador do SaaS).
 * Somente leitura: retrato operacional + consumo estimado de dados de cada empresa.
 */
export default function AdminCompanyUsage() {
  const load = useServerFn(getCompanyUsage);
  const [data, setData] = useState<CompanyUsageResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("storage");

  const fetchData = useCallback(() => {
    setLoading(true);
    setError(null);
    load()
      .then((r) => setData(r))
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : "Erro ao carregar os dados das distribuidoras";
        setError(msg);
        toast.error(msg);
      })
      .finally(() => setLoading(false));
  }, [load]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const companies = useMemo(() => {
    const list = [...(data?.companies ?? [])];
    list.sort((a, b) => {
      if (sortKey === "egress") return totalEgress(b) - totalEgress(a) || b.storageBytes - a.storageBytes;
      if (sortKey === "products") return b.productsTotal - a.productsTotal;
      if (sortKey === "noThumb") return b.productsWithoutThumbnail - a.productsWithoutThumbnail;
      return b.storageBytes - a.storageBytes;
    });
    return list;
  }, [data, sortKey]);

  const totals = useMemo(() => {
    const rows = data?.companies ?? [];
    const sum = (fn: (c: CompanyUsageRow) => number) => rows.reduce((acc, c) => acc + fn(c), 0);
    return {
      companies: rows.length,
      active: rows.filter((c) => !c.accessBlocked).length,
      storageBytes: sum((c) => c.storageBytes),
      storageFiles: sum((c) => c.storageFiles),
      egress30d: sum(totalEgress),
      noThumb: sum((c) => c.productsWithoutThumbnail),
      products: sum((c) => c.productsTotal),
      trafficDays: rows.reduce((acc, c) => Math.max(acc, c.trafficDays), 0),
    };
  }, [data]);

  if (loading && !data) {
    return (
      <div className="mt-4 space-y-3">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-xl bg-muted" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="mt-4 flex flex-col items-center justify-center rounded-xl border bg-card px-6 py-16 text-center shadow-sm">
        <FileWarning className="h-10 w-10 text-muted-foreground/50" />
        <p className="mt-3 text-sm font-medium">Não foi possível carregar os dados das distribuidoras</p>
        <p className="mt-1 max-w-md text-xs text-muted-foreground">{error}</p>
        <Button variant="outline" size="sm" className="mt-4 gap-1.5" onClick={fetchData}>
          <RefreshCw className="h-4 w-4" /> Tentar novamente
        </Button>
      </div>
    );
  }

  if (!data) return null;

  const maxStorage = Math.max(1, ...companies.map((c) => c.storageBytes));
  const maxEgress = Math.max(0, ...companies.map(totalEgress));
  const hasTraffic = totals.egress30d > 0 || totals.trafficDays > 0;

  return (
    <div className="mt-4 space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-semibold">Distribuidoras</h3>
          <p className="text-xs text-muted-foreground">
            Retrato operacional e consumo de dados por empresa · atualizado em{" "}
            {new Date(data.generatedAt).toLocaleString("pt-BR")}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 self-start sm:self-auto"
          onClick={fetchData}
          disabled={loading}
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          {loading ? "Atualizando..." : "Atualizar"}
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border bg-card p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Distribuidoras</p>
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Building2 className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tracking-tight">{totals.companies}</p>
          <p className="mt-1 text-xs text-muted-foreground">{totals.active} ativa(s) · {totals.products.toLocaleString("pt-BR")} produto(s)</p>
        </div>

        <div className="rounded-xl border bg-card p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Espaço no Storage</p>
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
              <HardDrive className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tracking-tight">{formatBytes(totals.storageBytes)}</p>
          <p className="mt-1 text-xs text-muted-foreground">{totals.storageFiles.toLocaleString("pt-BR")} arquivo(s)</p>
        </div>

        <div className={`rounded-xl border bg-card p-5 shadow-sm ${hasTraffic ? "ring-1 ring-primary/30" : ""}`}>
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Egress (30 dias)</p>
            <div className={`flex h-8 w-8 items-center justify-center rounded-md ${hasTraffic ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary"}`}>
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tracking-tight">
            {hasTraffic ? formatBytes(totals.egress30d) : "—"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {hasTraffic ? `Consumo estimado das distribuidoras` : "Coleta de tráfego ainda sem dados"}
          </p>
        </div>

        <div className="rounded-xl border bg-card p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Sem miniatura</p>
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
              <ImageOff className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tracking-tight">{totals.noThumb.toLocaleString("pt-BR")}</p>
          <p className="mt-1 text-xs text-muted-foreground">produto(s) com imagem ainda sem miniatura</p>
        </div>
      </div>

      {!hasTraffic && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          A medição de tráfego/egress por empresa ainda não retornou dados. Enquanto isso, use o espaço no
          Storage e o percentual de miniaturas como referência de quem mais pesa no consumo: imagens sem
          miniatura são baixadas em tamanho cheio na vitrine.
        </div>
      )}

      <div className="rounded-xl border bg-card shadow-sm">
        <div className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-semibold">Ranking de consumo</h3>
            <p className="text-xs text-muted-foreground">
              {hasTraffic ? "Quem mais transfere dados nos últimos 30 dias." : "Quem mais ocupa espaço no Storage (referência enquanto o tráfego não é medido)."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="company-sort" className="text-xs text-muted-foreground">Ordenar por</label>
            <select
              id="company-sort"
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              className="h-8 rounded-md border bg-background px-2 text-xs"
            >
              <option value="storage">Storage</option>
              <option value="egress">Egress (30d)</option>
              <option value="products">Produtos</option>
              <option value="noThumb">Sem miniatura</option>
            </select>
          </div>
        </div>
        <div className="space-y-3 p-4">
          {companies.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Nenhuma distribuidora cadastrada.</p>
          ) : (
            companies.map((c) => {
              const egress = totalEgress(c);
              const useEgress = hasTraffic && maxEgress > 0;
              const value = useEgress ? egress : c.storageBytes;
              const max = useEgress ? maxEgress : maxStorage;
              const pct = Math.max(2, Math.min(100, Math.round((value / max) * 100)));
              return (
                <div key={c.companyId}>
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate font-medium">{c.name}</span>
                    <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                      {useEgress ? formatBytes(egress) : formatBytes(c.storageBytes)}
                    </span>
                  </div>
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="rounded-xl border bg-card shadow-sm">
        <div className="border-b p-4">
          <h3 className="font-semibold">Detalhe por distribuidora</h3>
          <p className="text-xs text-muted-foreground">
            Usuários, lojistas, produtos, miniaturas, armazenamento e tráfego. Somente leitura.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Distribuidora</th>
                <th className="px-4 py-3 text-right font-medium">Usuários</th>
                <th className="px-4 py-3 text-right font-medium">Lojistas</th>
                <th className="px-4 py-3 text-right font-medium">Produtos</th>
                <th className="px-4 py-3 text-right font-medium">Miniaturas</th>
                <th className="px-4 py-3 text-right font-medium">Storage</th>
                <th className="px-4 py-3 text-right font-medium">Banco (est.)</th>
                <th className="px-4 py-3 text-right font-medium">Egress 30d</th>
                <th className="px-4 py-3 font-medium">Coleta</th>
              </tr>
            </thead>
            <tbody>
              {companies.map((c) => {
                const coverage = thumbCoverage(c);
                const egress = totalEgress(c);
                return (
                  <tr key={c.companyId} className="border-t transition-colors hover:bg-muted/30">
                    <td className="max-w-[240px] px-4 py-3">
                      <p className="truncate font-medium">{c.name}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span className="truncate text-xs text-muted-foreground">/{c.slug}</span>
                        <Badge variant="secondary" className="text-[10px]">
                          {PLAN_LABELS[c.plan] ?? c.plan}
                        </Badge>
                        {c.accessBlocked ? (
                          <Badge variant="destructive" className="text-[10px]">Bloqueada</Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px]">Ativa</Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {c.activeUsersCount}
                      {c.usersCount !== c.activeUsersCount && (
                        <span className="block text-[10px] text-muted-foreground">de {c.usersCount}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{c.lojistasCount.toLocaleString("pt-BR")}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{c.productsTotal.toLocaleString("pt-BR")}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      <span className={c.productsWithoutThumbnail > 0 ? "font-medium text-amber-700" : "font-medium text-primary"}>
                        {coverage}%
                      </span>
                      {c.productsWithoutThumbnail > 0 && (
                        <span className="block text-[10px] text-muted-foreground">
                          {c.productsWithoutThumbnail.toLocaleString("pt-BR")} sem
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatBytes(c.storageBytes)}
                      <span className="block text-[10px] text-muted-foreground">
                        {c.storageFiles.toLocaleString("pt-BR")} arq.
                        {c.snapshotsBytes > 0 ? ` · snaps ${formatBytes(c.snapshotsBytes)}` : ""}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Database className="h-3 w-3" /> {formatBytes(c.databaseBytesEstimated)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {egress > 0 ? (
                        <>
                          {formatBytes(egress)}
                          {c.imageViews30d > 0 && (
                            <span className="block text-[10px] text-muted-foreground">
                              {c.imageViews30d.toLocaleString("pt-BR")} imagem(ns)
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{fmtDateTime(c.lastCollectedAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
