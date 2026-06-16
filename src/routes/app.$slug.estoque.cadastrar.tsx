import { createFileRoute, useParams } from "@tanstack/react-router";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import {
  Plus, Upload, ImagePlus, X, Loader2, FileSpreadsheet, ChevronRight, ChevronLeft, Check, Search, BellRing, Package,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Link } from "@tanstack/react-router";

export const Route = createFileRoute("/app/$slug/estoque/cadastrar")({
  head: () => ({ meta: [{ title: "Estoque — Uvendedor" }] }),
  component: ProductsPage,
});

type Product = {
  id: string;
  company_id: string;
  name: string;
  sku: string;
  brand: string | null;
  category: string | null;
  description: string | null;
  price: number;
  stock: number | null;
  image_url: string | null;
};

type Conversion = { id?: string; brand: string; equivalent_sku: string };

const MAX_IMG_DIM = 800;

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Imagem inválida"));
      img.onload = () => {
        const s = Math.min(1, MAX_IMG_DIM / Math.max(img.width, img.height));
        const w = Math.round(img.width * s);
        const h = Math.round(img.height * s);
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        const ctx = c.getContext("2d");
        if (!ctx) return reject(new Error("Canvas indisponível"));
        ctx.drawImage(img, 0, 0, w, h);
        const mime = file.type === "image/png" ? "image/png" : "image/jpeg";
        resolve(c.toDataURL(mime, 0.85));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

function ProductsPage() {
  const { slug } = useParams({ from: "/app/$slug/estoque/" });
  const { currentCompanyId, isOwner } = useAuth();
  const [openForm, setOpenForm] = useState(false);
  const [stats, setStats] = useState<{ total: number; out: number; low: number; value: number } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!currentCompanyId) return;
    let cancel = false;
    (async () => {
      const { data, error } = await supabase
        .from("products")
        .select("price, stock")
        .eq("company_id", currentCompanyId);
      if (cancel || error) return;
      const rows = data ?? [];
      const total = rows.length;
      const out = rows.filter((r) => (r.stock ?? 0) <= 0).length;
      const low = rows.filter((r) => (r.stock ?? 0) > 0 && (r.stock ?? 0) <= 5).length;
      const value = rows.reduce((s, r) => s + Number(r.price ?? 0) * Number(r.stock ?? 0), 0);
      setStats({ total, out, low, value });
    })();
    return () => { cancel = true; };
  }, [currentCompanyId, reloadKey]);

  const fmtBRL = (v: number) =>
    v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

  const kpis = [
    { label: "Produtos cadastrados", value: stats?.total ?? "—", tone: "text-foreground" },
    { label: "Sem estoque", value: stats?.out ?? "—", tone: "text-destructive" },
    { label: "Estoque baixo (≤5)", value: stats?.low ?? "—", tone: "text-amber-600" },
    { label: "Valor em estoque", value: stats ? fmtBRL(stats.value) : "—", tone: "text-emerald-600" },
  ];

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 sm:flex sm:flex-wrap sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold tracking-tight">Estoque</h1>
          <p className="text-sm text-muted-foreground">Visão geral do seu inventário.</p>
        </div>
        {isOwner && (
          <Button onClick={() => setOpenForm(true)} size="sm" className="shrink-0 gap-2 sm:size-default">
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">Cadastrar Produto</span>
            <span className="sm:hidden">Novo</span>
          </Button>
        )}
      </header>

      <section className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-xl border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">{k.label}</p>
            <p className={`mt-1 text-2xl font-semibold tracking-tight ${k.tone}`}>{k.value}</p>
          </div>
        ))}
      </section>

      <section className="mt-6">
        <Link
          to="/app/$slug/estoque/demandas"
          params={{ slug }}
          className="flex items-start gap-3 rounded-xl border border-border bg-background p-4 text-left transition hover:border-primary/50 hover:bg-accent/40"
        >
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <BellRing className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="font-medium">Demandas</p>
            <p className="text-xs text-muted-foreground">Pedidos "Avise-me" para priorizar compras e avisar clientes.</p>
          </div>
        </Link>
      </section>

      <ProductFormDialog
        open={openForm}
        onOpenChange={setOpenForm}
        companyId={currentCompanyId}
        product={null}
        onSaved={() => { setOpenForm(false); setReloadKey((k) => k + 1); toast.success("Pronto!"); }}
      />
    </div>
  );
}

