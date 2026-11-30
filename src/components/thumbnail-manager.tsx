import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  getThumbnailDetailedStats,
  listPendingThumbnailUrls,
  saveProductThumbnail,
  listThumbnailFailures,
  recordThumbnailFailure,
  resolveThumbnailFailure,
} from "@/lib/product-thumbnails.functions";

type Kind = "http400" | "http404" | "http" | "network" | "convert" | "save";
type Failure = { image_url: string; attempt_token: string; kind: string; message: string | null; created_at: string; last_attempt_at: string; attempts: number };

const KIND_LABEL: Record<string, string> = {
  http400: "HTTP 400", http404: "HTTP 404", http: "Erro HTTP", network: "Rede", convert: "Conversão", save: "Gravação",
};

class ThumbError extends Error {
  kind: Kind;
  constructor(kind: Kind, message: string) { super(message); this.kind = kind; }
}

async function buildThumbBase64(url: string): Promise<string> {
  let res: Response;
  try { res = await fetch(url); }
  catch { throw new ThumbError("network", "Falha de rede ao baixar a imagem original."); }
  if (res.status === 400) throw new ThumbError("http400", "O Storage respondeu 400: o objeto não existe ou o caminho é inválido.");
  if (res.status === 404) throw new ThumbError("http404", "O Storage respondeu 404: imagem original não encontrada.");
  if (!res.ok) throw new ThumbError("http", `Download falhou (HTTP ${res.status}).`);
  try {
    const bmp = await createImageBitmap(await res.blob());
    const scale = Math.min(1, 320 / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas indisponível");
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.8));
    if (!blob || blob.type !== "image/webp") throw new Error("Navegador não gerou WebP");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = "";
    for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(bin);
  } catch (e) {
    throw new ThumbError("convert", `Erro de conversão: ${e instanceof Error ? e.message : "imagem inválida"}.`);
  }
}

type Stats = {
  productsWithImage: number; uniqueUrls: number; uniqueWithThumb: number;
  productsWithThumb: number; pendingUrls: number; pendingProducts: number;
};

