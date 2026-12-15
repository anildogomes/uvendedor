import { dedupeByIdentity, productIdentityKey, identityLabel } from "@/lib/import-identity";
import { createFileRoute, useParams, useNavigate, Link } from "@tanstack/react-router";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Plus, Upload, ImagePlus, X, Loader2, FileSpreadsheet, ChevronRight, ChevronLeft, Check, ArrowLeft,
  UploadCloud, FileDown, Sparkles, ListChecks, Rocket, CheckCircle2, AlertTriangle, Trash2, PlusCircle, RefreshCw,
} from "lucide-react";

import { useAuth } from "@/hooks/use-auth";
import { PERMISSIONS, usePermission } from "@/hooks/use-permission";
import { AccessDenied } from "@/components/access-denied";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { createCatalogSnapshot } from "@/lib/catalog-snapshot.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Badge } from "@/components/ui/badge";
import { parseImportedInteger, parseImportedNumber } from "@/lib/import-values";

export const Route = createFileRoute("/app/$slug/produtos/cadastrar")({
  head: () => ({ meta: [{ title: "Cadastrar Produto — Uvendedor" }] }),
  component: CadastrarPage,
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
  cost_price: number | null;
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

function CadastrarPage() {
  const { slug } = useParams({ from: "/app/$slug/produtos/cadastrar" });
  const navigate = useNavigate();
  const { currentCompanyId, isOwner, loading: authLoading } = useAuth();
  const createPerm = usePermission(PERMISSIONS.CREATE_PRODUCTS);

  const onSaved = () => {
    toast.success("Pronto!");
    navigate({ to: "/app/$slug/produtos", params: { slug } });
  };

  if (authLoading || !createPerm.ready) {
    return <div className="p-6 text-sm text-muted-foreground">Carregando...</div>;
  }
  if (!isOwner && !createPerm.allowed) {
    return <AccessDenied description="Você não tem permissão para cadastrar novos produtos. Peça ao gestor para liberar em Usuários → Lista de Permissão." />;
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="mb-5 flex items-center gap-3 xl:hidden">
        <Link
          to="/app/$slug/produtos"
          params={{ slug }}
          aria-label="Voltar para Produtos"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#0a84ff] text-white shadow-[0_6px_16px_rgba(10,132,255,0.38)] ring-4 ring-[#0a84ff]/15 transition active:scale-90"
        >
          <ArrowLeft className="h-6 w-6 stroke-[2.6]" />
        </Link>
        <h1 className="text-[26px] font-bold leading-tight tracking-[-0.04em]">Novo produto</h1>
      </div>
      <header className="mb-5 hidden xl:block">
        <h1 className="text-2xl font-semibold tracking-tight">Cadastrar Produto</h1>
        <p className="text-sm text-muted-foreground">Cadastre manualmente ou importe uma planilha.</p>
      </header>

      <Tabs defaultValue="manual" className="mt-2">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="manual">Cadastro manual</TabsTrigger>
          <TabsTrigger value="import">Importar XLSX</TabsTrigger>
        </TabsList>
        <TabsContent value="manual" className="mt-4">
          <ManualForm companyId={currentCompanyId} product={null} onSaved={onSaved} />
        </TabsContent>
        <TabsContent value="import" className="mt-4">
          <ImportFlow companyId={currentCompanyId} onSaved={onSaved} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

/* ------------------------------ MANUAL FORM ----------------------------- */

const parseMoney = (v: string): number | null => {
  const s = v.trim();
  if (!s) return null;
  let n: number;
  if (s.includes(",")) {
    // vírgula é o decimal; pontos são milhares
    n = Number(s.replace(/\./g, "").replace(",", "."));
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    // só pontos em grupos de 3 → separador de milhares
    n = Number(s.replace(/\./g, ""));
  } else {
    // ponto como decimal (ex.: "123.52" vindo do banco)
    n = Number(s);
  }
  return isNaN(n) ? null : n;
};
const fmtMoney = (n: number) => n.toFixed(2).replace(".", ",");

/** Recalcula lucro/margem a partir de custo + venda. */
function deriveProfitMargin(cost: number | null, price: number | null) {
  if (cost == null || price == null) return { profit: "", margin: "" };
  const profit = price - cost;
  const margin = price > 0 ? (profit / price) * 100 : 0;
  return { profit: fmtMoney(profit), margin: fmtMoney(margin) };
}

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
  const [form, setForm] = useState(() => {
    const price = product?.price ?? null;
    const cost = product?.cost_price ?? null;
    const profit = price != null && cost != null ? price - cost : null;
    const margin = profit != null && price ? (profit / price) * 100 : null;
    return {
      name: product?.name ?? "",
      sku: product?.sku ?? "",
      brand: product?.brand ?? "",
      category: product?.category ?? "",
      description: product?.description ?? "",
      price: product?.price?.toString() ?? "",
      cost_price: product?.cost_price != null ? fmtMoney(Number(product.cost_price)) : "",
      profit: profit != null ? fmtMoney(profit) : "",
      margin: margin != null ? fmtMoney(margin) : "",
      stock: product?.stock?.toString() ?? "",
      image_url: product?.image_url ?? "",
    };
  });
  const [conversions, setConversions] = useState<Conversion[]>([]);

  useEffect(() => {
    if (!product) { setConversions([]); return; }
    supabase.from("product_conversions")
      .select("id, brand, equivalent_sku")
      .eq("company_id", product.company_id)
      .eq("original_sku", product.sku)
      .then(({ data, error }) => {
        if (error) {
          console.error("[produtos/cadastrar] falha ao carregar as conversões:", error.message);
          return;
        }
        setConversions((data as Conversion[]) ?? []);
      });
  }, [product]);

  const upd = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  // Campos financeiros com preenchimento automático cruzado:
  // custo/venda → lucro + margem; margem → venda + lucro; lucro → venda + margem.
  const updCost = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    setForm((f) => ({ ...f, cost_price: v, ...deriveProfitMargin(parseMoney(v), parseMoney(f.price)) }));
  };
  const updPrice = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    setForm((f) => ({ ...f, price: v, ...deriveProfitMargin(parseMoney(f.cost_price), parseMoney(v)) }));
  };
  const updMargin = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    setForm((f) => {
      const cost = parseMoney(f.cost_price);
      const m = parseMoney(v);
      if (cost == null || m == null || m >= 100) return { ...f, margin: v };
      const price = cost / (1 - m / 100);
      return { ...f, margin: v, price: fmtMoney(price), profit: fmtMoney(price - cost) };
    });
  };
  const updProfit = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    setForm((f) => {
      const cost = parseMoney(f.cost_price);
      const p = parseMoney(v);
      if (cost == null || p == null) return { ...f, profit: v };
      const price = cost + p;
      return { ...f, profit: v, price: fmtMoney(price), margin: fmtMoney(price > 0 ? (p / price) * 100 : 0) };
    });
  };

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
      price: parseMoney(form.price) ?? 0,
      cost_price: parseMoney(form.cost_price),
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
          <Label>Preço de venda (R$) *</Label>
          <Input value={form.price} onChange={updPrice} inputMode="decimal" placeholder="0,00" />
        </div>
        <div>
          <Label>Valor de compra (R$) <span className="text-muted-foreground">(opcional)</span></Label>
          <Input value={form.cost_price} onChange={updCost} inputMode="decimal" placeholder="0,00" />
        </div>
        <div>
          <Label>Lucro (R$)</Label>
          <Input value={form.profit} onChange={updProfit} inputMode="decimal" placeholder="0,00" />
        </div>
        <div>
          <Label>Margem (%)</Label>
          <Input value={form.margin} onChange={updMargin} inputMode="decimal" placeholder="0,00" />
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

