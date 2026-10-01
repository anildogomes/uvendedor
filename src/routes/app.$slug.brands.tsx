import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Tag,
  Pencil,
  Trash2,
  Upload,
  X,
  ChevronRight,
  ImageIcon,
  Loader2,
  Check,
  Store,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { saveBrandLogo, deleteBrandLogo } from "@/lib/brand-logo.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { ImageCropDialog } from "@/components/image-crop-dialog";

export const Route = createFileRoute("/app/$slug/brands")({
  head: () => ({ meta: [{ title: "Marcas — Uvendedor" }] }),
  component: BrandsPage,
});

type BrandLogo = {
  id: string;
  company_id: string;
  brand_name: string;
  logo_url: string | null;
  created_by: string | null;
  created_at: string | null;
  updated_at: string | null;
  hidden_from_store?: boolean | null;
};

type ProductBrandRow = {
  brand: string | null;
  stock: number | null;
};

type SupplierOption = {
  id: string;
  name: string;
};

type MergedBrand = {
  brandName: string;
  logo: BrandLogo | null;
  hasStock: boolean;
};

const MAX_SIZE = 5 * 1024 * 1024;

function normalizeBrandName(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}

function logoSource(logo: BrandLogo | null): string | null {
  const source = logo?.logo_url;
  if (!source || source.startsWith("data:")) return source ?? null;

  const cacheVersion = logo?.updated_at ?? logo?.created_at;
  if (!cacheVersion) return source;

  try {
    const url = new URL(source);
    url.searchParams.set("v", cacheVersion);
    return url.toString();
  } catch {
    const separator = source.includes("?") ? "&" : "?";
    return `${source}${separator}v=${encodeURIComponent(cacheVersion)}`;
  }
}

