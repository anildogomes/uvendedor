import { createFileRoute, Link, useParams, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, useCallback } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Package, Image as ImageIcon, Plus, Trash2, Lock, Upload, Pencil, Save, X, History, EyeOff, Eye, Store, FolderPlus, Check } from "lucide-react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { usePermission, PERMISSIONS } from "@/hooks/use-permission";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchProductCosts } from "@/lib/product-costs";
import { toast } from "sonner";
import { ImageCropDialog } from "@/components/image-crop-dialog";
import { uploadProductImage, removeProductImage } from "@/lib/product-image.functions";
import { PRODUCT_IMAGE_ACCEPT, readImageDataUrl, validateProductImage } from "@/lib/product-image-processing";
import { brl as brlNumberFormat } from "@/lib/format";

const productSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome").max(120, "Nome muito longo"),
  sku: z.string().trim().min(1, "Informe o SKU").max(60, "SKU muito longo")
    .regex(/^[A-Za-z0-9._\-/]+$/, "SKU: use letras, números, . _ - /"),
  internal_code: z.string().trim().max(60, "Cód. muito longo").optional(),
  brand: z.string().trim().max(80, "Marca muito longa").optional(),
  category: z.string().trim().max(80, "Categoria muito longa").optional(),
  price: z.number().finite("Preço inválido").min(0, "Preço não pode ser negativo"),
  cost_price: z.number().finite("Valor de compra inválido").min(0, "Valor de compra não pode ser negativo").nullable(),
  stock: z.number().int("Estoque deve ser inteiro").min(0, "Estoque não pode ser negativo").nullable(),
});

interface AuditEntry {
  id: string;
  field: string;
  old_value: string | null;
  new_value: string | null;
  created_at: string;
  user_id: string | null;
  user_name?: string;
}

const FIELD_LABEL: Record<string, string> = {
  name: "Nome", sku: "SKU", internal_code: "Cód.", brand: "Marca", category: "Categoria", price: "Preço", cost_price: "Valor de compra", stock: "Estoque",
};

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