type TargetKey = "name" | "sku" | "price" | "brand" | "internal_code" | "stock" | "cost_price";
type TargetField = { key: TargetKey; label: string; required?: boolean };
const TARGET_FIELDS: TargetField[] = [
  { key: "name", label: "Nome *", required: true },
  { key: "sku", label: "SKU *", required: true },
  { key: "price", label: "Preço *", required: true },
  { key: "brand", label: "Marca" },
  { key: "internal_code", label: "Outro código interno" },
  { key: "stock", label: "Estoque" },
  { key: "cost_price", label: "Valor de compra" },
];

function guessMap(headers: string[]): Record<TargetKey, string> {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const map = {} as Record<TargetKey, string>;
  const aliases: Record<TargetKey, string[]> = {
    name: ["nome", "produto", "name", "title"],
    sku: ["sku", "codigo", "cod", "referencia", "ref", "code"],
    price: ["preco", "valor", "price", "precovenda"],
    brand: ["marca", "brand", "fabricante"],
    internal_code: ["outrocodigointerno", "outrocodigo", "codigointerno", "codinterno", "internalcode"],
    stock: ["estoque", "qtd", "quantidade", "stock"],
    cost_price: ["custo", "valorcompra", "precocompra", "precocusto", "cost", "costprice"],
  };
  for (const f of TARGET_FIELDS) {
    const found = headers.find((h) => aliases[f.key].includes(norm(h)));
    if (found) map[f.key] = found;
    else map[f.key] = "__none__";
  }
  return map;
}


