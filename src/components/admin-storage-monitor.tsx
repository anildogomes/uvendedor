import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { HardDrive, ImageOff, RefreshCw, FileWarning } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  getStorageMonitor,
  type StorageMonitorResult,
} from "@/lib/storage-monitor.functions";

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

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("pt-BR");
}

function fileType(mimetype: string | null, path: string): string {
  if (mimetype) return mimetype;
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return ext ? `.${ext}` : "—";
}

/**
 * Painel de monitoramento do Storage (aba do administrador do SaaS).
 * Mostra os 20 maiores arquivos e quantos produtos estão sem miniatura.
 * Somente leitura — não apaga nem altera nada.
 */
export default function AdminStorageMonitor() {
  const load = useServerFn(getStorageMonitor);
  const [data, setData] = useState<StorageMonitorResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(() => {
    setLoading(true);
    setError(null);
    load()
      .then((r) => setData(r))
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : "Erro ao carregar o monitoramento";
        setError(msg);
        toast.error(msg);
      })
      .finally(() => setLoading(false));
  }, [load]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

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
        <p className="mt-3 text-sm font-medium">Não foi possível carregar o monitoramento</p>
        <p className="mt-1 max-w-md text-xs text-muted-foreground">{error}</p>
        <Button variant="outline" size="sm" className="mt-4 gap-1.5" onClick={fetchData}>
          <RefreshCw className="h-4 w-4" /> Tentar novamente
        </Button>
      </div>
    );
  }

  if (!data) return null;

  const totalBytes = data.buckets.reduce((sum, b) => sum + b.totalBytes, 0);
  const totalFiles = data.buckets.reduce((sum, b) => sum + b.fileCount, 0);
  const { products } = data;
  const thumbPercent =
    products.withImage > 0 ? Math.round((products.withThumbnail / products.withImage) * 100) : 100;

  return (
    <div className="mt-4 space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-semibold">Monitoramento do Storage</h3>
          <p className="text-xs text-muted-foreground">
            {totalFiles.toLocaleString("pt-BR")} arquivo(s) · {formatBytes(totalBytes)} no total ·
            atualizado em {" "}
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
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Total no Storage
            </p>
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
              <HardDrive className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tracking-tight">{formatBytes(totalBytes)}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {totalFiles.toLocaleString("pt-BR")} arquivo(s) em {data.buckets.length} bucket(s)
          </p>
        </div>

        <div className="rounded-xl border bg-card p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Produtos
            </p>
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
              <ImageOff className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tracking-tight">
            {products.total.toLocaleString("pt-BR")}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {products.withImage.toLocaleString("pt-BR")} com imagem · {products.withoutImage.toLocaleString("pt-BR")} sem imagem
          </p>
        </div>

        <div className="rounded-xl border bg-card p-5 shadow-sm ring-1 ring-primary/30">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Produtos sem miniatura
            </p>
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <ImageOff className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tracking-tight text-primary">
            {products.withoutThumbnail.toLocaleString("pt-BR")}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {thumbPercent}% das imagens já têm miniatura
          </p>
        </div>

        <div className="rounded-xl border bg-card p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Com miniatura
            </p>
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
              <ImageOff className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tracking-tight">
            {products.withThumbnail.toLocaleString("pt-BR")}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            de {products.withImage.toLocaleString("pt-BR")} produto(s) com imagem
          </p>
        </div>
      </div>

      {data.truncated && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          A varredura foi interrompida após {data.scannedFiles.toLocaleString("pt-BR")} arquivos para não
          sobrecarregar. Os 20 maiores listados abaixo se referem aos arquivos já verificados.
        </div>
      )}

      <div className="rounded-xl border bg-card shadow-sm">
        <div className="border-b p-4">
          <h3 className="font-semibold">20 maiores arquivos do Storage</h3>
          <p className="text-xs text-muted-foreground">
            Arquivos que mais pesam no egress quando são baixados. Somente leitura.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">#</th>
                <th className="px-4 py-3 font-medium">Arquivo</th>
                <th className="px-4 py-3 font-medium">Bucket</th>
                <th className="px-4 py-3 font-medium">Tipo</th>
                <th className="px-4 py-3 font-medium">Enviado em</th>
                <th className="px-4 py-3 text-right font-medium">Tamanho</th>
              </tr>
            </thead>
            <tbody>
              {data.top.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-sm text-muted-foreground">
                    Nenhum arquivo encontrado no Storage.
                  </td>
                </tr>
              ) : (
                data.top.map((f, i) => (
                  <tr key={`${f.bucket}:${f.path}`} className="border-t transition-colors hover:bg-muted/30">
                    <td className="px-4 py-3 text-muted-foreground">{i + 1}</td>
                    <td className="max-w-[280px] px-4 py-3">
                      <p className="truncate font-medium" title={f.path}>
                        {f.path.split("/").pop() || f.path}
                      </p>
                      <p className="truncate text-xs text-muted-foreground" title={f.path}>
                        {f.path}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="secondary" className="font-mono text-xs">
                        {f.bucket}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {fileType(f.mimetype, f.path)}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {formatDate(f.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums">
                      {formatBytes(f.size)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl border bg-card shadow-sm">
        <div className="border-b p-4">
          <h3 className="font-semibold">Resumo por bucket</h3>
          <p className="text-xs text-muted-foreground">Arquivos, espaço total e maior arquivo de cada pasta do Storage.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Bucket</th>
                <th className="px-4 py-3 font-medium">Acesso</th>
                <th className="px-4 py-3 text-right font-medium">Arquivos</th>
                <th className="px-4 py-3 text-right font-medium">Espaço</th>
                <th className="px-4 py-3 text-right font-medium">Maior arquivo</th>
              </tr>
            </thead>
            <tbody>
              {data.buckets.map((b) => (
                <tr key={b.id} className="border-t">
                  <td className="px-4 py-3">
                    <Badge variant="secondary" className="font-mono text-xs">
                      {b.id}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {b.public ? "Público" : "Privado"}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {b.fileCount.toLocaleString("pt-BR")}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatBytes(b.totalBytes)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatBytes(b.largestBytes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