export const Route = createFileRoute("/app/$slug/produtos/$productId")({
  head: () => ({ meta: [
    { title: "Detalhes do produto — Uvendedor" },
    { name: "description", content: "Consulte e atualize informações e imagens dos produtos no CRM uVendedor." },
    { property: "og:title", content: "Detalhes do produto — Uvendedor" },
    { property: "og:description", content: "Informações e imagens dos produtos no CRM uVendedor." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: ProductDetailPage,
});

interface Product {
  id: string;
  name: string;
  sku: string | null;
  internal_code?: string | null;
  brand: string | null;
  category: string | null;
  price: number | string;
  cost_price?: number | string | null;
  stock: number | null;
  image_url: string | null;
  company_id: string;
  hidden?: boolean | null;
}

interface Conversion {
  id: string;
  brand: string | null;
  equivalent_sku: string;
  original_sku: string;
}

const brl = brlNumberFormat;

function ProductDetailPage() {
  const { slug, productId } = useParams({ from: "/app/$slug/produtos/$productId" });
  const navigate = useNavigate();
  const { currentCompanyId, isOwner } = useAuth();
  const { allowed: canAddImage } = usePermission(PERMISSIONS.ADD_PRODUCT_IMAGES);
  const { allowed: canManageSku } = usePermission(PERMISSIONS.MANAGE_SKU_CONVERSIONS);
  const { allowed: canEditProducts } = usePermission(PERMISSIONS.EDIT_PRODUCTS);

  const [product, setProduct] = useState<Product | null>(null);
  const [conversions, setConversions] = useState<Conversion[]>([]);
  const [newBrand, setNewBrand] = useState("");
  const [newSku, setNewSku] = useState("");
  const [loading, setLoading] = useState(true);
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadFn = useServerFn(uploadProductImage);
  const removeFn = useServerFn(removeProductImage);
  const [removing, setRemoving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<{ name: string; sku: string; internal_code: string; brand: string; category: string; price: string; cost_price: string; profit: string; margin: string; stock: string }>({
    name: "", sku: "", internal_code: "", brand: "", category: "", price: "", cost_price: "", profit: "", margin: "", stock: "",
  });

  const canEdit = isOwner || canEditProducts;
  const canChangeImage = canEdit || canAddImage;

  const startEdit = () => {
    if (!product) return;
    const price = Number(product.price ?? 0);
    const cost = product.cost_price != null ? Number(product.cost_price) : null;
    const profit = cost != null ? price - cost : null;
    const margin = profit != null && price > 0 ? (profit / price) * 100 : null;
    setForm({
      name: product.name ?? "",
      sku: product.sku ?? "",
      internal_code: product.internal_code ?? "",
      brand: product.brand ?? "",
      category: product.category ?? "",
      price: String(product.price ?? ""),
      cost_price: product.cost_price == null ? "" : fmtMoney(Number(product.cost_price)),
      profit: profit != null ? fmtMoney(profit) : "",
      margin: margin != null ? fmtMoney(margin) : "",
      stock: product.stock == null ? "" : String(product.stock),
    });
    setEditing(true);
  };

  // Preenchimento automático cruzado: custo/venda → lucro + margem; margem → venda + lucro; lucro → venda + margem.
  const updCost = (v: string) =>
    setForm((f) => {
      const cost = parseMoney(v), price = parseMoney(f.price);
      const profit = cost != null && price != null ? price - cost : null;
      return { ...f, cost_price: v, profit: profit != null ? fmtMoney(profit) : "", margin: profit != null && price ? fmtMoney((profit / price) * 100) : "" };
    });
  const updPrice = (v: string) =>
    setForm((f) => {
      const cost = parseMoney(f.cost_price), price = parseMoney(v);
      const profit = cost != null && price != null ? price - cost : null;
      return { ...f, price: v, profit: profit != null ? fmtMoney(profit) : "", margin: profit != null && price ? fmtMoney((profit / price) * 100) : "" };
    });
  const updMargin = (v: string) =>
    setForm((f) => {
      const cost = parseMoney(f.cost_price), m = parseMoney(v);
      if (cost == null || m == null || m >= 100) return { ...f, margin: v };
      const price = cost / (1 - m / 100);
      return { ...f, margin: v, price: fmtMoney(price), profit: fmtMoney(price - cost) };
    });
  const updProfit = (v: string) =>
    setForm((f) => {
      const cost = parseMoney(f.cost_price), p = parseMoney(v);
      if (cost == null || p == null) return { ...f, profit: v };
      const price = cost + p;
      return { ...f, profit: v, price: fmtMoney(price), margin: fmtMoney(price > 0 ? (p / price) * 100 : 0) };
    });

  const [history, setHistory] = useState<AuditEntry[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);

  const [storefrontSections, setStorefrontSections] = useState<Array<{ id: string; title: string; product_ids: string[]; position?: number | null }>>([]);
  const [storeDialogOpen, setStoreDialogOpen] = useState(false);
  const [selectedSections, setSelectedSections] = useState<Set<string>>(new Set());
  const [newSectionName, setNewSectionName] = useState("");
  const [creatingSection, setCreatingSection] = useState(false);
  const [addingToStore, setAddingToStore] = useState(false);

  const loadStorefrontSections = useCallback(async () => {
    if (!currentCompanyId) return;
    const { data } = await supabase
      .from("storefront_sections")
      .select("id, title, product_ids")
      .eq("company_id", currentCompanyId)
      .order("position", { ascending: true });
    const sections = (data as any[]) ?? [];
    setStorefrontSections(sections);
    // marcar secoes que ja contem este produto
    const active = new Set<string>();
    sections.forEach((s) => { if (s.product_ids?.includes(productId)) active.add(s.id); });
    setSelectedSections(active);
  }, [currentCompanyId, productId]);

  const openStoreDialog = () => { setStoreDialogOpen(true); loadStorefrontSections(); };

  const toggleSection = (sectionId: string) => {
    setSelectedSections((prev) => {
      const next = new Set(prev);
      if (next.has(sectionId)) next.delete(sectionId); else next.add(sectionId);
      return next;
    });
  };

  const handleAddToStorefront = async () => {
    if (!currentCompanyId || !product) return;
    setAddingToStore(true);
    try {
      for (const section of storefrontSections) {
        const wasActive = section.product_ids?.includes(productId) ?? false;
        const shouldBeActive = selectedSections.has(section.id);
        if (wasActive === shouldBeActive) continue;
        const newIds = shouldBeActive
          ? [...(section.product_ids ?? []), productId]
          : (section.product_ids ?? []).filter((id: string) => id !== productId);
        await supabase
          .from("storefront_sections")
          .update({ product_ids: newIds })
          .eq("id", section.id)
          .eq("company_id", currentCompanyId);
      }
      toast.success("Produto atualizado na loja virtual.");
      setStoreDialogOpen(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setAddingToStore(false);
    }
  };

  const handleCreateSection = async () => {
    if (!currentCompanyId || !newSectionName.trim()) return;
    setCreatingSection(true);
    try {
      const maxPos = storefrontSections.reduce((m, s) => Math.max(m, s.position ?? 0), 0);
      const { data, error } = await supabase
        .from("storefront_sections")
        .insert({ company_id: currentCompanyId, title: newSectionName.trim(), product_ids: selectedSections.has("new") ? [productId] : [], position: maxPos + 1 })
        .select("id, title, product_ids")
        .single();
      if (error) throw error;
      setStorefrontSections((prev) => [...prev, data as any]);
      if (selectedSections.has("new")) setSelectedSections((prev) => { const n = new Set(prev); n.delete("new"); n.add(data.id); return n; });
      setNewSectionName("");
      toast.success("Secao criada.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCreatingSection(false);
    }
  };

  const loadHistory = async () => {
    if (!product) return;
    const { data } = await supabase
      .from("product_audit_log")
      .select("id, field, old_value, new_value, created_at, user_id")
      .eq("product_id", product.id)
      .order("created_at", { ascending: false })
      .limit(50);
    const entries = (data as AuditEntry[]) ?? [];
    const uids = Array.from(new Set(entries.map((e) => e.user_id).filter(Boolean) as string[]));
    if (uids.length) {
      const { data: profs } = await supabase.from("profiles").select("id, name, email").in("id", uids);
      const map = new Map<string, string>();
      (profs ?? []).forEach((p: { id: string; name: string | null; email: string | null }) =>
        map.set(p.id, p.name || p.email || "Usuário"),
      );
      entries.forEach((e) => { if (e.user_id) e.user_name = map.get(e.user_id) ?? "Usuário"; });
    }
    setHistory(entries);
  };

  const saveEdit = async () => {
    if (!product || !currentCompanyId) return;
    const priceNum = Number(String(form.price).replace(",", "."));
    const costNum = parseMoney(form.cost_price);
    const stockNum = form.stock === "" ? null : Number(form.stock);
    const parsed = productSchema.safeParse({
      name: form.name,
      sku: form.sku,
      internal_code: form.internal_code.trim() || undefined,
      brand: form.brand.trim() || undefined,
      category: form.category.trim() || undefined,
      price: priceNum,
      cost_price: costNum,
      stock: stockNum,
    });
    if (!parsed.success) {
      return toast.error(parsed.error.issues[0]?.message ?? "Dados inválidos");
    }
    const v = parsed.data;

    // SKU duplicado na empresa?
    if (v.sku !== (product.sku ?? "")) {
      const { data: dup } = await supabase
        .from("products")
        .select("id")
        .eq("company_id", currentCompanyId)
        .eq("sku", v.sku)
        .neq("id", product.id)
        .maybeSingle();
      if (dup) return toast.error("Já existe outro produto com este SKU.");
    }

    setSaving(true);
    const prevStock = Number(product.stock ?? 0);
    const before = {
      name: product.name ?? "", sku: product.sku ?? "", internal_code: product.internal_code ?? "",
      brand: product.brand ?? "", category: product.category ?? "",
      price: Number(product.price), cost_price: product.cost_price != null ? Number(product.cost_price) : null, stock: product.stock,
    };
    const after = {
      name: v.name, sku: v.sku, internal_code: v.internal_code ?? "",
      brand: v.brand ?? "", category: v.category ?? "",
      price: v.price, cost_price: v.cost_price, stock: v.stock,
    };

    const { data, error } = await supabase
      .from("products")
      .update({
        name: after.name,
        sku: after.sku,
        internal_code: after.internal_code,
        brand: after.brand || null,
        category: after.category || null,
        price: after.price,
        stock: after.stock,
        ...(product.cost_price !== undefined ? { cost_price: after.cost_price } : {}),
      })
      .eq("id", product.id)
      .eq("company_id", currentCompanyId)
      .select("id,name,sku,internal_code,brand,category,price,stock,image_url,company_id")
      .single();
    setSaving(false);
    if (error) return toast.error(error.message);

    // Audit log
    const { data: u } = await supabase.auth.getUser();
    const uid = u.user?.id ?? null;
    const rows: Array<{ company_id: string; product_id: string; user_id: string | null; field: string; old_value: string | null; new_value: string | null }> = [];
    (Object.keys(after) as Array<keyof typeof after>).forEach((k) => {
      const ov = before[k]; const nv = after[k];
      if (String(ov ?? "") !== String(nv ?? "")) {
        rows.push({
          company_id: currentCompanyId,
          product_id: product.id,
          user_id: uid,
          field: k,
          old_value: ov == null ? null : String(ov),
          new_value: nv == null ? null : String(nv),
        });
      }
    });
    if (rows.length) await supabase.from("product_audit_log").insert(rows);

    setProduct({ ...data, ...(product.cost_price !== undefined ? { cost_price: after.cost_price } : {}) } as Product);
    setEditing(false);
    toast.success("Produto atualizado.");
    if (historyOpen) loadHistory();

    if (prevStock <= 0 && v.stock != null && v.stock > 0) {
      const { count } = await supabase
        .from("product_demands")
        .select("id", { count: "exact", head: true })
        .eq("company_id", currentCompanyId)
        .eq("product_id", product.id)
        .in("status", ["open", "in_progress"]);
      if (count && count > 0) {
        toast.info(`Estoque reposto! ${count} cliente(s) aguardando aviso.`, {
          action: {
            label: "Ver demandas",
            onClick: () => navigate({ to: "/app/$slug/produtos/demandas", params: { slug } }),
          },
          duration: 8000,
        });
      }
    }
  };

  const handleRemoveImage = async () => {
    if (!product || !product.image_url) return;
    if (!confirm("Remover a imagem atual do produto?")) return;
    setRemoving(true);
    try {
      await removeFn({ data: { productId: product.id } });
      setProduct({ ...product, image_url: null });
      toast.success("Imagem removida.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRemoving(false);
    }
  };

  const [togglingHidden, setTogglingHidden] = useState(false);
  const toggleHidden = async () => {
    if (!product || !currentCompanyId) return;
    const next = !product.hidden;
    if (next && !confirm("Ocultar este produto das buscas do CRM e da loja virtual?")) return;
    setTogglingHidden(true);
    const { error } = await supabase
      .from("products")
      .update({ hidden: next } as any)
      .eq("id", product.id)
      .eq("company_id", currentCompanyId);
    if (error) { setTogglingHidden(false); return toast.error(error.message); }
    // Persistir por SKU para sobreviver a reimportações
    if (product.sku) {
      if (next) {
        await (supabase.from("hidden_skus" as any) as any)
          .upsert([{ company_id: currentCompanyId, sku: product.sku }], { onConflict: "company_id,sku" });
      } else {
        await (supabase.from("hidden_skus" as any) as any)
          .delete().eq("company_id", currentCompanyId).eq("sku", product.sku);
      }
    }
    setTogglingHidden(false);
    setProduct({ ...product, hidden: next });
    toast.success(next ? "Produto ocultado das buscas." : "Produto restaurado nas buscas.");
  };



  useEffect(() => {
    if (!currentCompanyId) return;
    let mounted = true;
    setLoading(true);
    (async () => {
      const { data: p } = await (supabase
        .from("products")
        .select("id,name,sku,internal_code,brand,category,price,stock,image_url,company_id,hidden")
        .eq("id", productId)
        .eq("company_id", currentCompanyId)
        .maybeSingle() as unknown as Promise<{ data: Product | null }>);
      if (!mounted) return;
      // O valor de compra vem de uma consulta protegida (dono/gerente); sem acesso, fica ausente.
      const costs = p ? await fetchProductCosts(currentCompanyId, [p.id]).catch(() => new Map<string, number | null>()) : null;
      if (!mounted) return;
      setProduct(p ? { ...p, ...(costs?.has(p.id) ? { cost_price: costs.get(p.id) ?? null } : {}) } : null);

      if (p?.sku) {
        const { data: c } = await supabase
          .from("product_conversions")
          .select("id,brand,equivalent_sku,original_sku")
          .eq("company_id", currentCompanyId)
          .eq("original_sku", p.sku)
          .order("created_at", { ascending: false });
        if (!mounted) return;
        setConversions((c as Conversion[]) ?? []);
      }
      setLoading(false);
    })();
    return () => { mounted = false; };
  }, [productId, currentCompanyId]);

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    try { validateProductImage(f); } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Imagem inválida.");
      return;
    }
    setPickedFile(f);
    setCropOpen(true);
  };

  const handleCropped = async (blob: Blob) => {
    if (!product) return;
    setUploading(true);
    try {
      const dataBase64 = (await readImageDataUrl(blob)).split(",")[1];
      if (!dataBase64) throw new Error("Não foi possível ler a imagem recortada.");
      // O recorte é gerado em WebP no navegador: enviar o tipo real do blob,
      // senão a validação de assinatura no servidor recusa o arquivo.
      const contentType = blob.type === "image/png" || blob.type === "image/jpeg" ? blob.type : "image/webp";
      const res = await uploadFn({
        data: {
          productId: product.id,
          filename: `${product.id}.${contentType === "image/png" ? "png" : contentType === "image/jpeg" ? "jpg" : "webp"}`,
          contentType,
          dataBase64,
        },
      });
      setProduct({ ...product, image_url: res.url });
      setCropOpen(false);
      setPickedFile(null);
      toast.success("Imagem enviada.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const addConversion = async () => {
    if (!product || !currentCompanyId || !product.sku) return;
    if (!newSku.trim()) return toast.error("Informe o SKU equivalente.");
    const { data, error } = await supabase
      .from("product_conversions")
      .insert({
        company_id: currentCompanyId,
        original_sku: product.sku,
        equivalent_sku: newSku.trim(),
        brand: newBrand.trim() || null,
      })
      .select("id,brand,equivalent_sku,original_sku")
      .single();
    if (error) return toast.error(error.message);
    setConversions((prev) => [data as Conversion, ...prev]);
    setNewBrand("");
    setNewSku("");
    toast.success("Conversão adicionada.");
  };

  const removeConversion = async (id: string) => {
    const { error } = await supabase.from("product_conversions").delete().eq("id", id);
    if (error) return toast.error(error.message);
    setConversions((prev) => prev.filter((c) => c.id !== id));
  };

  if (loading) {
    return <div className="mx-auto max-w-4xl px-4 py-10 text-sm text-muted-foreground">Carregando...</div>;
  }
  if (!product) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-10 text-center">
        <p className="text-sm text-muted-foreground">Produto não encontrado.</p>
        <Button className="mt-4" onClick={() => navigate({ to: "/app/$slug/dashboard", params: { slug } })}>
          Voltar
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-3 py-6 sm:px-6">
      <div className="mb-5 flex items-center gap-3 xl:hidden">
        <Link
          to="/app/$slug/produtos"
          params={{ slug }}
          aria-label="Voltar para Produtos"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#0a84ff] text-white shadow-[0_6px_16px_rgba(10,132,255,0.38)] ring-4 ring-[#0a84ff]/15 transition active:scale-90"
        >
          <ArrowLeft className="h-6 w-6 stroke-[2.6]" />
        </Link>
        <span className="min-w-0 truncate text-[26px] font-bold leading-tight tracking-[-0.04em]">{product.name}</span>
      </div>
      <Link
        to="/app/$slug/dashboard"
        params={{ slug }}
        className="mb-4 hidden items-center gap-1 text-sm text-muted-foreground hover:text-foreground xl:inline-flex"
      >
        <ArrowLeft className="h-4 w-4" /> Buscar produtos
      </Link>

      <div className="grid gap-6 sm:grid-cols-[200px_1fr]">
        <div className="aspect-square w-full overflow-hidden rounded-xl border border-border bg-muted">
          {product.image_url ? (
            <img src={product.image_url} alt={product.name} className="h-full w-full object-cover" />
          ) : (
            <div className="grid h-full w-full place-items-center text-muted-foreground">
              <Package className="h-10 w-10" />
            </div>
          )}
        </div>
        <div className="min-w-0">
          {!editing ? (
            <>
              {product.sku && (
                <span className="inline-flex rounded-sm bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-primary">
                  Ref: {product.sku}
                </span>
              )}
              {product.internal_code && (
                <span className="ml-1 inline-flex rounded-sm bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-muted-foreground">
                  Cód: {product.internal_code}
                </span>
              )}
              <h1 className="mt-2 text-xl font-semibold">{product.name}</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {[product.brand, product.category].filter(Boolean).join(" · ") || "—"}
              </p>
              <p className="mt-3 text-2xl font-bold text-[#EE4D2D]">{brl.format(Number(product.price))}</p>
              {product.stock != null && (
                <p className="mt-1 text-xs text-muted-foreground">Estoque: {product.stock} un.</p>
              )}
              {product.hidden && (
                <p className="mt-2 inline-flex items-center gap-1 rounded-md bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400">
                  <EyeOff className="h-3 w-3" /> Oculto das buscas
                </p>
              )}
              {canEdit && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={startEdit}>
                    <Pencil className="mr-2 h-4 w-4" /> Editar produto
                  </Button>
                  <Button size="sm" variant="outline" onClick={toggleHidden} disabled={togglingHidden}>
                    {product.hidden ? (
                      <><Eye className="mr-2 h-4 w-4" /> {togglingHidden ? "Restaurando…" : "Mostrar novamente"}</>
                    ) : (
                      <><EyeOff className="mr-2 h-4 w-4" /> {togglingHidden ? "Ocultando…" : "Ocultar"}</>
                    )}
                  </Button>
                </div>
              )}
            </>
          ) : (
            <div className="grid gap-2">
              <div>
                <Label className="text-xs">Nome *</Label>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-xs">SKU</Label>
                  <Input value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
                </div>
                <div>
                  <Label className="text-xs">Cód.</Label>
                  <Input value={form.internal_code} onChange={(e) => setForm({ ...form, internal_code: e.target.value })} placeholder="Código interno" />
                </div>
                <div>
                  <Label className="text-xs">Marca</Label>
                  <Input value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
                </div>
                <div>
                  <Label className="text-xs">Categoria</Label>
                  <Input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-xs">Preço de venda (R$) *</Label>
                  <Input inputMode="decimal" value={form.price} onChange={(e) => updPrice(e.target.value)} />
                </div>
                <div>
                  <Label className="text-xs">Valor de compra (R$)</Label>
                  <Input inputMode="decimal" value={form.cost_price} onChange={(e) => updCost(e.target.value)} placeholder="Opcional" />
                </div>
                <div>
                  <Label className="text-xs">Lucro (R$)</Label>
                  <Input inputMode="decimal" value={form.profit} onChange={(e) => updProfit(e.target.value)} placeholder="0,00" />
                </div>
                <div>
                  <Label className="text-xs">Margem (%)</Label>
                  <Input inputMode="decimal" value={form.margin} onChange={(e) => updMargin(e.target.value)} placeholder="0,00" />
                </div>
                <div>
                  <Label className="text-xs">Estoque</Label>
                  <Input inputMode="numeric" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} placeholder="Vazio = não controlar" />
                </div>
              </div>
              <div className="mt-2 flex gap-2">
                <Button size="sm" onClick={saveEdit} disabled={saving}>
                  <Save className="mr-2 h-4 w-4" /> {saving ? "Salvando..." : "Salvar"}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setEditing(false)} disabled={saving}>
                  <X className="mr-2 h-4 w-4" /> Cancelar
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Imagem */}
      <section className="mt-8 rounded-xl border border-border bg-background p-4">
        <div className="mb-3 flex items-center gap-2">
          <ImageIcon className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Imagem do produto</h2>
        </div>
        {canChangeImage ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <input
              ref={fileRef}
              type="file"
              accept={PRODUCT_IMAGE_ACCEPT}
              onChange={onPick}
              className="hidden"
            />
            <Button onClick={() => fileRef.current?.click()} disabled={uploading || removing}>
              <Upload className="mr-2 h-4 w-4" />
              {product.image_url ? "Trocar imagem" : "Enviar imagem"}
            </Button>
            {product.image_url && (
              <Button
                variant="outline"
                onClick={handleRemoveImage}
                disabled={uploading || removing}
                className="text-destructive hover:text-destructive"
              >
                <Trash2 className="mr-2 h-4 w-4" />
                {removing ? "Removendo..." : "Remover imagem"}
              </Button>
            )}
            <p className="rounded-lg border border-dashed border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              Tipo aceito: <strong className="font-medium text-foreground">JPG, PNG ou WEBP</strong> (até 8 MB).
              A imagem é convertida para WEBP e você poderá cortar e posicionar antes de salvar.
            </p>
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-lg border border-dashed border-border bg-muted/30 p-3 text-xs text-muted-foreground">
            <Lock className="h-4 w-4" />
            Sem permissão para alterar imagens. Solicite ao gestor.
          </div>
        )}
      </section>

      {cropOpen && pickedFile && (
        <ImageCropDialog
          key={pickedFile.name + pickedFile.lastModified}
          open={cropOpen}
          onOpenChange={(o) => { if (!o) { setCropOpen(false); setPickedFile(null); } }}
          file={pickedFile}
          busy={uploading}
          onConfirm={handleCropped}
        />
      )}

      {/* Conversões */}
      <section className="mt-4 rounded-xl border border-border bg-background p-4">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Conversões de SKU (outras marcas)</h2>
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          Cadastre SKUs equivalentes de outras marcas para esse mesmo produto.
        </p>

        {!product.sku ? (
          <p className="text-xs text-destructive">Este produto não tem SKU cadastrado — defina um SKU antes de adicionar conversões.</p>
        ) : (
          <>
            {canManageSku && (
              <div className="mb-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <div>
                  <Label className="text-xs">Marca</Label>
                  <Input value={newBrand} onChange={(e) => setNewBrand(e.target.value)} placeholder="Ex.: Bosch" />
                </div>
                <div>
                  <Label className="text-xs">SKU equivalente *</Label>
                  <Input value={newSku} onChange={(e) => setNewSku(e.target.value)} placeholder="Ex.: 0986AB1234" />
                </div>
                <div className="flex items-end">
                  <Button onClick={addConversion} className="w-full sm:w-auto">
                    <Plus className="mr-2 h-4 w-4" /> Adicionar
                  </Button>
                </div>
              </div>
            )}

            {conversions.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                Nenhuma conversão cadastrada.
              </p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {conversions.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{c.equivalent_sku}</p>
                      <p className="truncate text-xs text-muted-foreground">{c.brand ?? "Sem marca"}</p>
                    </div>
                    {canManageSku && (
                      <button
                        onClick={() => removeConversion(c.id)}
                        className="grid h-8 w-8 place-items-center rounded-md text-destructive hover:bg-destructive/10"
                        aria-label="Remover"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      {/* Lojinha Virtual */}
      <section className="mt-4 rounded-xl border border-border bg-background p-4">
        <div className="mb-3 flex items-center gap-2">
          <Store className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Lojinha Virtual</h2>
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          Adicione este produto a uma ou mais seções da sua loja virtual para que apareça no site.
        </p>
        <Button size="sm" variant="outline" onClick={openStoreDialog}>
          <Store className="mr-2 h-4 w-4" />
          {storefrontSections.some((s) => s.product_ids?.includes(productId))
            ? "Gerenciar secoes"
            : "Adicionar a loja virtual"}
        </Button>
      </section>

      {/* Dialog de secoes da loja virtual */}
      {storeDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="mx-4 w-full max-w-md rounded-xl border border-border bg-background p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold">Seções da loja virtual</h3>
              <button onClick={() => setStoreDialogOpen(false)} className="grid h-8 w-8 place-items-center rounded-md hover:bg-muted">
                <X className="h-4 w-4" />
              </button>
            </div>

            {storefrontSections.length === 0 ? (
              <p className="mb-4 rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                Nenhuma seção cadastrada. Crie a primeira abaixo.
              </p>
            ) : (
              <ul className="mb-4 divide-y divide-border rounded-lg border border-border">
                {storefrontSections.map((section) => {
                  const isSelected = selectedSections.has(section.id);
                  return (
                    <li key={section.id}>
                      <button
                        onClick={() => toggleSection(section.id)}
                        className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/50"
                      >
                        <div className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${isSelected ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/30"}`}>
                          {isSelected && <Check className="h-3.5 w-3.5" />}
                        </div>
                        <span className="text-sm">{section.title}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Criar secao nova */}
            <div className="mb-4 rounded-lg border border-dashed border-border p-3">
              <p className="mb-2 text-xs font-medium text-muted-foreground">Criar nova seção</p>
              <div className="flex gap-2">
                <Input
                  value={newSectionName}
                  onChange={(e) => setNewSectionName(e.target.value)}
                  placeholder="Nome da nova seção"
                  className="text-sm"
                  onKeyDown={(e) => { if (e.key === "Enter") handleCreateSection(); }}
                />
                <Button size="sm" onClick={handleCreateSection} disabled={!newSectionName.trim() || creatingSection}>
                  <FolderPlus className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setStoreDialogOpen(false)}>
                Cancelar
              </Button>
              <Button size="sm" onClick={handleAddToStorefront} disabled={addingToStore}>
                {addingToStore ? "Salvando..." : "Salvar"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {canEdit && (
        <section className="mt-4 rounded-xl border border-border bg-background p-4">
          <button
            onClick={() => { const next = !historyOpen; setHistoryOpen(next); if (next) loadHistory(); }}
            className="flex w-full items-center justify-between gap-2 text-left"
          >
            <span className="flex items-center gap-2 text-sm font-semibold">
              <History className="h-4 w-4 text-primary" /> Histórico de alterações
            </span>
            <span className="text-xs text-muted-foreground">{historyOpen ? "Ocultar" : "Mostrar"}</span>
          </button>
          {historyOpen && (
            <div className="mt-3">
              {history.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  Nenhuma alteração registrada.
                </p>
              ) : (
                <ul className="divide-y divide-border rounded-lg border border-border text-sm">
                  {history.map((h) => (
                    <li key={h.id} className="px-3 py-2">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-medium">{FIELD_LABEL[h.field] ?? h.field}</span>
                        <span className="text-xs text-muted-foreground">
                          {h.user_name ?? "—"} · {new Date(h.created_at).toLocaleString("pt-BR")}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        <span className="line-through">{h.old_value ?? "—"}</span>
                        <span className="mx-2">→</span>
                        <span className="text-foreground">{h.new_value ?? "—"}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