export function ThumbnailManager({ companyId, companyName }: { companyId: string | null; companyName: string }) {
  const statsFn = useServerFn(getThumbnailDetailedStats);
  const listFn = useServerFn(listPendingThumbnailUrls);
  const saveFn = useServerFn(saveProductThumbnail);
  const listFailFn = useServerFn(listThumbnailFailures);
  const recordFailFn = useServerFn(recordThumbnailFailure);
  const resolveFailFn = useServerFn(resolveThumbnailFailure);
  const [stats, setStats] = useState<Stats | null>(null);
  const [running, setRunning] = useState(false);
  const [urlsDone, setUrlsDone] = useState(0);
  const [productsUpdated, setProductsUpdated] = useState(0);
  const [sessionFails, setSessionFails] = useState(0);
  const [failures, setFailures] = useState<Failure[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<"start" | "resume" | null>(null);
  const runningRef = useRef(false);
  const pauseRef = useRef(false);
  const cursorRef = useRef<string | null>(null);
  const failAttemptsRef = useRef<Map<string, string>>(new Map());

  const log = (m: string) => setHistory((h) => [`${new Date().toLocaleTimeString("pt-BR")} · ${m}`, ...h].slice(0, 50));

  const loadFailures = useCallback(async (): Promise<Failure[]> => {
    if (!companyId) return [];
    try {
      const rows = await listFailFn({ data: { companyId } });
      failAttemptsRef.current = new Map(rows.map((f) => [f.image_url, f.attempt_token]));
      setFailures(rows);
      return rows;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao ler o histórico de falhas.");
      return [];
    }
  }, [companyId, listFailFn]);
  useEffect(() => { void loadFailures(); }, [loadFailures]);

  const loadStats = useCallback(async () => {
    if (!companyId) return;
    try { setStats(await statsFn({ data: { companyId } })); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Falha ao ler totais."); }
  }, [companyId, statsFn]);
  useEffect(() => { void loadStats(); }, [loadStats]);

  async function recordFailure(url: string, err: unknown) {
    if (!companyId) return;
    const kind: Kind = err instanceof ThumbError ? err.kind : "save";
    const message = err instanceof ThumbError ? err.message : `Erro de gravação: ${err instanceof Error ? err.message : "desconhecido"}`;
    setSessionFails((n) => n + 1);
    try { await recordFailFn({ data: { companyId, imageUrl: url, kind, message: message.slice(0, 500) } }); }
    catch (e) { toast.error(`Não foi possível registrar a falha: ${e instanceof Error ? e.message : "erro"}`); }
  }

  async function processBatch(urls: string[]) {
    if (!companyId) return;
    let idx = 0, ok = 0, bad = 0;
    const worker = async () => {
      while (idx < urls.length && !pauseRef.current) {
        const url = urls[idx++];
        const expected = failAttemptsRef.current.get(url);
        try {
          const b64 = await buildThumbBase64(url);
          const r = await saveFn({ data: { companyId, imageUrl: url, thumbnailBase64: b64 } });
          ok++; setUrlsDone((n) => n + 1); setProductsUpdated((n) => n + (r.updated ?? 0));
          if (expected !== undefined && r.orphan) log("URL sem produtos associados: falha mantida.");
          if (expected !== undefined && r.confirmed) {
            try {
              const rr = await resolveFailFn({ data: { companyId, imageUrl: url, expectedToken: expected } });
              if (rr.removed > 0) log("Falha resolvida (validada no servidor).");
              else if (rr.state === "orphan") log("URL sem produtos associados: falha mantida.");
              else log("Falha mantida: o servidor não confirmou a miniatura ou há tentativa mais recente.");
            } catch (re) { log(`Erro ao resolver falha (mantida): ${re instanceof Error ? re.message.slice(0, 200) : "erro desconhecido"}`); }
          }
        } catch (e) { bad++; await recordFailure(url, e); }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    log(`Lote: ${ok} ok, ${bad} falha(s)`);
    await Promise.all([loadStats(), loadFailures()]);
  }

  async function run(opts: { fresh?: boolean; retry?: boolean; maxBatches: number }) {
    if (!companyId || runningRef.current) return;
    const exec = async () => {
      runningRef.current = true; pauseRef.current = false; setRunning(true);
      if (opts.fresh) cursorRef.current = null;
      log(opts.retry ? "Reprocessando falhas" : opts.maxBatches === 1 ? "Piloto iniciado (1 lote de até 20 URLs)" : opts.fresh ? "Processamento em massa iniciado" : "Processamento retomado");
      try {
        let retryQueue = opts.retry ? (await loadFailures()).map((f) => f.image_url) : [];
        for (let b = 0; b < opts.maxBatches && !pauseRef.current; b++) {
          let urls: string[] = [];
          if (opts.retry) {
            urls = retryQueue.slice(0, 20); retryQueue = retryQueue.slice(20);
          } else {
            let exhausted = false;
            while (!urls.length && !exhausted) {
              const r = await listFn({ data: { companyId, afterId: cursorRef.current, limit: 20 } });
              cursorRef.current = r.cursor; urls = r.urls; exhausted = r.exhausted;
            }
          }
          if (!urls.length) { log("Nada pendente a partir daqui."); break; }
          await processBatch(urls);
        }
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Falha no processamento.");
        log(`Erro: ${e instanceof Error ? e.message : "desconhecido"}`);
      } finally {
        runningRef.current = false; setRunning(false);
        log(pauseRef.current ? "Pausado" : "Finalizado");
      }
    };
    // Bloqueio entre abas do MESMO navegador (Web Locks). Não cobre outros dispositivos.
    if (typeof navigator !== "undefined" && navigator.locks) {
      await navigator.locks.request(`thumbs:${companyId}`, { ifAvailable: true }, async (lock) => {
        if (!lock) { toast.error("Já existe um processamento desta empresa em outra aba deste navegador."); return; }
        await exec();
      });
    } else {
      await exec();
    }
  }

  const productsPct = stats && stats.productsWithImage ? (stats.productsWithThumb / stats.productsWithImage) * 100 : 0;
  let pct = Math.floor(productsPct * 10) / 10;
  if (stats && (stats.pendingProducts > 0 || stats.pendingUrls > 0) && pct >= 100) pct = 99.9;
  const fmt = (n: number | undefined) => (n === undefined ? "—" : n.toLocaleString("pt-BR"));
  const cell = (label: string, value: string) => (
    <div className="rounded-lg border border-border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-lg font-semibold tabular-nums">{value}</p></div>
  );

  return (
    <div className="space-y-4 rounded-xl border border-border bg-background p-4">
      <p className="text-sm text-muted-foreground">Empresa: <strong className="text-foreground">{companyName}</strong>. Gera miniaturas WebP (até 320px) para imagens do bucket product-images. As imagens originais nunca são alteradas.</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {cell("Produtos com imagem original", fmt(stats?.productsWithImage))}
        {cell("URLs originais únicas", fmt(stats?.uniqueUrls))}
        {cell("URLs únicas com miniatura", fmt(stats?.uniqueWithThumb))}
        {cell("Produtos com miniatura", fmt(stats?.productsWithThumb))}
        {cell("URLs únicas pendentes", fmt(stats?.pendingUrls))}
        {cell("Produtos pendentes", fmt(stats?.pendingProducts))}
        {cell("URLs processadas (sessão)", fmt(urlsDone))}
        {cell("Produtos atualizados (sessão)", fmt(productsUpdated))}
        {cell("Falhas (sessão)", fmt(sessionFails))}
      </div>
      <div>
        <div className="mb-1 flex justify-between text-xs text-muted-foreground"><span>Progresso (produtos com miniatura)</span><span>{pct.toFixed(1).replace(".", ",")}%</span></div>
        <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} /></div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={running} onClick={() => run({ fresh: true, maxBatches: 1 })}>Piloto (1 lote, até 20 URLs únicas)</Button>
        <Button type="button" disabled={running} onClick={() => setConfirm("start")}>Iniciar</Button>
        <Button type="button" variant="outline" disabled={!running} onClick={() => { pauseRef.current = true; }}>Pausar</Button>
        <Button type="button" variant="outline" disabled={running} onClick={() => setConfirm("resume")}>Retomar</Button>
        <Button type="button" variant="outline" disabled={running || failures.length === 0} onClick={() => run({ retry: true, maxBatches: 100000 })}>Reprocessar falhas ({failures.length})</Button>
        <Button type="button" variant="ghost" disabled={running} onClick={() => void loadStats()}>Atualizar totais</Button>
        <Button type="button" variant="ghost" onClick={() => void loadFailures()}>Atualizar falhas</Button>
      </div>
      <p className="text-xs text-muted-foreground">Nada é processado ao abrir esta tela. O bloqueio contra execução simultânea vale entre abas deste navegador; não há bloqueio entre dispositivos diferentes (a gravação é protegida contra duplicidade e sobrescrita).</p>
      {failures.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold">Falhas registradas da empresa ({failures.length})</h3>
          <ul className="mt-1 max-h-56 overflow-auto rounded-md bg-destructive/5 p-2 text-xs text-destructive">
            {failures.slice(0, 100).map((f) => (
              <li key={f.image_url} className="break-all py-1">
                [{KIND_LABEL[f.kind] ?? f.kind}] {f.message ?? ""}<br />
                1ª: {new Date(f.created_at).toLocaleString("pt-BR")} · Última: {new Date(f.last_attempt_at).toLocaleString("pt-BR")} · Tentativas: {f.attempts}<br />
                {f.image_url}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <h3 className="text-sm font-semibold">Histórico da sessão</h3>
        <ul className="mt-1 max-h-40 overflow-auto text-xs text-muted-foreground">
          {history.length === 0 ? <li>Nenhuma execução ainda.</li> : history.map((h, i) => <li key={i}>{h}</li>)}
        </ul>
      </div>
      <Dialog open={confirm !== null} onOpenChange={(o) => { if (!o) setConfirm(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirmar processamento em massa</DialogTitle>
            <DialogDescription>
              {confirm === "start"
                ? "Iniciar percorre TODOS os produtos pendentes desta empresa desde o começo, em lotes de 20 URLs únicas, até terminar ou você pausar."
                : "Retomar continua do ponto atual desta sessão, em lotes de 20 URLs únicas, até terminar ou você pausar."}
              {" "}Isso gera muitos downloads de imagens originais. Para testar, use o Piloto (apenas 1 lote de até 20 URLs únicas).
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>Cancelar</Button>
            <Button onClick={() => { const m = confirm; setConfirm(null); void run({ fresh: m === "start", maxBatches: 100000 }); }}>Confirmar e processar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