function BrandsPage() {
  const { slug } = Route.useParams();
  const { currentCompanyId } = useAuth();
  const loadRequestRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [brands, setBrands] = useState<MergedBrand[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<MergedBrand | null>(null);
  const [brandName, setBrandName] = useState("");
  const [supplierId, setSupplierId] = useState("unlinked");
  const [notes, setNotes] = useState("");
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [hiddenFromStore, setHiddenFromStore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [cropOpen, setCropOpen] = useState(false);

  const loadBrands = useCallback(async () => {
    const requestId = ++loadRequestRef.current;
    if (!currentCompanyId) {
      setBrands([]);
      setSuppliers([]);
      setLoading(false);
      setLoadError(null);
      return;
    }

    setLoading(true);
    setLoadError(null);

    const [productsResult, logosResult, suppliersResult] = await Promise.all([
      supabase
        .from("products")
        .select("brand, stock")
        .eq("company_id", currentCompanyId)
        .not("brand", "is", null)
        .not("brand", "eq", ""),
      supabase
        .from("brand_logos")
        .select("id, company_id, brand_name, logo_url, created_by, created_at, updated_at, hidden_from_store")
        .eq("company_id", currentCompanyId)
        .order("brand_name"),
      supabase
        .from("suppliers")
        .select("id, name")
        .eq("company_id", currentCompanyId)
        .order("name"),
    ]);

    if (requestId !== loadRequestRef.current) return;

    if (productsResult.error) {
      console.error("[BrandsPage] Erro ao carregar produtos:", productsResult.error);
    }
    if (logosResult.error) {
      console.error("[BrandsPage] Erro ao carregar logos:", logosResult.error);
    }
    if (suppliersResult.error) {
      console.error("[BrandsPage] Erro ao carregar fornecedores:", suppliersResult.error);
    }

    if (productsResult.error && logosResult.error) {
      setBrands([]);
      setLoadError("Não foi possível carregar as marcas. Tente novamente.");
      setLoading(false);
      return;
    }

    const productBrands = (productsResult.data ?? []) as ProductBrandRow[];
    const logos = (logosResult.data ?? []) as BrandLogo[];
    const productNames = new Map<string, string>();
    const stockByBrand = new Map<string, boolean>();

    for (const product of productBrands) {
      if (typeof product.brand !== "string") continue;
      const displayName = product.brand.trim().replace(/\s+/g, " ");
      const key = normalizeBrandName(displayName);
      if (!key) continue;
      if (!productNames.has(key)) productNames.set(key, displayName);
      if (product.stock == null || Number(product.stock) > 0) stockByBrand.set(key, true);
    }

    const logoByBrand = new Map<string, BrandLogo>();
    for (const logo of logos) {
      if (typeof logo.brand_name !== "string") continue;
      const key = normalizeBrandName(logo.brand_name);
      if (!key) continue;
      const current = logoByBrand.get(key);
      if (!current || (current.updated_at ?? "") < (logo.updated_at ?? "")) {
        logoByBrand.set(key, logo);
      }
    }

    const allKeys = new Set([...productNames.keys(), ...logoByBrand.keys()]);
    const merged = Array.from(allKeys)
      .map((key) => {
        const logo = logoByBrand.get(key) ?? null;
        return {
          brandName: productNames.get(key) ?? logo?.brand_name.trim() ?? key,
          logo,
          hasStock: stockByBrand.get(key) ?? false,
        };
      })
      .sort((a, b) => a.brandName.localeCompare(b.brandName, "pt-BR"));

    setBrands(merged);
    setSuppliers((suppliersResult.data ?? []) as SupplierOption[]);
    setLoading(false);
  }, [currentCompanyId]);

  useEffect(() => {
    void loadBrands();
    return () => {
      loadRequestRef.current += 1;
    };
  }, [loadBrands]);

  useEffect(() => {
    if (!currentCompanyId) return;

    const channel = supabase
      .channel(`brands-page-logo:${currentCompanyId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "brand_logos",
          filter: `company_id=eq.${currentCompanyId}`,
        },
        () => void loadBrands(),
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [currentCompanyId, loadBrands]);

  const openEdit = (brand: MergedBrand) => {
    setEditingBrand(brand);
    setBrandName(brand.brandName);
    setLogoUrl(logoSource(brand.logo));
    setHiddenFromStore(brand.logo?.hidden_from_store ?? false);
    setSupplierId("unlinked");
    setNotes("");
    setDialogOpen(true);
  };

  const closeDialog = () => {
    if (busy) return;
    setDialogOpen(false);
    setEditingBrand(null);
    setBrandName("");
    setLogoUrl(null);
    setCropFile(null);
    setHiddenFromStore(false);
    setSupplierId("unlinked");
    setNotes("");
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > MAX_SIZE) {
      toast.error("Imagem muito grande. O limite é 5 MB.");
      return;
    }
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      toast.error("Selecione uma imagem JPG, PNG ou WebP.");
      return;
    }
    setCropFile(file);
    setCropOpen(true);
  };

  const handleCropConfirm = async (blob: Blob | null) => {
    setCropOpen(false);
    if (!blob) return;
    try {
      setLogoUrl(await blobToDataUrl(blob));
    } catch (error) {
      console.error("[BrandsPage] Erro ao gerar preview:", error);
      toast.error("Não foi possível gerar a pré-visualização da imagem.");
    }
  };

  const applyOptimisticLogo = (name: string, preview: string) => {
    const normalizedName = name.trim().replace(/\s+/g, " ");
    if (!normalizedName || !currentCompanyId) return;

    const now = new Date().toISOString();
    const optimisticLogo: BrandLogo = {
      id: editingBrand?.logo?.id ?? crypto.randomUUID(),
      company_id: currentCompanyId,
      brand_name: normalizedName,
      logo_url: preview,
      created_by: editingBrand?.logo?.created_by ?? null,
      created_at: editingBrand?.logo?.created_at ?? now,
      updated_at: now,
      hidden_from_store: hiddenFromStore,
    };

    setBrands((current) => {
      const found = current.some(
        (item) => normalizeBrandName(item.brandName) === normalizeBrandName(normalizedName),
      );
      const next = found
        ? current.map((item) =>
            normalizeBrandName(item.brandName) === normalizeBrandName(normalizedName)
              ? { ...item, brandName: normalizedName, logo: optimisticLogo }
              : item,
          )
        : [
            ...current,
            {
              brandName: normalizedName,
              logo: optimisticLogo,
              hasStock: editingBrand?.hasStock ?? false,
            },
          ];
      return next.sort((a, b) => a.brandName.localeCompare(b.brandName, "pt-BR"));
    });
  };

  const handleSave = async () => {
    const normalizedName = brandName.trim().replace(/\s+/g, " ");
    if (!normalizedName) {
      toast.error("Informe o nome da marca.");
      return;
    }
    if (!currentCompanyId) {
      toast.error("Empresa não carregada. Tente novamente.");
      return;
    }

    setBusy(true);
    let uploadedPath: string | null = null;

    try {
      // Marca já tem logo no storage (URL pública) — apenas atualiza hidden_from_store
      if (logoUrl && !logoUrl.startsWith("data:")) {
        if (editingBrand?.logo?.id) {
          await supabase
            .from("brand_logos")
            .update({ hidden_from_store: hiddenFromStore })
            .eq("id", editingBrand.logo.id);
        } else {
          // Criar registro oculto para marca sem registro ainda
          const { error: insertError } = await supabase.from("brand_logos").insert({
            company_id: currentCompanyId,
            brand_name: normalizedName,
            logo_url: null,
            hidden_from_store: hiddenFromStore,
          });
          if (insertError) console.error("[BrandsPage] Erro ao criar oculta:", insertError);
        }
        if (hiddenFromStore) {
          toast.success(`"${normalizedName}" ocultada da loja virtual.`);
        } else {
          toast.success(`"${normalizedName}" voltará a aparecer na loja virtual.`);
        }
        closeDialog();
        await loadBrands();
        return;
      }

      // Novo upload (data URL)
      if (logoUrl) {
        applyOptimisticLogo(normalizedName, logoUrl);
        const contentType = dataUrlContentType(logoUrl);
        const extension = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
        const file = dataUrlToBlob(logoUrl);
        const fileId = editingBrand?.logo?.id ?? crypto.randomUUID();
        uploadedPath = `${currentCompanyId}/${fileId}-${Date.now()}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from("brand-logos")
          .upload(uploadedPath, file, {
            contentType,
            cacheControl: "31536000",
            upsert: false,
          });
        if (uploadError) throw new Error(`Não foi possível enviar a imagem: ${uploadError.message}`);
        await saveBrandLogo({
          data: {
            companyId: currentCompanyId,
            brandName: normalizedName,
            existingLogoId: editingBrand?.logo?.id,
            logoPath: uploadedPath,
            previousLogoUrl: editingBrand?.logo?.logo_url ?? undefined,
            hiddenFromStore: hiddenFromStore,
          },
        });
        if (hiddenFromStore) {
          toast.success(`"${normalizedName}" ocultada da loja virtual.`);
        } else {
          toast.success(editingBrand?.logo ? "Marca atualizada com sucesso." : "Logo adicionada com sucesso.");
        }
      } else if (editingBrand?.logo?.id) {
        // Tinha logo mas removeu — apenas atualiza hidden_from_store
        await supabase
          .from("brand_logos")
          .update({ hidden_from_store: hiddenFromStore })
          .eq("id", editingBrand.logo.id);
        if (hiddenFromStore) {
          toast.success(`"${normalizedName}" ocultada da loja virtual.`);
        } else {
          toast.success(`"${normalizedName}" voltará a aparecer na loja virtual.`);
        }
      } else if (!editingBrand?.logo?.id && hiddenFromStore) {
        // Sem logo, cria registro oculto
        const { error: insertError } = await supabase.from("brand_logos").insert({
          company_id: currentCompanyId,
          brand_name: normalizedName,
          logo_url: null,
          hidden_from_store: hiddenFromStore,
        });
        if (insertError) console.error("[BrandsPage] Erro ao criar oculta:", insertError);
        toast.success(`"${normalizedName}" ocultada da loja virtual.`);
      } else {
        toast.success("Marca atualizada com sucesso.");
      }

      closeDialog();
      await loadBrands();
    } catch (error) {
      console.error("[BrandsPage] Erro ao salvar logo:", error);
      if (uploadedPath) {
        const { error: cleanupError } = await supabase.storage.from("brand-logos").remove([uploadedPath]);
        if (cleanupError) console.error("[BrandsPage] Erro ao remover upload órfão:", cleanupError);
      }
      await loadBrands();
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteLogo = async (brand: MergedBrand) => {
    if (!brand.logo || !currentCompanyId) return;
    if (!window.confirm(`Remover a logo da marca "${brand.brandName}"?`)) return;

    setBusy(true);
    try {
      await deleteBrandLogo({
        data: {
          logoId: brand.logo.id,
          logoUrl: brand.logo.logo_url ?? undefined,
        },
      });
      setBrands((current) =>
        current.map((item) => (item.brandName === brand.brandName ? { ...item, logo: null } : item)),
      );
      toast.success("Logo removida.");
      await loadBrands();
    } catch (error) {
      console.error("[BrandsPage] Erro ao remover logo:", error);
      toast.error(error instanceof Error ? error.message : "Não foi possível remover a logo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <nav aria-label="breadcrumb" className="mb-6 flex items-center gap-2 text-sm text-muted-foreground">
        <Link to="/app/$slug/suppliers" params={{ slug }} className="transition-colors hover:text-foreground">
          Fornecedores
        </Link>
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
        <span className="font-medium text-foreground">Marcas</span>
      </nav>

      <header className="mb-8 flex flex-col gap-5 border-b border-border/70 pb-7 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-foreground text-background shadow-sm">
            <Tag className="h-5 w-5" />
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Vitrine da loja
            </p>
            <h1 className="text-3xl font-semibold tracking-[-0.04em] text-foreground sm:text-4xl">Marcas</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Gerencie as marcas dos seus produtos e personalize a vitrine da sua loja virtual
            </p>
          </div>
        </div>
        <div className="flex w-fit shrink-0 items-center gap-2 rounded-full border border-border/70 bg-secondary/70 px-4 py-2 text-sm font-medium text-secondary-foreground">
          <span className="text-base font-semibold tabular-nums text-foreground">{brands.length}</span>
          <span>{brands.length === 1 ? "marca cadastrada" : "marcas cadastradas"}</span>
        </div>
      </header>

      {loading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" role="status" aria-label="Carregando marcas">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="rounded-[28px] border border-border/60 bg-card p-3">
              <div className="aspect-[4/3] animate-pulse rounded-[20px] bg-muted" />
              <div className="mx-auto mt-4 h-4 w-2/3 animate-pulse rounded-full bg-muted" />
            </div>
          ))}
        </div>
      ) : loadError ? (
        <div className="rounded-[28px] border border-destructive/20 bg-card px-6 py-16 text-center shadow-sm">
          <ImageIcon className="mx-auto mb-4 h-7 w-7 text-destructive" />
          <p className="font-semibold text-foreground">{loadError}</p>
          <Button className="mt-5" variant="outline" onClick={() => void loadBrands()}>
            Tentar novamente
          </Button>
        </div>
      ) : brands.length === 0 ? (
        <div className="rounded-[28px] border border-dashed border-border bg-card/60 px-6 py-20 text-center">
          <div className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-secondary">
            <Tag className="h-6 w-6" />
          </div>
          <p className="text-lg font-semibold">Nenhuma marca encontrada</p>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
            Cadastre produtos com o campo da marca preenchido para começar sua vitrine.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {brands.map((brand) => {
            const imageUrl = logoSource(brand.logo);
            const key = normalizeBrandName(brand.brandName);
            return (
              <article
                key={key}
                role="button"
                tabIndex={0}
                onClick={() => openEdit(brand)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    openEdit(brand);
                  }
                }}
                className="group flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-[28px] border border-border/60 bg-card shadow-[0_1px_2px_rgba(0,0,0,0.02)] transition duration-300 hover:-translate-y-1 hover:border-foreground/15 hover:shadow-[0_18px_45px_rgba(15,23,42,0.10)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_top,var(--color-secondary),var(--color-card)_72%)] px-5">
                  {brand.logo && (
                    <div className="absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full bg-emerald-100 text-emerald-600 shadow-sm" title="Logo configurada" aria-label="Logo configurada">
                      <Check className="h-4 w-4" />
                    </div>
                  )}
                  <BrandLogoPreview source={imageUrl} brandName={brand.brandName} />
                </div>

                <div className="flex min-h-24 flex-1 flex-col px-4 pb-4 pt-4">
                  <p className="line-clamp-2 min-h-10 text-[15px] font-semibold leading-5 tracking-[-0.01em] text-foreground">
                    {brand.brandName}
                  </p>
                  <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                    <span className={`h-1.5 w-1.5 rounded-full ${brand.logo ? "bg-emerald-500" : "bg-amber-400"}`} />
                    {brand.logo ? "Logo configurada" : "Aguardando logo"}
                  </div>
                </div>

                <div className="flex items-center justify-center gap-1 border-t border-border/50 bg-background/70 px-3 py-2.5">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={(event) => {
                      event.stopPropagation();
                      openEdit(brand);
                    }}
                    className="h-9 w-9 rounded-full p-0 text-muted-foreground hover:bg-secondary hover:text-foreground"
                    title={brand.logo ? "Editar marca" : "Adicionar logo"}
                    aria-label={brand.logo ? `Editar ${brand.brandName}` : `Adicionar logo de ${brand.brandName}`}
                  >
                    {brand.logo ? <Pencil className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
                  </Button>
                  {brand.logo && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleDeleteLogo(brand);
                      }}
                      className="h-9 w-9 rounded-full p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      title="Remover logo"
                      aria-label={`Remover logo de ${brand.brandName}`}
                      disabled={busy}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={(open) => (open ? setDialogOpen(true) : closeDialog())}>
        <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto rounded-[28px] p-0 sm:rounded-[28px]">
          <div className="border-b border-border/70 px-6 py-5">
            <DialogHeader>
              <DialogTitle className="text-xl">{editingBrand?.logo ? "Editar marca" : "Adicionar logo"}</DialogTitle>
              <DialogDescription>
                Atualize a identidade da marca exibida na vitrine da sua loja virtual.
              </DialogDescription>
            </DialogHeader>
          </div>

          <div className="space-y-5 px-6 py-5">
            <div>
              <label htmlFor="brand-name" className="mb-2 block text-sm font-medium">Nome da marca</label>
              <Input id="brand-name" value={brandName} onChange={(event) => setBrandName(event.target.value)} placeholder="Ex.: Nike" />
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium">Fabricante ou fornecedor associado</label>
              <Select value={supplierId} onValueChange={setSupplierId}>
                <SelectTrigger className="h-11 rounded-xl">
                  <SelectValue placeholder="Selecione um fornecedor" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unlinked">Não associar</SelectItem>
                  {suppliers.map((supplier) => (
                    <SelectItem key={supplier.id} value={supplier.id}>{supplier.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1.5 text-xs text-muted-foreground">A associação permanente será salva quando o modelo de marcas oferecer este campo.</p>
            </div>

            <div>
              <label htmlFor="brand-notes" className="mb-2 block text-sm font-medium">Descrição ou observações</label>
              <Textarea id="brand-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Adicione uma observação sobre esta marca" className="min-h-24 resize-none rounded-xl" />
              <p className="mt-1.5 text-xs text-muted-foreground">As observações não são persistidas enquanto o banco não possuir um campo para elas.</p>
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium">Logo da marca</label>
              <div className="flex items-center gap-4 rounded-2xl border border-border/70 bg-secondary/30 p-4">
                <div className="relative grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-2xl border border-border bg-white">
                  {logoUrl ? <BrandLogoPreview source={logoUrl} brandName={brandName || "Marca"} /> : <ImageIcon className="h-8 w-8 text-muted-foreground/35" />}
                  {logoUrl && (
                    <button type="button" onClick={() => setLogoUrl(null)} className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-black/65 text-white transition hover:bg-black/80" title="Remover imagem" aria-label="Remover imagem selecionada">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleFileChange} />
                  <Button type="button" variant="outline" className="rounded-xl" onClick={() => fileInputRef.current?.click()} disabled={busy}>
                    <Upload className="mr-2 h-4 w-4" />{logoUrl ? "Trocar imagem" : "Selecionar imagem"}
                  </Button>
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">JPG, PNG ou WebP · máximo de 5 MB</p>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-2xl border border-border/70 bg-secondary/20 p-4">
              <div className="flex items-start gap-2.5">
                <Store className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />
                <div>
                  <p className="text-sm font-medium">Ocultar da loja virtual</p>
                  <p className="text-xs text-muted-foreground">Esta marca não aparece na vitrine "As melhores marcas estão aqui".</p>
                </div>
              </div>
              <Switch
                checked={hiddenFromStore}
                onCheckedChange={(v) => setHiddenFromStore(v)}
                disabled={busy}
              />
            </div>

            <div className="flex items-start gap-3 rounded-2xl bg-secondary/60 p-4 text-sm text-muted-foreground">
              <Store className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />
              Após salvar, a imagem será exibida imediatamente no card e sincronizada com a loja virtual.
            </div>
          </div>

          <DialogFooter className="border-t border-border/70 bg-background/70 px-6 py-4 sm:rounded-b-[28px]">
            <Button variant="ghost" onClick={closeDialog} disabled={busy}>Cancelar</Button>
            <Button onClick={() => void handleSave()} disabled={busy || !brandName.trim()} className="min-w-28">
              {busy ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Salvando</> : "Salvar alterações"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ImageCropDialog open={cropOpen} onOpenChange={setCropOpen} file={cropFile} onConfirm={(blob) => void handleCropConfirm(blob)} />
    </div>
  );
}

function BrandLogoPreview({ source, brandName }: { source: string | null; brandName: string }) {
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    setFailed(false);
    setRetry(0);
  }, [source]);

  if (!source || failed) {
    return (
      <div className="flex flex-col items-center gap-2 text-center">
        <ImageIcon className="h-8 w-8 text-muted-foreground/30" aria-hidden="true" />
        <span className="text-xs font-medium text-muted-foreground">Aguardando logo</span>
      </div>
    );
  }

  const separated = source.includes("?") ? "&" : "?";
  const imageSource = retry > 0 ? `${source}${separated}brand_logo_retry=${retry}` : source;

  return (
    <img
      src={imageSource}
      alt={`Logo da marca ${brandName}`}
      className="max-h-24 max-w-full object-contain transition duration-300 group-hover:scale-[1.035]"
      loading="lazy"
      onError={() => {
        if (retry === 0) setRetry(Date.now());
        else setFailed(true);
      }}
    />
  );
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Arquivo de imagem inválido."));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Falha ao ler arquivo."));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(",");
  if (comma === -1) throw new Error("Pré-visualização da imagem inválida.");

  const header = dataUrl.slice(0, comma);
  const base64 = dataUrl.slice(comma + 1);
  const contentType = dataUrlContentType(dataUrl);
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  void header;
  return new Blob([bytes], { type: contentType });
}

function dataUrlContentType(dataUrl: string): "image/jpeg" | "image/png" | "image/webp" {
  if (dataUrl.startsWith("data:image/png;base64,")) return "image/png";
  if (dataUrl.startsWith("data:image/webp;base64,")) return "image/webp";
  return "image/jpeg";
}
