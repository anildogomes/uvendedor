import { createFileRoute, Navigate, useParams } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import {
  Plus, Pencil, Trash2, Upload, ImagePlus, X, Package, Loader2, FileSpreadsheet, ChevronRight, ChevronLeft, Check,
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

export const Route = createFileRoute("/app/$slug/products")({
  head: () => ({ meta: [{ title: "Produtos — Uvendedor" }] }),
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
  const { slug } = useParams({ from: "/app/$slug/products" });
  const { currentCompanyId, isOwner } = useAuth();
  const [items, setItems] = useState<Product[] | null>(null);
  const [openForm, setOpenForm] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [query, setQuery] = useState("");

  if (!isOwner) return <Navigate to="/app/$slug/dashboard" params={{ slug }} replace />;

  const load = async () => {
    if (!currentCompanyId) return;
    const { data } = await supabase
      .from("products")
      .select("*")
      .eq("company_id", currentCompanyId)
      .order("created_at", { ascending: false });
    setItems((data as Product[]) ?? []);
  };

  useEffect(() => { load(); }, [currentCompanyId]);

  const filtered = useMemo(() => {
    if (!items) return null;
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((p) =>
      [p.name, p.sku, p.brand, p.category].some((v) => v?.toLowerCase().includes(q)),
    );
  }, [items, query]);

  const onDelete = async (p: Product) => {
    if (!confirm(`Excluir "${p.name}"?`)) return;
    const { error } = await supabase.from("products").delete().eq("id", p.id);
    if (error) return toast.error(error.message);
    toast.success("Produto excluído");
    load();
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-6 py-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Produtos</h1>
          <p className="text-sm text-muted-foreground">Cadastre manualmente ou importe uma planilha XLSX.</p>
        </div>
        <Button onClick={() => { setEditing(null); setOpenForm(true); }} className="gap-2">
          <Plus className="h-4 w-4" /> Novo Produto
        </Button>
      </div>

      <div className="mt-6">
        <Input
          placeholder="Buscar por nome, SKU, marca..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="max-w-md"
        />
      </div>

      <div className="mt-6 overflow-hidden rounded-2xl border border-border bg-background">
        {items === null ? (
          <div className="p-12 text-center text-sm text-muted-foreground">
            <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" /> Carregando...
          </div>
        ) : filtered && filtered.length > 0 ? (
          <ul className="divide-y divide-border">
            {filtered.map((p) => (
              <li key={p.id} className="flex items-center gap-4 px-5 py-4">
                <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted">
                  {p.image_url ? (
                    <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                  ) : (
                    <Package className="h-5 w-5 text-muted-foreground" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{p.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {p.sku}{p.brand ? ` · ${p.brand}` : ""}{p.category ? ` · ${p.category}` : ""}
                  </p>
                </div>
                <div className="hidden text-right sm:block">
                  <p className="text-sm font-semibold">
                    {new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(p.price))}
                  </p>
                  <p className="text-[11px] text-muted-foreground">{p.stock ?? 0} em estoque</p>
                </div>
                <Button variant="ghost" size="icon" onClick={() => { setEditing(p); setOpenForm(true); }} aria-label="Editar">
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" onClick={() => onDelete(p)} aria-label="Excluir">
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="p-12 text-center">
            <Package className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">Nenhum produto ainda. Clique em "Novo Produto" para começar.</p>
          </div>
        )}
      </div>

      <ProductFormDialog
        open={openForm}
        onOpenChange={setOpenForm}
        companyId={currentCompanyId}
        product={editing}
        onSaved={() => { setOpenForm(false); load(); }}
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

function ImportFlow({ companyId, onSaved }: { companyId: string | null; onSaved: () => void }) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [rows, setRows] = useState<Record<string, any>[]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Record<TargetKey, string>>({} as any);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const json = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: "" });
      if (json.length === 0) return toast.error("Planilha vazia.");
      const hs = Object.keys(json[0]);
      setHeaders(hs);
      setRows(json);
      setMapping(guessMap(hs));
      setStep(2);
    } catch (err: any) {
      toast.error(err?.message ?? "Falha ao ler XLSX.");
    }
  };

  const parsedPreview = useMemo(() => {
    return rows.slice(0, 5).map((r) => buildPayload(r, mapping));
  }, [rows, mapping]);

  const startImport = async () => {
    if (!companyId) return;
    for (const f of TARGET_FIELDS) {
      if (f.required && (!mapping[f.key] || mapping[f.key] === "__none__")) {
        return toast.error(`Mapeie a coluna para "${f.label}".`);
      }
    }
    setBusy(true);
    setStep(3);
    const payloads = rows
      .map((r) => buildPayload(r, mapping))
      .filter((p) => p.name && p.sku)
      .map((p) => ({ ...p, company_id: companyId }));

    const chunk = 200;
    let done = 0;
    let errors = 0;
    for (let i = 0; i < payloads.length; i += chunk) {
      const slice = payloads.slice(i, i + chunk);
      const { error } = await supabase.from("products").upsert(slice, { onConflict: "company_id,sku" } as any);
      if (error) {
        // fallback: insert ignoring duplicates one-by-one if upsert constraint not present
        const { error: insErr } = await supabase.from("products").insert(slice);
        if (insErr) errors += slice.length;
      }
      done += slice.length;
      setProgress(Math.round((done / payloads.length) * 100));
    }
    setBusy(false);
    if (errors > 0) toast.warning(`${done - errors} importados, ${errors} com erro.`);
    else toast.success(`${done} produtos importados.`);
    onSaved();
  };

  if (step === 1) {
    return (
      <div className="rounded-xl border border-dashed border-border p-8 text-center">
        <FileSpreadsheet className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
        <p className="mb-1 text-sm font-medium">Selecione um arquivo .xlsx</p>
        <p className="mb-4 text-xs text-muted-foreground">
          Sem limite de colunas ou linhas. Você escolhe o que importar no próximo passo.
        </p>
        <label className="inline-flex">
          <input type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={onFile} />
          <span className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">
            <Upload className="h-4 w-4" /> Escolher arquivo
          </span>
        </label>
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
                {parsedPreview.map((r, i) => (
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

        <div className="flex justify-between">
          <Button variant="ghost" onClick={() => setStep(1)}>
            <ChevronLeft className="mr-2 h-4 w-4" /> Voltar
          </Button>
          <Button onClick={startImport} disabled={busy}>
            Importar {rows.length} produtos <ChevronRight className="ml-2 h-4 w-4" />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 p-6 text-center">
      <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" />
      <p className="text-sm">Importando produtos... {progress}%</p>
      <div className="mx-auto h-1.5 w-64 overflow-hidden rounded-full bg-muted">
        <div className="h-full bg-primary transition-all" style={{ width: `${progress}%` }} />
      </div>
      {!busy && (
        <Badge variant="secondary" className="mt-3">Concluído</Badge>
      )}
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