type ImportMode = "replace";

type ImportReport = {
  created: number;
  updated: number;
  deleted: number;
  deletedSkus: string[];
  errors: { sku: string; name: string; reason: string }[];
  dupInFile: number;
  invalidRows: number;
  total: number;
  mode: ImportMode;
  companyId: string | null;
};

const STEPS: { n: 1 | 2 | 3 | 4; label: string; icon: typeof UploadCloud }[] = [
  { n: 1, label: "Enviar", icon: UploadCloud },
  { n: 2, label: "Mapear", icon: ListChecks },
  { n: 3, label: "Importar", icon: Rocket },
  { n: 4, label: "Relatório", icon: CheckCircle2 },
];

function Stepper({ current }: { current: 1 | 2 | 3 | 4 }) {
  return (
    <ol className="mb-6 flex items-center gap-1 sm:gap-2">
      {STEPS.map((s, i) => {
        const active = s.n === current;
        const done = s.n < current;
        const Icon = s.icon;
        return (
          <li key={s.n} className="flex flex-1 items-center gap-1 sm:gap-2">
            <div
              className={
                "flex items-center gap-2 rounded-full px-2.5 py-1 text-xs font-medium transition sm:px-3 " +
                (active
                  ? "bg-primary text-primary-foreground"
                  : done
                    ? "bg-primary/10 text-primary"
                    : "bg-muted text-muted-foreground")
              }
            >
              {done ? <Check className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{s.label}</span>
              <span className="sm:hidden">{s.n}</span>
            </div>
            {i < STEPS.length - 1 && (
              <div className={"h-px flex-1 " + (done ? "bg-primary/50" : "bg-border")} />
            )}
          </li>
        );
      })}
    </ol>
  );
}

function downloadTemplate() {
  const headers = ["nome", "sku", "preco", "custo", "marca", "categoria", "estoque", "descricao", "imagem"];
  const sample = ["Camiseta Básica", "SKU-001", "49,90", "30,00", "MinhaMarca", "Vestuário", "10", "Algodão 100%", ""];
  const csv = headers.join(",") + "\n" + sample.join(",") + "\n";
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "modelo-importacao-produtos.csv";
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

function ImportFlow({ companyId, onSaved }: { companyId: string | null; onSaved: () => void }) {
  const snapshot = useServerFn(createCatalogSnapshot);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [fileName, setFileName] = useState<string>("");
  const [dragActive, setDragActive] = useState(false);
  const [rows, setRows] = useState<Record<string, any>[]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Record<TargetKey, string>>({} as any);
  const [autoDetected, setAutoDetected] = useState<Set<TargetKey>>(new Set());
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [doneCount, setDoneCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [etaSec, setEtaSec] = useState<number | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const mode: ImportMode = "replace";
  const [confirmData, setConfirmData] = useState<{
    insertCount: number;
    updateCount: number;
    deleteSkus: string[];
    dupInFile: number;
    invalidRows: number;
    validCount: number;
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);


  const readFile = async (file: File): Promise<{ json: Record<string, any>[]; hs: string[] } | null> => {
    try {
      const buf = await file.arrayBuffer();
      const XLSX = await import("xlsx");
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

  const processFile = async (file: File) => {
    if (!/\.(xlsx|xls|csv)$/i.test(file.name) && !file.type.includes("sheet") && !file.type.includes("csv")) {
      toast.error("Envie um arquivo .xlsx, .xls ou .csv");
      return;
    }
    const res = await readFile(file);
    if (!res) return;
    const map = guessMap(res.hs);
    const detected = new Set<TargetKey>();
    (Object.keys(map) as TargetKey[]).forEach((k) => { if (map[k] !== "__none__") detected.add(k); });
    setFileName(file.name);
    setHeaders(res.hs);
    setRows(res.json);
    setMapping(map);
    setAutoDetected(detected);
    setStep(2);
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) await processFile(file);
  };

  const onDrop = async (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await processFile(file);
  };



  const parsedPreview = useMemo(() => {
    return rows.slice(0, 5).map((r) => buildPayload(r, mapping));
  }, [rows, mapping]);

  const prepareConfirm = async (
    inputRows: Record<string, any>[],
    map: Record<TargetKey, string>,
  ) => {
    if (!companyId) return;
    for (const f of TARGET_FIELDS) {
      if (f.required && (!map[f.key] || map[f.key] === "__none__")) {
        return toast.error(`Mapeie a coluna para "${f.label}".`);
      }
    }
    setConfirmLoading(true);
    try {
      const built = inputRows.map((r) => buildPayload(r, map));
      const valid = built.filter((p) => p.name && p.sku);
      const invalidRows = built.length - valid.length;
      const payloads = dedupeByIdentity(valid);
      const dupInFile = valid.length - payloads.length;
      const importedSet = new Set(payloads.map(productIdentityKey));

      const existingKeys = new Map<string, string>();
      const PAGE = 1000;
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from("products").select("id,sku,brand,internal_code")
          .eq("company_id", companyId).order("id").range(from, from + PAGE - 1);
        if (error) { toast.error(error.message); return; }
        const batch = data ?? [];
        for (const r of batch) existingKeys.set(productIdentityKey(r), identityLabel(r));
        if (batch.length < PAGE) break;
      }
      const updateCount = payloads.filter((p) => existingKeys.has(productIdentityKey(p))).length;
      const insertCount = payloads.length - updateCount;
      const deleteSkus: string[] = [];
      for (const [k, label] of existingKeys) if (!importedSet.has(k)) deleteSkus.push(label);

      setConfirmData({
        insertCount, updateCount, deleteSkus, dupInFile, invalidRows,
        validCount: payloads.length,
      });
    } finally {
      setConfirmLoading(false);
    }
  };

  const runImport = async (
    inputRows: Record<string, any>[],
    map: Record<TargetKey, string>,
    modeArg: ImportMode = mode,
  ) => {
    if (!companyId) return;
    for (const f of TARGET_FIELDS) {
      if (f.required && (!map[f.key] || map[f.key] === "__none__")) {
        return toast.error(`Mapeie a coluna para "${f.label}".`);
      }
    }

    setConfirmData(null);
    setBusy(true);
    setStep(3);
    setProgress(0);
    setDoneCount(0);
    setTotalCount(0);
    setEtaSec(null);
    const t0 = Date.now();
    setStartedAt(t0);

    // Snapshot automático do catálogo atual antes de qualquer alteração.
    // Falha aqui não bloqueia a importação — apenas registra no console.
    try {
      const snap = await snapshot({
        data: { company_id: companyId, source: "import" },
      });
      toast.info(`Snapshot salvo (${snap.product_count} produto(s)) — recuperável nas Configurações.`);
    } catch (err) {
      console.warn("Falha ao gerar snapshot pré-importação:", err);
    }



    const built = inputRows.map((r) => buildPayload(r, map));
    const valid = built.filter((p) => p.name && p.sku);
    const invalidRows = built.length - valid.length;
    const withCompany = valid.map((p) => ({ ...p, company_id: companyId }));

    const payloads = dedupeByIdentity(withCompany);
    const dupInFile = withCompany.length - payloads.length;

    // Chave = referência + marca + outro código interno → id do produto existente.
    const existingMap = new Map<string, string>();
    const skus = Array.from(new Set(payloads.map((p) => p.sku)));
    const Q = 200;
    for (let i = 0; i < skus.length; i += Q) {
      const slice = skus.slice(i, i + Q);
      const { data, error } = await supabase
        .from("products").select("id,sku,brand,internal_code")
        .eq("company_id", companyId).in("sku", slice);
      if (error) {
        setBusy(false);
        setReport({
          created: 0, updated: 0, deleted: 0, deletedSkus: [],
          errors: [{ sku: "-", name: "-", reason: error.message }],
          dupInFile, invalidRows, total: payloads.length, mode: modeArg, companyId,
        });
        setStep(4);
        return;
      }
      for (const r of data ?? []) existingMap.set(productIdentityKey(r), r.id);
    }

    // Nunca mexer em image_url: novos entram sem imagem (null) e existentes preservam a foto atual.
    const prepared = payloads.map((p) => {
      const out = { ...p };
      if (p.stock != null) out.stock = p.stock > 0 ? p.stock : 0;
      return out;
    });

    const insertCount = prepared.filter((p) => !existingMap.has(productIdentityKey(p))).length;
    const updateCount = prepared.length - insertCount;

    let created = 0;
    let updated = 0;
    let deleted = 0;
    let deletedSkus: string[] = [];
    const errors: ImportReport["errors"] = [];
    const total = prepared.length;
    setTotalCount(total);
    let done = 0;

    const chunk = 1000;
    const CONCURRENCY = 4;
    const insertRows = prepared.filter((p) => !existingMap.has(productIdentityKey(p)));
    const updateRows = prepared.filter((p) => existingMap.has(productIdentityKey(p)));
    const jobs: Array<() => Promise<void>> = [];
    for (let i = 0; i < insertRows.length; i += chunk) {
      const slice = insertRows.slice(i, i + chunk);
      jobs.push(async () => {
        const { error } = await supabase.from("products").insert(slice);
        if (error) {
          for (const p of slice) errors.push({ sku: p.sku, name: p.name, reason: error.message });
        }
        done += slice.length;
      });
    }
    for (let i = 0; i < updateRows.length; i += chunk) {
      const slice = updateRows.slice(i, i + chunk);
      jobs.push(async () => {
        const rowsToUpsert = slice.map((row) => ({ ...row, company_id: companyId }));
        const { error } = await supabase
          .from("products")
          .upsert(rowsToUpsert, {
            onConflict: "company_id,sku,brand,internal_code",
          });
        if (error) {
          for (const row of slice) {
            errors.push({ sku: row.sku, name: row.name, reason: error.message });
          }
        }
        done += slice.length;
      });
    }

    let cursor = 0;
    const runWorker = async () => {
      while (cursor < jobs.length) {
        const idx = cursor++;
        await jobs[idx]();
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
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, runWorker));

    // Deleta SKUs ausentes apenas no modo "replace".
    if (modeArg === "replace") {
      const importedKeys = new Set(prepared.map(productIdentityKey));
      const absent: { id: string; label: string }[] = [];
      const PAGE = 1000;
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from("products").select("id,sku,brand,internal_code")
          .eq("company_id", companyId).order("id").range(from, from + PAGE - 1);
        if (error) break;
        const batch = data ?? [];
        for (const r of batch) if (!importedKeys.has(productIdentityKey(r))) absent.push({ id: r.id, label: identityLabel(r) });
        if (batch.length < PAGE) break;
      }
      const toDelete = absent.map((a) => a.id);
      deletedSkus = absent.map((a) => a.label);
      for (let i = 0; i < toDelete.length; i += Q) {
        const slice = toDelete.slice(i, i + Q);
        const { error } = await supabase
          .from("products").delete()
          .eq("company_id", companyId).in("id", slice);
        if (error) {
          errors.push({ sku: "-", name: "-", reason: `Erro ao excluir SKUs ausentes: ${error.message}` });
          break;
        }
        deleted += slice.length;
      }
    }

    const okCount = total - errors.length;
    if (okCount >= total) { created = insertCount; updated = updateCount; }
    else {
      const ratio = total ? okCount / total : 0;
      created = Math.round(insertCount * ratio);
      updated = okCount - created;
    }

    setBusy(false);
    setReport({
      created, updated, deleted, deletedSkus,
      errors, dupInFile, invalidRows, total,
      mode: modeArg, companyId,
    });
    setStep(4);
    if (errors.length === 0) toast.success(`${created + updated} processado(s) · ${deleted} excluído(s).`);
    else toast.warning(`${created + updated} ok · ${deleted} excluído(s) · ${errors.length} com erro.`);
    if (errors.length === 0) onSaved();
  };


  const reset = () => {
    setStep(1); setRows([]); setHeaders([]); setMapping({} as any);
    setReport(null); setProgress(0); setFileName(""); setAutoDetected(new Set());
    setDoneCount(0); setTotalCount(0); setStartedAt(null); setEtaSec(null);
  };


  const downloadFullReport = () => {
    if (!report) return;
    const esc = (v: string) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines: string[] = [];
    lines.push("secao,campo,valor");
    lines.push(`resumo,empresa,${esc(report.companyId ?? "-")}`);
    lines.push(`resumo,modo,${esc(report.mode === "replace" ? "substituir (apaga ausentes)" : "apenas atualizar")}`);
    lines.push(`resumo,total_linhas,${report.total}`);
    lines.push(`resumo,criados,${report.created}`);
    lines.push(`resumo,atualizados,${report.updated}`);
    lines.push(`resumo,excluidos,${report.deleted}`);
    lines.push(`resumo,duplicados_planilha,${report.dupInFile}`);
    lines.push(`resumo,linhas_invalidas,${report.invalidRows}`);
    lines.push(`resumo,erros,${report.errors.length}`);
    lines.push("");
    lines.push("excluidos_sku");
    for (const s of report.deletedSkus) lines.push(esc(s));
    lines.push("");
    lines.push("erros_sku,erros_nome,erros_motivo");
    for (const e of report.errors) lines.push(`${esc(e.sku)},${esc(e.name)},${esc(e.reason)}`);
    const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `importacao-relatorio-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  };


  if (step === 1) {
    return (
      <div className="space-y-4">
        <Stepper current={1} />
        <label
          onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
          onDragLeave={() => setDragActive(false)}
          onDrop={onDrop}
          className={
            "group relative flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-10 text-center transition " +
            (dragActive
              ? "border-primary bg-primary/5"
              : "border-border hover:border-primary/50 hover:bg-muted/40")
          }
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={onFile}
          />
          <div className={"mb-3 grid h-14 w-14 place-items-center rounded-full transition " + (dragActive ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary")}>
            <UploadCloud className="h-7 w-7" />
          </div>
          <p className="text-base font-semibold">
            {dragActive ? "Solte o arquivo aqui" : "Arraste e solte sua planilha"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            ou <span className="font-medium text-primary underline underline-offset-2">clique para selecionar</span> · .xlsx, .xls ou .csv
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5"><Sparkles className="h-3 w-3" /> Detecta colunas automaticamente</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5"><RefreshCw className="h-3 w-3" /> Atualiza existentes + cria novos</span>
          </div>
        </label>

        <div className="flex flex-col items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 p-4 sm:flex-row">
          <div className="text-center sm:text-left">
            <p className="text-sm font-medium">Primeira vez importando?</p>
            <p className="text-xs text-muted-foreground">Baixe nosso modelo com as colunas prontas.</p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={downloadTemplate}>
            <FileDown className="mr-2 h-4 w-4" /> Baixar modelo (CSV)
          </Button>
        </div>
      </div>
    );
  }


  if (step === 2) {
    const missingRequired = TARGET_FIELDS.filter(f => f.required && (mapping[f.key] === "__none__" || !mapping[f.key]));
    const sampleFor = (col: string) => {
      if (!col || col === "__none__") return "";
      for (const r of rows) {
        const v = r[col];
        if (v !== "" && v != null) return String(v).slice(0, 40);
      }
      return "";
    };
    return (
      <div className="space-y-5">
        <Stepper current={2} />
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 shrink-0 text-primary" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{fileName || "planilha.xlsx"}</p>
              <p className="text-xs text-muted-foreground">
                {rows.length.toLocaleString("pt-BR")} linhas · {headers.length} colunas · {autoDetected.size}/{TARGET_FIELDS.length} campos detectados
              </p>
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={reset}>
            <RefreshCw className="mr-2 h-3.5 w-3.5" /> Trocar arquivo
          </Button>
        </div>

        <div>
          <p className="text-sm font-medium">Mapear colunas</p>
          <p className="text-xs text-muted-foreground">
            Combine os campos do produto com as colunas da planilha. Sugestões automáticas estão marcadas.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {TARGET_FIELDS.map((f) => {
            const val = mapping[f.key] ?? "__none__";
            const auto = autoDetected.has(f.key) && val !== "__none__";
            const missing = f.required && val === "__none__";
            const sample = sampleFor(val);
            return (
              <div key={f.key}>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <Label className={missing ? "text-destructive" : ""}>{f.label}</Label>
                  {auto && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600">
                      <Sparkles className="h-2.5 w-2.5" /> auto
                    </span>
                  )}
                  {missing && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-1.5 py-0.5 text-[10px] font-medium text-destructive">
                      <AlertTriangle className="h-2.5 w-2.5" /> obrigatório
                    </span>
                  )}
                </div>
                <Select
                  value={val}
                  onValueChange={(v) => setMapping((m) => ({ ...m, [f.key]: v }))}
                >
                  <SelectTrigger className={missing ? "border-destructive/50" : ""}>
                    <SelectValue placeholder="Selecione a coluna" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">— não importar —</SelectItem>
                    {headers.map((h) => <SelectItem key={h} value={h}>{h}</SelectItem>)}
                  </SelectContent>
                </Select>
                {sample && (
                  <p className="mt-1 truncate text-[11px] text-muted-foreground">
                    Exemplo: <span className="font-mono text-foreground/70">{sample}</span>
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {missingRequired.length > 0 && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Mapeie os campos obrigatórios: <strong>{missingRequired.map(m => m.label.replace(" *","")).join(", ")}</strong>.
            </span>
          </div>
        )}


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

        <div className="rounded-xl border border-border bg-muted/30 p-4">
          <p className="text-sm font-medium">Como a importação vai funcionar</p>
          <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground">
            <li className="flex gap-2">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>Produtos com SKU novo serão <strong className="text-foreground">criados</strong>.</span>
            </li>
            <li className="flex gap-2">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>Produtos com SKU existente serão <strong className="text-foreground">atualizados</strong> (preço, estoque, marca, etc.). Estoque 0 ou negativo vira <strong className="text-foreground">Esgotado</strong>.</span>
            </li>
            <li className="flex gap-2">
              <Trash2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
              <span>Produtos que <strong className="text-foreground">não aparecem na planilha</strong> serão <strong className="text-destructive">excluídos</strong> do CRM e da loja virtual.</span>
            </li>
            <li className="flex gap-2">
              <ImagePlus className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span>As <strong className="text-foreground">imagens dos produtos nunca são alteradas</strong> pela importação.</span>
            </li>
          </ul>
        </div>





        <div className="flex flex-col gap-2 sm:flex-row sm:justify-between">
          <Button variant="ghost" onClick={reset}>
            <ChevronLeft className="mr-2 h-4 w-4" /> Voltar
          </Button>
          <Button onClick={() => prepareConfirm(rows, mapping)} disabled={busy || confirmLoading}>
            {confirmLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Revisar e confirmar <ChevronRight className="ml-2 h-4 w-4" />
          </Button>
        </div>

        <Dialog open={!!confirmData} onOpenChange={(o) => { if (!o) { setConfirmData(null); setDeleteConfirmText(""); } }}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Confirmar importação</DialogTitle>
              <DialogDescription>
                Revise o impacto no banco, CRM e loja virtual antes de executar.
              </DialogDescription>
            </DialogHeader>
            {confirmData && (() => {
              const deleteCount = confirmData.deleteSkus.length;
              const existingTotal = confirmData.updateCount + deleteCount;
              const deletePct = existingTotal > 0 ? (deleteCount / existingTotal) * 100 : 0;
              const highRisk = deleteCount >= 50 || deletePct >= 20;
              const requiresTyping = deleteCount > 0;
              const typedOk = deleteConfirmText.trim().toUpperCase() === "EXCLUIR";
              const canConfirm = !requiresTyping || typedOk;
              return (
                <>
                  <div className="space-y-3">
                    <div className="grid grid-cols-3 gap-2 text-center text-xs">
                      <div className="rounded-lg border border-border p-2">
                        <div className="text-muted-foreground">Novos</div>
                        <div className="text-lg font-semibold text-emerald-600">{confirmData.insertCount}</div>
                      </div>
                      <div className="rounded-lg border border-border p-2">
                        <div className="text-muted-foreground">Atualizados</div>
                        <div className="text-lg font-semibold text-sky-600">{confirmData.updateCount}</div>
                      </div>
                      <div className="rounded-lg border border-border p-2">
                        <div className="text-muted-foreground">A excluir</div>
                        <div className={`text-lg font-semibold ${deleteCount > 0 ? "text-destructive" : "text-muted-foreground"}`}>
                          {deleteCount}
                        </div>
                      </div>
                    </div>
                    {(confirmData.dupInFile > 0 || confirmData.invalidRows > 0) && (
                      <p className="text-xs text-muted-foreground">
                        {confirmData.dupInFile} duplicado(s) na planilha · {confirmData.invalidRows} linha(s) inválida(s).
                      </p>
                    )}
                    {highRisk && (
                      <div className="rounded-lg border border-destructive bg-destructive/10 p-3 text-xs text-destructive">
                        <strong>Atenção — exclusão em massa.</strong> Você está prestes a apagar{" "}
                        <strong>{deleteCount}</strong> produto(s) ({deletePct.toFixed(0)}% do catálogo existente).
                        Verifique se a planilha está completa antes de continuar.
                      </div>
                    )}
                    {deleteCount > 0 && (
                      <div className="rounded-lg border border-destructive/30 bg-destructive/5">
                        <div className="border-b border-destructive/30 px-3 py-1.5 text-xs font-medium text-destructive">
                          Prévia dos SKUs que serão excluídos ({deleteCount})
                        </div>
                        <div className="max-h-48 overflow-auto p-2 font-mono text-[11px]">
                          {confirmData.deleteSkus.slice(0, 200).map((s) => (
                            <div key={s} className="truncate">{s}</div>
                          ))}
                          {deleteCount > 200 && (
                            <div className="pt-1 text-muted-foreground">…e mais {deleteCount - 200}.</div>
                          )}
                        </div>
                      </div>
                    )}
                    {deleteCount === 0 && (
                      <p className="text-xs text-muted-foreground">Nenhum SKU será excluído — todos os itens do banco estão na planilha.</p>
                    )}
                    {requiresTyping && (
                      <div className="space-y-1.5">
                        <Label htmlFor="delete-confirm" className="text-xs">
                          Para confirmar a exclusão, digite <strong className="font-mono">EXCLUIR</strong> abaixo:
                        </Label>
                        <Input
                          id="delete-confirm"
                          value={deleteConfirmText}
                          onChange={(e) => setDeleteConfirmText(e.target.value)}
                          placeholder="EXCLUIR"
                          autoComplete="off"
                          className="font-mono"
                        />
                      </div>
                    )}
                  </div>
                  <DialogFooter className="gap-2 sm:gap-2">
                    <Button variant="outline" onClick={() => { setConfirmData(null); setDeleteConfirmText(""); }}>Cancelar</Button>
                    <Button
                      variant={deleteCount > 0 ? "destructive" : "default"}
                      disabled={!canConfirm}
                      onClick={() => { runImport(rows, mapping, mode); setDeleteConfirmText(""); }}
                    >
                      Confirmar e importar
                    </Button>
                  </DialogFooter>
                </>
              );
            })()}
          </DialogContent>
        </Dialog>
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
      <div>
        <Stepper current={3} />
        <div className="space-y-3 rounded-2xl border border-border p-8 text-center">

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
      </div>
    );

  }

  // step 4 — relatório
  const r = report!;
  const okCount = r.created + r.updated;
  return (
    <div className="space-y-4">
      <Stepper current={4} />
      <div className="flex flex-wrap items-center gap-2">

        <Badge variant={r.errors.length ? "secondary" : "default"}>
          {r.errors.length ? "Concluído com avisos" : "Concluído"}
        </Badge>
        <Badge variant="outline">
          {r.mode === "replace" ? "Modo: substituir" : "Modo: apenas atualizar"}
        </Badge>
        <span className="text-xs text-muted-foreground">{okCount} de {r.total} processado(s)</span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <div className="rounded-lg border border-border p-3">
          <p className="text-xs text-muted-foreground">Criados</p>
          <p className="text-lg font-semibold text-emerald-600">{r.created}</p>
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="text-xs text-muted-foreground">Atualizados</p>
          <p className="text-lg font-semibold text-sky-600">{r.updated}</p>
        </div>
        <div className="rounded-lg border border-border p-3">
          <p className="text-xs text-muted-foreground">Excluídos</p>
          <p className="text-lg font-semibold text-destructive">{r.deleted}</p>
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
        <Button variant="secondary" onClick={downloadFullReport}>
          Baixar relatório (CSV)
        </Button>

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
  const costRaw = get("cost_price");
  // Custo só entra no payload quando mapeado e preenchido: undefined é omitido
  // na serialização, então updates sem coluna de custo preservam o valor atual.
  const costPrice = costRaw != null ? parseImportedNumber(costRaw) : undefined;
  return {
    name: String(get("name") ?? "").trim(),
    sku: String(get("sku") ?? "").trim(),
    brand: get("brand") != null && String(get("brand")).trim() ? String(get("brand")).trim() : null,
    internal_code: get("internal_code") != null ? String(get("internal_code")).trim() : "",
    price: priceRaw != null ? parseImportedNumber(priceRaw) ?? 0 : 0,
    stock: stockRaw != null ? Math.max(0, parseImportedInteger(stockRaw) ?? 0) : null,
    ...(costPrice !== undefined ? { cost_price: costPrice } : {}),
  };
}
