import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronLeft, ChevronRight, Download, Loader2, RefreshCw, X } from "lucide-react";
import { cancelProductImport, listProductImports } from "@/lib/product-import.functions";
import { toast } from "sonner";
import { formatImportDate, importProgress, importStatusLabels, isImportActive } from "@/lib/product-import-jobs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";

export interface ProductImportHistoryProps { companyId: string; highlightedId?: string | null }

export function ProductImportHistory({ companyId, highlightedId }: ProductImportHistoryProps) {
  const [page, setPage] = useState(0);
  const list = useServerFn(listProductImports);
  const cancel = useServerFn(cancelProductImport);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const query = useQuery({ queryKey: ["product-imports", companyId, page],
    queryFn: () => list({ data: { companyId, page } }), staleTime: 5000,
    refetchInterval: (q) => q.state.data?.jobs.some((job) => isImportActive(job.status)) ? 10000 : false,
  });
  const jobs = query.data?.jobs ?? [];
  const cancelJob = async (id: string) => {
    setCancelling(id);
    try { await cancel({ data: { jobId: id } }); await query.refetch(); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível cancelar."); }
    finally { setCancelling(null); }
  };
  const download = (job: (typeof jobs)[number]) => {
    const fields = { Arquivo: job.file_name, Situação: importStatusLabels[job.status],
      Envio: formatImportDate(job.created_at), Início: formatImportDate(job.started_at), Conclusão: formatImportDate(job.completed_at),
      Total: job.total, Processados: job.processed, Criados: job.created_count, Atualizados: job.updated_count,
      Excluídos: job.deleted_count, Duplicados: job.duplicate_count, Inválidos: job.invalid_count, Erro: job.error_message ?? "" };
    const escape = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const csv = Object.entries(fields).map(([key, value]) => `${escape(key)};${escape(value)}`).join("\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = `importacao-${job.id}.csv`; link.click();
    URL.revokeObjectURL(url);
  };
  return <section className="mt-8 border-t border-border pt-6" aria-label="Histórico de importações">
    <div className="mb-4 flex items-center justify-between gap-3">
      <div><h2 className="text-lg font-semibold">Histórico de importações</h2><p className="text-xs text-muted-foreground">Datas e horários de Fortaleza · UTC−3</p></div>
      <Button variant="ghost" size="icon" aria-label="Atualizar histórico" disabled={query.isFetching} onClick={() => query.refetch()}>
        {query.isFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
      </Button>
    </div>
    {query.isPending && <p className="text-sm text-muted-foreground">Carregando envios…</p>}
    {query.error && <p role="alert" className="text-sm text-destructive">Não foi possível carregar o histórico. Tente novamente.</p>}
    {!query.isPending && !query.error && jobs.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma importação registrada.</p>}
    <div className="divide-y divide-border">
      {jobs.map((job) => <article key={job.id} className="py-4" aria-current={highlightedId === job.id ? "true" : undefined}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0"><h3 className="break-words text-sm font-medium">{job.file_name}</h3>
            <Badge variant={job.status === "failed" ? "destructive" : "secondary"} className="mt-1">{importStatusLabels[job.status] ?? job.status}</Badge>
          </div>
          <div className="flex shrink-0 gap-1">
            {["uploading", "ready", "queued"].includes(job.status) && <Button variant="ghost" size="icon" aria-label={`Cancelar envio de ${job.file_name}`} disabled={cancelling === job.id} onClick={() => cancelJob(job.id)}><X className="h-4 w-4" /></Button>}
            <Button variant="outline" size="icon" aria-label={`Baixar relatório de ${job.file_name}`} onClick={() => download(job)}><Download className="h-4 w-4" /></Button>
          </div>
        </div>
        {isImportActive(job.status) && <div className="mt-3 space-y-1"><div className="flex justify-between text-xs text-muted-foreground">
          <span>{job.processed.toLocaleString("pt-BR")} / {job.total.toLocaleString("pt-BR")}</span><span>{importProgress(job.processed, job.total)}%</span>
        </div><Progress value={importProgress(job.processed, job.total)} /></div>}
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
          {[["Enviado", formatImportDate(job.created_at)], ["Iniciado", formatImportDate(job.started_at)], ["Concluído", formatImportDate(job.completed_at)],
            ["Criados", job.created_count], ["Atualizados", job.updated_count], ["Excluídos", job.deleted_count]].map(([label, value]) =>
            <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words font-medium">{value}</dd></div>)}
        </dl>
        {job.error_message && <p role="alert" className="mt-2 break-words text-xs text-destructive">{job.error_message}</p>}
      </article>)}
    </div>
    {(query.data?.total ?? 0) > 20 && <div className="mt-4 flex items-center justify-end gap-2">
      <Button variant="outline" size="icon" aria-label="Envios anteriores" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" /></Button>
      <span className="text-xs text-muted-foreground">Página {page + 1}</span>
      <Button variant="outline" size="icon" aria-label="Próximos envios" disabled={(page + 1) * 20 >= (query.data?.total ?? 0)} onClick={() => setPage(page + 1)}><ChevronRight className="h-4 w-4" /></Button>
    </div>}
  </section>;
}