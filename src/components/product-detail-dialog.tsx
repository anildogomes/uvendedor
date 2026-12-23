import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Package, Image as ImageIcon, Plus, Trash2, Lock, Upload, Pencil, Save, X, Store, Check } from "lucide-react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { usePermission, PERMISSIONS } from "@/hooks/use-permission";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { fetchProductCosts } from "@/lib/product-costs";
import { ImageCropDialog } from "@/components/image-crop-dialog";
import { uploadProductImage, removeProductImage } from "@/lib/product-image.functions";
import { PRODUCT_IMAGE_ACCEPT, readImageDataUrl, validateProductImage, type ProductImageBlob } from "@/lib/product-image-processing";
import { brl as brlNumberFormat } from "@/lib/format";

const productSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome").max(120),
  sku: z.string().trim().min(1, "Informe o SKU").max(60).regex(/^[A-Za-z0-9._\-/]+$/, "SKU: use letras, números, . _ - /"),
  internal_code: z.string().trim().max(60, "Cód. muito longo").optional(),
  brand: z.string().trim().max(80).optional(),
  category: z.string().trim().max(80).optional(),
  price: z.number().finite().min(0, "Preço não pode ser negativo"),
  cost_price: z.number().finite("Valor de compra inválido").min(0, "Valor de compra não pode ser negativo").nullable(),
  stock: z.number().int("Estoque deve ser inteiro").min(0, "Estoque não pode ser negativo").nullable(),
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
}

interface Conversion {
  id: string;
  brand: string | null;
  equivalent_sku: string;
  original_sku: string;
}

interface StorefrontSection {
  id: string;
  title: string;
  product_ids: string[];
  position: number;
}

const brl = brlNumberFormat;