/* ----------------------------- FORM DIALOG ----------------------------- */

function ProductFormDialog({
  open, onOpenChange, companyId, product, onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  companyId: string | null;
  product: Product | null;
  onSaved: () => void;
}) {
  const isEdit = !!product;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Editar produto" : "Novo Produto"}</DialogTitle>
          <DialogDescription>
            {isEdit ? "Atualize os dados do produto." : "Cadastre manualmente ou importe uma planilha."}
          </DialogDescription>
        </DialogHeader>

        {isEdit ? (
          <ManualForm companyId={companyId} product={product} onSaved={onSaved} />
        ) : (
          <Tabs defaultValue="manual" className="mt-2">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="manual">Cadastro manual</TabsTrigger>
              <TabsTrigger value="import">Importar XLSX</TabsTrigger>
            </TabsList>
            <TabsContent value="manual" className="mt-4">
              <ManualForm companyId={companyId} product={null} onSaved={onSaved} />
            </TabsContent>
            <TabsContent value="import" className="mt-4">
              <ImportFlow companyId={companyId} onSaved={onSaved} />
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------ MANUAL FORM ----------------------------- */

function ManualForm({
  companyId, product, onSaved,
}: {
  companyId: string | null;
  product: Product | null;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({
    name: product?.name ?? "",
    sku: product?.sku ?? "",
    brand: product?.brand ?? "",
    category: product?.category ?? "",
    description: product?.description ?? "",
    price: product?.price?.toString() ?? "",
    stock: product?.stock?.toString() ?? "",
    image_url: product?.image_url ?? "",
  });
  const [conversions, setConversions] = useState<Conversion[]>([]);

  useEffect(() => {
    if (!product) { setConversions([]); return; }
    supabase.from("product_conversions")
      .select("id, brand, equivalent_sku")
      .eq("company_id", product.company_id)
      .eq("original_sku", product.sku)
      .then(({ data }) => setConversions((data as Conversion[]) ?? []));
  }, [product]);

  const upd = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const onPickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast.error("Selecione uma imagem.");
    setUploading(true);
    try {
      const url = await fileToDataUrl(file);
      setForm((f) => ({ ...f, image_url: url }));
    } catch (err: any) {
      toast.error(err?.message ?? "Falha ao processar imagem.");
    } finally {
      setUploading(false);
    }
  };

  const addConversion = () => setConversions((c) => [...c, { brand: "", equivalent_sku: "" }]);
  const updConv = (i: number, k: keyof Conversion, v: string) =>
    setConversions((c) => c.map((x, idx) => idx === i ? { ...x, [k]: v } : x));
  const rmConv = (i: number) => setConversions((c) => c.filter((_, idx) => idx !== i));

  const submit = async () => {
    if (!companyId) return;
    if (!form.name.trim() || !form.sku.trim() || !form.price) {
      return toast.error("Nome, SKU e preço são obrigatórios.");
    }
    setBusy(true);
    const payload = {
      company_id: companyId,
      name: form.name.trim(),
      sku: form.sku.trim(),
      brand: form.brand.trim() || null,
      category: form.category.trim() || null,
      description: form.description.trim() || null,
      price: Number(form.price.replace(",", ".")) || 0,
      stock: form.stock ? parseInt(form.stock) : null,
      image_url: form.image_url || null,
    };

    let savedSku = payload.sku;
    if (product) {
      const { error } = await supabase.from("products").update(payload).eq("id", product.id);
      if (error) { setBusy(false); return toast.error(error.message); }
    } else {
      const { data, error } = await supabase.from("products").insert(payload).select("sku").single();
      if (error) { setBusy(false); return toast.error(error.message); }
      savedSku = data!.sku;
    }

    // sync conversions: simple strategy — replace all for this SKU
    await supabase.from("product_conversions")
      .delete()
      .eq("company_id", companyId)
      .eq("original_sku", savedSku);
    const validConv = conversions
      .map((c) => ({ brand: c.brand.trim(), equivalent_sku: c.equivalent_sku.trim() }))
      .filter((c) => c.brand && c.equivalent_sku);
    if (validConv.length) {
      await supabase.from("product_conversions").insert(
        validConv.map((c) => ({ company_id: companyId, original_sku: savedSku, ...c })),
      );
    }

    toast.success(product ? "Produto atualizado" : "Produto cadastrado");
    setBusy(false);
    onSaved();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col items-start gap-4 sm:flex-row">
        <div className="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-muted">
          {form.image_url ? (
            <img src={form.image_url} alt="Produto" className="h-full w-full object-cover" />
          ) : (
            <ImagePlus className="h-6 w-6 text-muted-foreground" />
          )}
        </div>
        <div className="flex w-full flex-row flex-wrap gap-2 sm:w-auto sm:flex-col">
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPickImage} />
          <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
            <Upload className="mr-2 h-4 w-4" /> {uploading ? "Processando..." : "Enviar imagem"}
          </Button>
          {form.image_url && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setForm((f) => ({ ...f, image_url: "" }))}>
              <X className="mr-2 h-4 w-4" /> Remover
            </Button>
          )}
        </div>
      </div>


      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Label>Nome *</Label>
          <Input value={form.name} onChange={upd("name")} />
        </div>
        <div>
          <Label>SKU *</Label>
          <Input value={form.sku} onChange={upd("sku")} />
        </div>
        <div>
          <Label>Preço (R$) *</Label>
          <Input value={form.price} onChange={upd("price")} inputMode="decimal" placeholder="0,00" />
        </div>
        <div>
          <Label>Marca</Label>
          <Input value={form.brand} onChange={upd("brand")} />
        </div>
        <div>
          <Label>Categoria</Label>
          <Input value={form.category} onChange={upd("category")} />
        </div>
        <div>
          <Label>Estoque</Label>
          <Input value={form.stock} onChange={upd("stock")} inputMode="numeric" />
        </div>
        <div className="sm:col-span-2">
          <Label>Descrição</Label>
          <Textarea value={form.description} onChange={upd("description")} rows={2} />
        </div>
      </div>

      <div className="rounded-xl border border-border p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium">Conversões / Referências</p>
            <p className="text-xs text-muted-foreground">SKU equivalente em outras marcas / fornecedores.</p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={addConversion}>
            <Plus className="mr-1 h-3.5 w-3.5" /> Adicionar
          </Button>
        </div>
        {conversions.length > 0 && (
          <div className="mt-3 space-y-2">
            {conversions.map((c, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                <Input className="col-span-2 sm:col-span-1" placeholder="Marca / fornecedor" value={c.brand} onChange={(e) => updConv(i, "brand", e.target.value)} />
                <Input placeholder="SKU equivalente" value={c.equivalent_sku} onChange={(e) => updConv(i, "equivalent_sku", e.target.value)} />
                <Button type="button" variant="ghost" size="icon" onClick={() => rmConv(i)} aria-label="Remover">
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button onClick={submit} disabled={busy} className="w-full sm:w-auto">
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
          Salvar
        </Button>
      </div>

    </div>
  );
}

/* ------------------------------- IMPORT FLOW ----------------------------- */

type TargetKey = "name" | "sku" | "price" | "brand" | "category" | "stock" | "description" | "image_url";
type TargetField = { key: TargetKey; label: string; required?: boolean };
const TARGET_FIELDS: TargetField[] = [
  { key: "name", label: "Nome *", required: true },
  { key: "sku", label: "SKU *", required: true },
  { key: "price", label: "Preço *", required: true },
  { key: "brand", label: "Marca" },
  { key: "category", label: "Categoria" },
  { key: "stock", label: "Estoque" },
  { key: "description", label: "Descrição" },
  { key: "image_url", label: "URL da imagem" },
];

function guessMap(headers: string[]): Record<TargetKey, string> {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const map = {} as Record<TargetKey, string>;
  const aliases: Record<TargetKey, string[]> = {
    name: ["nome", "produto", "descricao", "name", "title"],
    sku: ["sku", "codigo", "cod", "referencia", "ref", "code"],
    price: ["preco", "valor", "price", "precovenda"],
    brand: ["marca", "brand", "fabricante"],
    category: ["categoria", "category", "grupo"],
    stock: ["estoque", "qtd", "quantidade", "stock"],
    description: ["descricaolonga", "obs", "observacao", "description", "detalhes"],
    image_url: ["imagem", "foto", "image", "imageurl", "url"],
  };
  for (const f of TARGET_FIELDS) {
    const found = headers.find((h) => aliases[f.key].includes(norm(h)));
    if (found) map[f.key] = found;
    else map[f.key] = "__none__";
  }
  return map;
}

type ImportReport = {
  created: number;
  updated: number;
  errors: { sku: string; name: string; reason: string }[];
  dupInFile: number;
  invalidRows: number;
  total: number;
};

function ImportFlow({ companyId, onSaved }: { companyId: string | null; onSaved: () => void }) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [rows, setRows] = useState<Record<string, any>[]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Record<TargetKey, string>>({} as any);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [doneCount, setDoneCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [etaSec, setEtaSec] = useState<number | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const quickRef = useRef<HTMLInputElement>(null);

  const readFile = async (file: File): Promise<{ json: Record<string, any>[]; hs: string[] } | null> => {
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const json = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: "" });
      if (json.length === 0) { toast.error("Planilha vazia."); return null; }
      return { json, hs: Object.keys(json[0]) };
    } catch (err: any) {
      toast.error(err?.message ?? "Falha ao ler XLSX.");
      return null;
    }
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const res = await readFile(file);
    if (!res) return;
    setHeaders(res.hs);
    setRows(res.json);
    setMapping(guessMap(res.hs));
    setStep(2);
  };

  const onQuickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !companyId) return;
    const res = await readFile(file);
    if (!res) return;
    const map = guessMap(res.hs);
    const missing = TARGET_FIELDS.filter(f => f.required && map[f.key] === "__none__");
    if (missing.length > 0) {
      toast.message("Importação rápida indisponível", {
        description: `Não identificamos: ${missing.map(m => m.label.replace(" *","")).join(", ")}. Use o assistente de mapeamento.`,
      });
      setHeaders(res.hs);
      setRows(res.json);
      setMapping(map);
      setStep(2);
      return;
    }
    setHeaders(res.hs);
    setRows(res.json);
    setMapping(map);
    await runImport(res.json, map);
  };

  const parsedPreview = useMemo(() => {
    return rows.slice(0, 5).map((r) => buildPayload(r, mapping));
  }, [rows, mapping]);

  const runImport = async (
    inputRows: Record<string, any>[],
    map: Record<TargetKey, string>,
  ) => {
    if (!companyId) return;
    for (const f of TARGET_FIELDS) {
      if (f.required && (!map[f.key] || map[f.key] === "__none__")) {
        return toast.error(`Mapeie a coluna para "${f.label}".`);
      }
    }

    setBusy(true);
    setStep(3);
    setProgress(0);
    setDoneCount(0);
    setTotalCount(0);
    setEtaSec(null);
    const t0 = Date.now();
    setStartedAt(t0);

    const built = inputRows.map((r) => buildPayload(r, map));
    const valid = built.filter((p) => p.name && p.sku);
    const invalidRows = built.length - valid.length;
    const withCompany = valid.map((p) => ({ ...p, company_id: companyId }));

    const bySku = new Map<string, typeof withCompany[number]>();
    for (const p of withCompany) bySku.set(p.sku, p);
    const payloads = Array.from(bySku.values());
    const dupInFile = withCompany.length - payloads.length;

    // Fetch existing (sku + image_url) to know what's update vs insert,
    // and to preserve image when planilha não trouxer imagem.
    const existingMap = new Map<string, { image_url: string | null }>();
    const skus = payloads.map((p) => p.sku);
    const Q = 200;
    for (let i = 0; i < skus.length; i += Q) {
      const slice = skus.slice(i, i + Q);
      const { data, error } = await supabase
        .from("products").select("sku,image_url")
        .eq("company_id", companyId).in("sku", slice);
      if (error) {
        setBusy(false);
        setReport({ created: 0, updated: 0, errors: [{ sku: "-", name: "-", reason: error.message }], dupInFile, invalidRows, total: payloads.length });
        setStep(4);
        return;
      }
      for (const r of data ?? []) existingMap.set(r.sku, { image_url: r.image_url });
    }

    // Preservar imagem existente quando a planilha não trouxer image_url.
    const prepared = payloads.map((p) => {
      const ex = existingMap.get(p.sku);
      const out: any = { ...p };
      if (!out.image_url) {
        if (ex?.image_url) delete out.image_url;
        else out.image_url = null;
      }
      return out;
    });
    const insertCount = prepared.filter((p) => !existingMap.has(p.sku)).length;
    const updateCount = prepared.length - insertCount;

    let created = 0;
    let updated = 0;
    const errors: ImportReport["errors"] = [];
    const total = prepared.length;
    setTotalCount(total);
    let done = 0;

    // Bulk upsert em lotes grandes com paralelismo — performático para 20k–100k+ linhas.
    const chunk = 1000;
    const CONCURRENCY = 4;
    const batches: (typeof prepared)[] = [];
    for (let i = 0; i < prepared.length; i += chunk) batches.push(prepared.slice(i, i + chunk));

    let cursor = 0;
    const runWorker = async () => {
      while (cursor < batches.length) {
        const idx = cursor++;
        const slice = batches[idx];
        const { error } = await supabase
          .from("products")
          .upsert(slice, { onConflict: "company_id,sku" });
        if (error) {
          for (const p of slice) errors.push({ sku: p.sku, name: p.name, reason: error.message });
        }
        done += slice.length;
        setDoneCount(done);
        setProgress(total ? Math.round((done / total) * 100) : 100);
        const elapsed = (Date.now() - t0) / 1000;
        if (done > 0 && done < total) {
          const rate = done / elapsed;
          setEtaSec(Math.max(1, Math.round((total - done) / rate)));
        } else {
          setEtaSec(0);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, batches.length) }, runWorker));

    const okCount = total - errors.length;
    if (okCount >= total) { created = insertCount; updated = updateCount; }
    else {
      const ratio = total ? okCount / total : 0;
      created = Math.round(insertCount * ratio);
      updated = okCount - created;
    }

    setBusy(false);
    setReport({ created, updated, errors, dupInFile, invalidRows, total });
    setStep(4);
    if (errors.length === 0) toast.success(`${created + updated} produto(s) processado(s).`);
    else toast.warning(`${created + updated} ok · ${errors.length} com erro.`);
    onSaved();
  };

  const reset = () => {
    setStep(1); setRows([]); setHeaders([]); setMapping({} as any);
    setReport(null); setProgress(0);
    setDoneCount(0); setTotalCount(0); setStartedAt(null); setEtaSec(null);
  };

  const downloadErrorsCsv = () => {
    if (!report || report.errors.length === 0) return;
    const esc = (v: string) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = ["sku,nome,motivo", ...report.errors.map((e) => `${esc(e.sku)},${esc(e.name)},${esc(e.reason)}`)];
    const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `importacao-erros-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  };

  if (step === 1) {
    return (
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="group flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-primary/40 bg-primary/5 p-6 text-center transition hover:border-primary hover:bg-primary/10">
            <input ref={quickRef} type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={onQuickFile} />
            <Upload className="mb-2 h-7 w-7 text-primary" />
            <p className="text-sm font-semibold">Importação rápida</p>
            <p className="mt-1 text-xs text-muted-foreground">Detecta colunas automaticamente e processa em 1 clique.</p>
          </label>
          <label className="group flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-border p-6 text-center transition hover:border-foreground/40 hover:bg-muted/40">
            <input type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={onFile} />
            <FileSpreadsheet className="mb-2 h-7 w-7 text-muted-foreground" />
            <p className="text-sm font-semibold">Mapear colunas</p>
            <p className="mt-1 text-xs text-muted-foreground">Revise o mapeamento e a pré-visualização antes de importar.</p>
          </label>
        </div>
        <div className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">
          <p className="font-medium text-foreground">Como funciona a mesclagem por SKU</p>
          <p className="mt-1">SKUs existentes são <b>atualizados</b> (nome, preço, estoque, marca, etc. são sobrescritos pelos valores novos). A imagem do produto só é alterada se a planilha trouxer uma nova URL — caso contrário, a imagem cadastrada é preservada.</p>
        </div>
      </div>
    );
  }

  if (step === 2) {
    return (
      <div className="space-y-5">
        <div>
          <p className="text-sm font-medium">Mapear colunas</p>
          <p className="text-xs text-muted-foreground">
            {rows.length} linhas detectadas. Combine os campos do produto com as colunas da sua planilha.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {TARGET_FIELDS.map((f) => (
            <div key={f.key}>
              <Label>{f.label}</Label>
              <Select
                value={mapping[f.key] ?? "__none__"}
                onValueChange={(v) => setMapping((m) => ({ ...m, [f.key]: v }))}
              >
                <SelectTrigger><SelectValue placeholder="Selecione a coluna" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">— não importar —</SelectItem>
                  {headers.map((h) => <SelectItem key={h} value={h}>{h}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-border">
          <div className="border-b border-border px-4 py-2 text-xs font-medium text-muted-foreground">Pré-visualização (5 primeiras linhas)</div>
          <div className="max-h-64 overflow-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/50">
                <tr>
                  {TARGET_FIELDS.map((f) => <th key={f.key} className="px-3 py-2 text-left font-medium">{f.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {parsedPreview.map((r: Record<string, any>, i: number) => (
                  <tr key={i} className="border-t border-border">
                    {TARGET_FIELDS.map((f) => (
                      <td key={f.key} className="px-3 py-2 align-top">
                        {String((r as any)[f.key] ?? "") || <span className="text-muted-foreground">—</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:justify-between">
          <Button variant="ghost" onClick={reset}>
            <ChevronLeft className="mr-2 h-4 w-4" /> Voltar
          </Button>
          <Button onClick={() => runImport(rows, mapping)} disabled={busy}>
            Importar {rows.length} linha(s) <ChevronRight className="ml-2 h-4 w-4" />
          </Button>
        </div>
      </div>
    );
  }

  if (step === 3) {
    const fmt = (s: number | null) => {
      if (s == null) return "calculando…";
      if (s <= 0) return "concluindo…";
      if (s < 60) return `${s}s`;
      const m = Math.floor(s / 60); const ss = s % 60;
      if (m < 60) return `${m}m ${ss}s`;
      const h = Math.floor(m / 60); return `${h}h ${m % 60}m`;
    };
    const elapsed = startedAt ? Math.round((Date.now() - startedAt) / 1000) : 0;
    const rate = elapsed > 0 ? Math.round(doneCount / elapsed) : 0;
    return (
      <div className="space-y-3 p-6 text-center">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" />
        <p className="text-sm font-medium">Importando produtos... {progress}%</p>
        <div className="mx-auto h-2 w-72 overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-primary transition-all" style={{ width: `${progress}%` }} />
        </div>
        <div className="mx-auto grid max-w-sm grid-cols-3 gap-2 pt-2 text-xs">
          <div className="rounded-md bg-muted/50 p-2">
            <div className="text-muted-foreground">Processados</div>
            <div className="font-semibold text-foreground">{doneCount.toLocaleString("pt-BR")} / {totalCount.toLocaleString("pt-BR")}</div>
          </div>
          <div className="rounded-md bg-muted/50 p-2">
            <div className="text-muted-foreground">Velocidade</div>
            <div className="font-semibold text-foreground">{rate.toLocaleString("pt-BR")}/s</div>
          </div>
          <div className="rounded-md bg-muted/50 p-2">
            <div className="text-muted-foreground">Tempo restante</div>
            <div className="font-semibold text-foreground">{fmt(etaSec)}</div>
          </div>
        </div>
        <p className="pt-1 text-[11px] text-muted-foreground">Mantenha esta aba aberta até a conclusão.</p>
      </div>
    );
  }

  // step 4 — relatório
  const r = report!;
  const okCount = r.created + r.updated;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Badge variant={r.errors.length ? "secondary" : "default"}>
          {r.errors.length ? "Concluído com avisos" : "Concluído"}
        </Badge>
        <span className="text-xs text-muted-foreground">{okCount} de {r.total} processado(s)</span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg border border-border p-3">
          <p className="text-xs text-muted-foreground">Criados</p>
          <p className="text-lg font-semibold text-emerald-600">{r.created}</p>
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="text-xs text-muted-foreground">Atualizados</p>
          <p className="text-lg font-semibold text-sky-600">{r.updated}</p>
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="text-xs text-muted-foreground">Duplicados na planilha</p>
          <p className="text-lg font-semibold">{r.dupInFile}</p>
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="text-xs text-muted-foreground">Linhas inválidas</p>
          <p className="text-lg font-semibold">{r.invalidRows}</p>
        </div>
      </div>

      {r.errors.length > 0 && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5">
          <div className="border-b border-destructive/30 px-4 py-2 text-xs font-medium text-destructive">
            {r.errors.length} erro(s)
          </div>
          <div className="max-h-56 overflow-auto">
            <table className="w-full text-xs">
              <thead className="bg-destructive/10 text-destructive">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">SKU</th>
                  <th className="px-3 py-2 text-left font-medium">Nome</th>
                  <th className="px-3 py-2 text-left font-medium">Motivo</th>
                </tr>
              </thead>
              <tbody>
                {r.errors.slice(0, 200).map((e, i) => (
                  <tr key={i} className="border-t border-destructive/20">
                    <td className="px-3 py-2 font-mono">{e.sku}</td>
                    <td className="px-3 py-2">{e.name}</td>
                    <td className="px-3 py-2 text-destructive/80">{e.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="flex flex-col-reverse justify-end gap-2 sm:flex-row">
        {r.errors.length > 0 && (
          <Button variant="secondary" onClick={downloadErrorsCsv}>
            Baixar erros (CSV)
          </Button>
        )}
        <Button variant="outline" onClick={reset}>Importar outra planilha</Button>
      </div>
    </div>
  );
}

function buildPayload(row: Record<string, any>, mapping: Record<TargetKey, string>) {
  const get = (k: TargetKey) => {
    const col = mapping[k];
    if (!col || col === "__none__") return undefined;
    const v = row[col];
    return v === "" || v === undefined || v === null ? undefined : v;
  };
  const priceRaw = get("price");
  const stockRaw = get("stock");
  return {
    name: String(get("name") ?? "").trim(),
    sku: String(get("sku") ?? "").trim(),
    brand: get("brand") != null ? String(get("brand")).trim() : null,
    category: get("category") != null ? String(get("category")).trim() : null,
    description: get("description") != null ? String(get("description")).trim() : null,
    price: priceRaw != null ? Number(String(priceRaw).replace(/[^\d,.-]/g, "").replace(",", ".")) || 0 : 0,
    stock: stockRaw != null ? parseInt(String(stockRaw).replace(/\D/g, "")) || 0 : null,
    image_url: get("image_url") != null ? String(get("image_url")).trim() : null,
  };
}