export function ProductDetailDialog({
  productId,
  open,
  onOpenChange,
  onChanged,
}: {
  productId: string | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onChanged?: (product?: Product) => void;
}) {
  const { currentCompanyId, isOwner, refresh: refreshAuth } = useAuth();
  const addImagePerm = usePermission(PERMISSIONS.ADD_PRODUCT_IMAGES);
  const manageSkuPerm = usePermission(PERMISSIONS.MANAGE_SKU_CONVERSIONS);
  const editProductsPerm = usePermission(PERMISSIONS.EDIT_PRODUCTS);
  const canAddImage = addImagePerm.allowed;
  const canManageSku = manageSkuPerm.allowed;
  // Fallback: while permissions are still loading, assume access so the
  // edit affordance doesn't flicker off for users that actually have it.
  const canEdit = isOwner || editProductsPerm.allowed || !editProductsPerm.ready;
  const canChangeImage = isOwner || editProductsPerm.allowed || canAddImage || !addImagePerm.ready;
  const permsLoading = editProductsPerm.loading || addImagePerm.loading;

  // Revalidate permissions + auth whenever the modal reopens so a recent
  // role/company change is reflected immediately in the UI.
  useEffect(() => {
    if (!open) return;
    refreshAuth?.();
    editProductsPerm.refetch();
    addImagePerm.refetch();
    manageSkuPerm.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);


  const [product, setProduct] = useState<Product | null>(null);
  const [conversions, setConversions] = useState<Conversion[]>([]);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: "", sku: "", internal_code: "", brand: "", category: "", price: "", cost_price: "", profit: "", margin: "", stock: "" });
  const [newBrand, setNewBrand] = useState("");
  const [newSku, setNewSku] = useState("");
  const [loading, setLoading] = useState(true);
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadFn = useServerFn(uploadProductImage);
  const removeFn = useServerFn(removeProductImage);

  // Storefront section dialog
  const [storeDialogOpen, setStoreDialogOpen] = useState(false);
  const [storeSections, setStoreSections] = useState<StorefrontSection[]>([]);
  const [loadingSections, setLoadingSections] = useState(false);
  const [addingToStore, setAddingToStore] = useState(false);
  const [newSectionName, setNewSectionName] = useState("");
  const [creatingSection, setCreatingSection] = useState(false);

  useEffect(() => {
    if (!open || !productId || !currentCompanyId) return;
    let mounted = true;
    setLoading(true);
    setProduct(null);
    setConversions([]);
    (async () => {
      const { data: p } = await supabase
        .from("products")
        .select("id,name,sku,internal_code,brand,category,price,stock,image_url,company_id")
        .eq("id", productId)
        .eq("company_id", currentCompanyId)
        .maybeSingle();
      if (!mounted) return;
      // O valor de compra vem de uma consulta protegida (dono/gerente); sem acesso, fica ausente.
      const costs = p ? await fetchProductCosts(currentCompanyId, [p.id]).catch(() => new Map<string, number | null>()) : null;
      if (!mounted) return;
      setProduct(p ? ({ ...p, ...(costs?.has(p.id) ? { cost_price: costs.get(p.id) ?? null } : {}) } as Product) : null);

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
  }, [open, productId, currentCompanyId]);

  const loadStoreSections = async () => {
    if (!currentCompanyId) return;
    setLoadingSections(true);
    const { data, error } = await supabase
      .from("storefront_sections")
      .select("id, title, product_ids, position")
      .eq("company_id", currentCompanyId)
      .order("position", { ascending: true });
    if (error) {
      toast.error("Erro ao carregar seções da loja.");
      setStoreSections([]);
    } else {
      setStoreSections((data as StorefrontSection[]) ?? []);
    }
    setLoadingSections(false);
  };

  const openStoreDialog = async () => {
    await loadStoreSections();
    setNewSectionName("");
    setStoreDialogOpen(true);
  };

  const isProductInSection = (section: StorefrontSection) => {
    return product ? section.product_ids?.includes(product.id) : false;
  };

  const addToSection = async (section: StorefrontSection) => {
    if (!product || !currentCompanyId) return;
    setAddingToStore(true);

    const currentIds = section.product_ids || [];
    if (currentIds.includes(product.id)) {
      toast.info("Este produto já está nesta seção.");
      setAddingToStore(false);
      return;
    }

    const newIds = [...currentIds, product.id];
    const { error } = await supabase
      .from("storefront_sections")
      .update({ product_ids: newIds })
      .eq("id", section.id)
      .eq("company_id", currentCompanyId);

    if (error) {
      toast.error("Erro ao adicionar produto à seção.");
    } else {
      toast.success(`Produto adicionado à "${section.title}".`);
      setStoreSections((prev) =>
        prev.map((s) => s.id === section.id ? { ...s, product_ids: newIds } : s)
      );
    }
    setAddingToStore(false);
  };

  const removeFromSection = async (section: StorefrontSection) => {
    if (!product || !currentCompanyId) return;
    setAddingToStore(true);

    const currentIds = section.product_ids || [];
    const newIds = currentIds.filter((id: string) => id !== product.id);

    const { error } = await supabase
      .from("storefront_sections")
      .update({ product_ids: newIds })
      .eq("id", section.id)
      .eq("company_id", currentCompanyId);

    if (error) {
      toast.error("Erro ao remover produto da seção.");
    } else {
      toast.success(`Produto removido de "${section.title}".`);
      setStoreSections((prev) =>
        prev.map((s) => s.id === section.id ? { ...s, product_ids: newIds } : s)
      );
    }
    setAddingToStore(false);
  };

  const createAndAddToSection = async () => {
    if (!product || !currentCompanyId || !newSectionName.trim()) return;
    setCreatingSection(true);

    // Get max position
    const maxPos = storeSections.reduce((max, s) => Math.max(max, s.position || 0), 0);

    const { data, error } = await supabase
      .from("storefront_sections")
      .insert({
        company_id: currentCompanyId,
        title: newSectionName.trim(),
        product_ids: [product.id],
        position: maxPos + 1,
      })
      .select("id, title, product_ids, position")
      .single();

    if (error) {
      toast.error("Erro ao criar seção: " + error.message);
    } else {
      toast.success(`Seção "${newSectionName.trim()}" criada e produto adicionado.`);
      setStoreSections((prev) => [...prev, data as StorefrontSection]);
      setNewSectionName("");
    }
    setCreatingSection(false);
  };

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

  const handleCropped = async (blob: ProductImageBlob) => {
    if (!product) return;
    setUploading(true);
    try {
      const dataBase64 = (await readImageDataUrl(blob)).split(",")[1];
      if (!dataBase64) throw new Error("Não foi possível ler a imagem recortada.");
      const thumbnailDataBase64 = blob.thumbnail
        ? (await readImageDataUrl(blob.thumbnail)).split(",")[1]
        : undefined;
      if (blob.thumbnail && !thumbnailDataBase64) throw new Error("Não foi possível ler a miniatura da imagem.");
      // O recorte é gerado em WebP no navegador: o tipo enviado precisa ser o
      // tipo real do blob, senão a validação de assinatura no servidor recusa o arquivo.
      const contentType = blob.type === "image/png" || blob.type === "image/jpeg" ? blob.type : "image/webp";
      const res = await uploadFn({
        data: {
          productId: product.id,
          filename: `${product.id}.${contentType === "image/png" ? "png" : contentType === "image/jpeg" ? "jpg" : "webp"}`,
          contentType,
          dataBase64,
          thumbnailDataBase64,
          thumbnailContentType: thumbnailDataBase64 ? "image/webp" : undefined,
        },
      });
      const updatedProduct = { ...product, image_url: res.url, image_thumbnail_url: res.thumbnailUrl };
      setProduct(updatedProduct);
      setCropOpen(false);
      setPickedFile(null);
      toast.success("Imagem enviada.");
      onChanged?.(updatedProduct);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveImage = async () => {
    if (!product || !product.image_url) return;
    if (!confirm("Remover a imagem atual do produto?")) return;
    setRemoving(true);
    try {
      await removeFn({ data: { productId: product.id } });
      const updatedProduct = { ...product, image_url: null };
      setProduct(updatedProduct);
      toast.success("Imagem removida.");
      onChanged?.(updatedProduct);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRemoving(false);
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
  const deriveProfitMargin = (cost: number | null, price: number | null) => {
    if (cost == null || price == null) return { profit: "", margin: "" };
    const profit = price - cost;
    return { profit: fmtMoney(profit), margin: price ? fmtMoney((profit / price) * 100) : "" };
  };

  const startEdit = () => {
    if (!product) return;
    const cost = product.cost_price != null ? Number(product.cost_price) : null;
    const price = product.price != null ? Number(product.price) : null;
    const { profit, margin } = deriveProfitMargin(cost, price);
    setForm({
      name: product.name ?? "",
      sku: product.sku ?? "",
      internal_code: product.internal_code ?? "",
      brand: product.brand ?? "",
      category: product.category ?? "",
      price: String(product.price ?? ""),
      cost_price: product.cost_price == null ? "" : fmtMoney(Number(product.cost_price)),
      profit,
      margin,
      stock: product.stock == null ? "" : String(product.stock),
    });
    setEditing(true);
  };

  const updCost = (v: string) => setForm((f) => {
    const cost = parseMoney(v), price = parseMoney(f.price);
    const { profit, margin } = deriveProfitMargin(cost, price);
    return { ...f, cost_price: v, profit, margin };
  });
  const updPrice = (v: string) => setForm((f) => {
    const cost = parseMoney(f.cost_price), price = parseMoney(v);
    const { profit, margin } = deriveProfitMargin(cost, price);
    return { ...f, price: v, profit, margin };
  });
  const updMargin = (v: string) => setForm((f) => {
    const cost = parseMoney(f.cost_price), m = parseMoney(v);
    if (cost == null || m == null || m >= 100) return { ...f, margin: v };
    const price = cost / (1 - m / 100);
    return { ...f, margin: v, price: fmtMoney(price), profit: fmtMoney(price - cost) };
  });
  const updProfit = (v: string) => setForm((f) => {
    const cost = parseMoney(f.cost_price), p = parseMoney(v);
    if (cost == null || p == null) return { ...f, profit: v };
    const price = cost + p;
    return { ...f, profit: v, price: fmtMoney(price), margin: price ? fmtMoney((p / price) * 100) : "" };
  });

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
    if (!parsed.success) return toast.error(parsed.error.issues[0]?.message ?? "Dados inválidos");
    const v = parsed.data;

    if (v.sku !== (product.sku ?? "")) {
      const { data: dup } = await supabase
        .from("products").select("id")
        .eq("company_id", currentCompanyId).eq("sku", v.sku).neq("id", product.id).maybeSingle();
      if (dup) return toast.error("Já existe outro produto com este SKU.");
    }

    setSaving(true);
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
        name: after.name, sku: after.sku, internal_code: after.internal_code,
        brand: after.brand || null, category: after.category || null,
        price: after.price, stock: after.stock,
        ...(product.cost_price !== undefined ? { cost_price: after.cost_price } : {}),
      })
      .eq("id", product.id).eq("company_id", currentCompanyId)
      .select("id,name,sku,internal_code,brand,category,price,stock,image_url,company_id")
      .single();
    setSaving(false);
    if (error) return toast.error(error.message);

    const { data: u } = await supabase.auth.getUser();
    const uid = u.user?.id ?? null;
    const rows: Array<{ company_id: string; product_id: string; user_id: string | null; field: string; old_value: string | null; new_value: string | null }> = [];
    (Object.keys(after) as Array<keyof typeof after>).forEach((k) => {
      const ov = before[k]; const nv = after[k];
      if (String(ov ?? "") !== String(nv ?? "")) {
        rows.push({
          company_id: currentCompanyId, product_id: product.id, user_id: uid,
          field: k,
          old_value: ov == null ? null : String(ov),
          new_value: nv == null ? null : String(nv),
        });
      }
    });
    if (rows.length) await supabase.from("product_audit_log").insert(rows);

    const saved = { ...data, ...(product.cost_price !== undefined ? { cost_price: after.cost_price } : {}) } as Product;
    setProduct(saved);
    setEditing(false);
    toast.success("Produto atualizado.");
    onChanged?.(saved);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] w-[calc(100vw-1rem)] max-w-2xl overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Detalhes do produto</DialogTitle>
          </DialogHeader>

          {loading ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Carregando...</p>
          ) : !product ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Produto não encontrado.</p>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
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
                      <h3 className="mt-2 text-lg font-semibold">{product.name}</h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {[product.brand, product.category].filter(Boolean).join(" · ") || "—"}
                      </p>
                      <p className="mt-2 text-xl font-bold text-[#EE4D2D]">{brl.format(Number(product.price))}</p>
                      {product.stock != null && (
                        <p className="mt-1 text-xs text-muted-foreground">Estoque: {product.stock} un.</p>
                      )}
                      <div className="mt-3 flex flex-wrap gap-2">
                        {canEdit ? (
                          <Button size="sm" variant="outline" onClick={startEdit} disabled={permsLoading}>
                            <Pencil className="mr-2 h-4 w-4" />
                            {permsLoading ? "Carregando permissões..." : "Editar produto"}
                          </Button>
                        ) : null}
                        <Button size="sm" variant="outline" onClick={openStoreDialog}>
                          <Store className="mr-2 h-4 w-4" />
                          Adicionar à loja virtual
                        </Button>
                      </div>

                    </>
                  ) : (
                    <div className="grid gap-2">
                      <div>
                        <Label className="text-xs">Nome *</Label>
                        <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-xs">SKU *</Label>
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
                          <Input inputMode="decimal" value={form.profit} onChange={(e) => updProfit(e.target.value)} />
                        </div>
                        <div>
                          <Label className="text-xs">Margem (%)</Label>
                          <Input inputMode="decimal" value={form.margin} onChange={(e) => updMargin(e.target.value)} />
                        </div>
                      </div>
                      <div>
                        <Label className="text-xs">Estoque</Label>
                        <Input inputMode="numeric" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} placeholder="Vazio = não controlar" />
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


              <section className="mt-4 rounded-xl border border-border bg-background p-3">
                <div className="mb-2 flex items-center gap-2">
                  <ImageIcon className="h-4 w-4 text-primary" />
                  <h4 className="text-sm font-semibold">Imagem do produto</h4>
                </div>
                {canChangeImage ? (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input
                      ref={fileRef}
                      type="file"
                      accept={PRODUCT_IMAGE_ACCEPT}
                      onChange={onPick}
                      className="hidden"
                    />
                    <Button size="sm" onClick={() => fileRef.current?.click()} disabled={uploading || removing}>
                      <Upload className="mr-2 h-4 w-4" />
                      {product.image_url ? "Trocar imagem" : "Enviar imagem"}
                    </Button>
                    {product.image_url && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleRemoveImage}
                        disabled={uploading || removing}
                        className="text-destructive hover:text-destructive"
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        {removing ? "Removendo..." : "Remover"}
                      </Button>
                    )}
                    <p className="rounded-lg border border-dashed border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                      Tipo aceito: <strong className="font-medium text-foreground">JPG, PNG ou WEBP</strong> (até 8 MB).
                      A imagem é convertida para WEBP e recortada antes de salvar.
                    </p>
                  </div>
                )}
                ) : (
                  <div className="flex items-center gap-2 rounded-lg border border-dashed border-border bg-muted/30 p-2 text-xs text-muted-foreground">
                    <Lock className="h-4 w-4" />
                    Sem permissão para alterar imagens.
                  </div>
                )}
              </section>

              <section className="mt-3 rounded-xl border border-border bg-background p-3">
                <h4 className="text-sm font-semibold">Conversões de SKU (outras marcas)</h4>
                <p className="mb-3 mt-0.5 text-xs text-muted-foreground">
                  Cadastre SKUs equivalentes de outras marcas.
                </p>
                {!product.sku ? (
                  <p className="text-xs text-destructive">Sem SKU cadastrado.</p>
                ) : (
                  <>
                    {canManageSku && (
                      <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                        <div>
                          <Label className="text-xs">Marca</Label>
                          <Input value={newBrand} onChange={(e) => setNewBrand(e.target.value)} placeholder="Ex.: Bosch" />
                        </div>
                        <div>
                          <Label className="text-xs">SKU equivalente *</Label>
                          <Input value={newSku} onChange={(e) => setNewSku(e.target.value)} placeholder="Ex.: 0986AB1234" />
                        </div>
                        <div className="flex items-end">
                          <Button size="sm" onClick={addConversion} className="w-full sm:w-auto">
                            <Plus className="mr-2 h-4 w-4" /> Adicionar
                          </Button>
                        </div>
                      </div>
                    )}
                    {conversions.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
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
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Storefront Section Dialog */}
      <Dialog open={storeDialogOpen} onOpenChange={setStoreDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Store className="h-5 w-5 text-primary" />
              Adicionar à loja virtual
            </DialogTitle>
            <DialogDescription>
              Escolha uma seção existente ou crie uma nova para este produto.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {loadingSections ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Carregando seções...</p>
            ) : storeSections.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Nenhuma seção criada ainda.</p>
            ) : (
              <div className="max-h-48 space-y-1.5 overflow-y-auto">
                {storeSections.map((section) => {
                  const inSection = isProductInSection(section);
                  return (
                    <div
                      key={section.id}
                      className={`flex items-center justify-between rounded-lg border px-3 py-2.5 transition-colors ${
                        inSection
                          ? "border-primary/40 bg-primary/5"
                          : "border-border bg-background hover:bg-accent/50"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {inSection && <Check className="h-4 w-4 shrink-0 text-primary" />}
                        <span className="truncate text-sm font-medium">{section.title}</span>
                        {inSection && (
                          <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                            Adicionado
                          </span>
                        )}
                      </div>
                      <Button
                        size="sm"
                        variant={inSection ? "outline" : "default"}
                        onClick={() => inSection ? removeFromSection(section) : addToSection(section)}
                        disabled={addingToStore}
                        className="ml-2 shrink-0"
                      >
                        {addingToStore ? "..." : inSection ? "Remover" : "Adicionar"}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Create new section */}
            <div className="space-y-2 pt-2 border-t border-border">
              <Label className="text-xs font-medium">Criar nova seção</Label>
              <div className="flex gap-2">
                <Input
                  value={newSectionName}
                  onChange={(e) => setNewSectionName(e.target.value)}
                  placeholder="Nome da nova seção"
                  className="flex-1"
                />
                <Button
                  onClick={createAndAddToSection}
                  disabled={!newSectionName.trim() || creatingSection}
                  size="sm"
                >
                  <Plus className="h-4 w-4" />
                  {creatingSection ? "Criando..." : "Criar"}
                </Button>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setStoreDialogOpen(false)}>
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
