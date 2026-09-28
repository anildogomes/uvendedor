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
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { saveBrandLogo, deleteBrandLogo } from "@/lib/brand-logo.functions";
import { Button } from "@/components/ui/button";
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
  created_at: string;
  updated_at: string | null;
};

type ProductBrandRow = {
  brand: string | null;
  stock: number | null;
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
  if (!logo?.logo_url) return null;

  const cacheVersion = logo.updated_at ?? logo.created_at;
  if (!cacheVersion) return logo.logo_url;

  try {
    const url = new URL(logo.logo_url);
    url.searchParams.set("v", cacheVersion);
    return url.toString();
  } catch {
    const separator = logo.logo_url.includes("?") ? "&" : "?";
    return `${logo.logo_url}${separator}v=${encodeURIComponent(cacheVersion)}`;
  }
}

function retryLogoSource(url: string, attempt: number): string {
  if (attempt > 1) return url;
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}brand_logo_retry=${Date.now()}`;
}

function BrandsPage() {
  const { slug } = Route.useParams();
  const { currentCompanyId } = useAuth();
  const loadRequestRef = useRef(0);

  const [brands, setBrands] = useState<MergedBrand[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<MergedBrand | null>(null);
  const [brandName, setBrandName] = useState("");
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [cropFile, setCropFile] = useState<File | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadBrands = useCallback(async () => {
    const requestId = ++loadRequestRef.current;
    if (!currentCompanyId) {
      setBrands([]);
      setLoading(false);
      setLoadError(null);
      return;
    }

    setLoading(true);
    setLoadError(null);

    const [productsResult, logosResult] = await Promise.all([
      supabase
        .from("products")
        .select("brand, stock")
        .eq("company_id", currentCompanyId)
        .not("brand", "is", null)
        .not("brand", "eq", ""),
      supabase
        .from("brand_logos")
        .select("id, company_id, brand_name, logo_url, created_by, created_at, updated_at")
        .eq("company_id", currentCompanyId)
        .order("brand_name"),
    ]);

    if (requestId !== loadRequestRef.current) return;

    if (productsResult.error) {
      console.error("[BrandsPage] Erro ao carregar produtos:", productsResult.error);
    }
    if (logosResult.error) {
      console.error("[BrandsPage] Erro ao carregar logos:", logosResult.error);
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
      const hasStock = product.stock == null || Number(product.stock) > 0;
      if (hasStock) stockByBrand.set(key, true);
    }

    const logoByBrand = new Map<string, BrandLogo>();
    for (const logo of logos) {
      if (typeof logo.brand_name !== "string") continue;
      const key = normalizeBrandName(logo.brand_name);
      if (!key) continue;
      const current = logoByBrand.get(key);
      if (!current || current.updated_at < logo.updated_at) logoByBrand.set(key, logo);
    }

    const allKeys = new Set([...productNames.keys(), ...logoByBrand.keys()]);
    const merged: MergedBrand[] = Array.from(allKeys)
      .map((key) => ({
        brandName: productNames.get(key) ?? logoByBrand.get(key)!.brand_name.trim(),
        logo: logoByBrand.get(key) ?? null,
        hasStock: stockByBrand.get(key) ?? false,
      }))
      .sort((a, b) => a.brandName.localeCompare(b.brandName, "pt-BR"));

    setBrands(merged);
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
        () => {
          void loadBrands();
        },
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
    setDialogOpen(true);
  };

  const closeDialog = () => {
    if (busy) return;
    setDialogOpen(false);
    setEditingBrand(null);
    setBrandName("");
    setLogoUrl(null);
    setCropFile(null);
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (file.size > MAX_SIZE) {
      toast.error("Imagem muito grande. Máximo 5MB.");
      return;
    }
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      toast.error("Selecione uma imagem JPG, PNG ou WebP.");
      return;
    }

    setCropFile(file);
    setCropOpen(true);
  };

  const handleCropConfirm = async (blob: Blob) => {
    setCropOpen(false);
    if (!blob) return;
    try {
      setLogoUrl(await blobToDataUrl(blob));
    } catch (error) {
      console.error("[BrandsPage] Erro ao gerar preview:", error);
      toast.error("Não foi possível gerar a pré-visualização da imagem.");
    }
  };

  const handleSave = async () => {
    if (!brandName.trim()) {
      toast.error("Informe o nome da marca.");
      return;
    }
    if (!logoUrl) {
      toast.error("Selecione uma imagem.");
      return;
    }
    if (!currentCompanyId) {
      toast.error("Empresa não carregada. Tente novamente.");
      return;
    }

    setBusy(true);
    try {
      const base64 = dataUrlToBase64(logoUrl);
      const contentType = dataUrlContentType(logoUrl);
      const filename = `logo.${contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg"}`;

      await saveBrandLogo({
        companyId: currentCompanyId,
        brandName: brandName.trim().replace(/\s+/g, " "),
        existingLogoId: editingBrand?.logo?.id,
        dataBase64: base64,
        filename,
        contentType,
      });

      toast.success(editingBrand?.logo ? "Logo atualizada." : "Logo cadastrada.");
      setDialogOpen(false);
      setEditingBrand(null);
      setBrandName("");
      setLogoUrl(null);
      await loadBrands();
    } catch (error) {
      console.error("[BrandsPage] Erro ao salvar logo:", error);
      toast.error(error instanceof Error ? error.message : "Erro ao salvar a logo.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteLogo = async (brand: MergedBrand) => {
    if (!brand.logo || !currentCompanyId) return;
    if (!window.confirm(`Remover o logo da marca "${brand.brandName}"?`)) return;

    setBusy(true);
    try {
      await deleteBrandLogo({
        logoId: brand.logo.id,
        logoUrl: brand.logo.logo_url ?? undefined,
      });
      toast.success("Logo removida.");
      await loadBrands();
    } catch (error) {
      console.error("[BrandsPage] Erro ao remover logo:", error);
      toast.error(error instanceof Error ? error.message : "Erro ao remover a logo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-3 py-4 sm:px-6 sm:py-6">
      <nav aria-label="breadcrumb" className="mb-3 flex items-center gap-1 text-xs text-muted-foreground">
        <Link to="/app/$slug/suppliers" params={{ slug }} className="hover:text-foreground">Fornecedores</Link>
        <ChevronRight className="h-3 w-3" />
        <span className="text-foreground">Marcas</span>
      </nav>

      <header className="relative mb-6 overflow-hidden rounded-2xl border border-border/80 bg-gradient-to-br from-card via-card to-primary/[0.06] px-5 py-5 shadow-sm sm:px-6 sm:py-6">
        <div className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-primary/10 blur-2xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-sm">
              <Tag className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="mb-1 text-xs font-semibold uppercase tracking-[0.16em] text-primary">
                Fornecedores
              </p>
              <h1 className="truncate text-2xl font-semibold tracking-tight sm:text-3xl">
                Marcas
              </h1>
              <p className="mt-1 max-w-xl text-sm leading-5 text-muted-foreground">
                Gerencie as marcas dos seus produtos e personalize a vitrine da sua loja virtual.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 self-start rounded-xl border border-primary/15 bg-background/80 px-3 py-2 text-sm shadow-sm backdrop-blur sm:self-auto">
            <span className="font-semibold text-primary">{brands.length}</span>
            <span className="text-muted-foreground">
              {brands.length === 1 ? "marca cadastrada" : "marcas cadastradas"}
            </span>
          </div>
        </div>
      </header>

      {loading ? (
        <div
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
          role="status"
          aria-label="Carregando marcas"
        >
          {Array.from({ length: 6 }).map((_, index) => (
            <div
              key={index}
              className="h-64 animate-pulse rounded-2xl border border-border/70 bg-card p-4"
            >
              <div className="mb-4 h-32 rounded-xl bg-muted" />
              <div className="mx-auto h-4 w-2/3 rounded-full bg-muted" />
              <div className="mx-auto mt-3 h-3 w-1/2 rounded-full bg-muted/70" />
            </div>
          ))}
        </div>
      ) : loadError ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-destructive/20 bg-card px-5 py-16 text-center shadow-sm">
          <div className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-destructive/10 text-destructive">
            <ImageIcon className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-base font-semibold text-foreground">{loadError}</p>
          <p className="mb-5 mt-1 max-w-sm text-sm text-muted-foreground">
            Verifique sua conexão e tente carregar as marcas novamente.
          </p>
          <Button size="sm" variant="outline" onClick={() => void loadBrands()}>
            Tentar novamente
          </Button>
        </div>
      ) : brands.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/60 px-5 py-20 text-center">
          <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary">
            <Tag className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="text-base font-semibold">Nenhuma marca encontrada</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Cadastre produtos com a marca preenchida para que elas apareçam automaticamente nesta página.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {brands.map((brand) => {
            const imageUrl = logoSource(brand.logo);
            const brandKey = normalizeBrandName(brand.brandName);

            return (
              <article
                key={brandKey}
                className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border/80 bg-card text-center shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-lg focus-within:border-primary/30"
              >
                <div className="relative flex h-32 items-center justify-center overflow-hidden border-b border-border/60 bg-gradient-to-br from-muted/35 to-background px-3">
                  <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/20 to-transparent" />
                  {brand.hasStock && (
                    <div
                      className="absolute right-2.5 top-2.5 grid h-6 w-6 place-items-center rounded-full bg-emerald-100 text-emerald-600 shadow-sm"
                      title="Marca com estoque"
                      aria-label="Marca com estoque"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </div>
                  )}

                  {imageUrl ? (
                    <img
                      src={imageUrl}
                      alt={`Logo da marca ${brand.brandName}`}
                      className="max-h-20 max-w-full object-contain transition-transform duration-200 group-hover:scale-[1.04]"
                      loading="lazy"
                      onError={(event) => {
                        const image = event.currentTarget;
                        if (image.dataset.retry !== "true") {
                          image.dataset.retry = "true";
                          image.src = retryLogoSource(image.src, 1);
                          return;
                        }
                        image.style.display = "none";
                      }}
                    />
                  ) : (
                    <span className="line-clamp-2 px-2 text-sm font-semibold text-muted-foreground">
                      {brand.brandName}
                    </span>
                  )}
                </div>

                <div className="flex min-h-20 flex-1 flex-col px-3 py-3">
                  <p className="line-clamp-2 min-h-10 text-sm font-semibold leading-5 text-foreground">
                    {brand.brandName}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {brand.logo ? "Logo configurada" : "Aguardando logo"}
                  </p>
                </div>

                <div className="flex items-center justify-center gap-1 border-t border-border/60 bg-muted/20 px-2 py-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => openEdit(brand)}
                    className="h-8 w-8 rounded-lg p-0 text-muted-foreground hover:bg-primary/10 hover:text-primary"
                    title={brand.logo ? "Trocar logo" : "Adicionar logo"}
                    aria-label={brand.logo ? `Trocar logo de ${brand.brandName}` : `Adicionar logo de ${brand.brandName}`}
                  >
                    {brand.logo ? <Pencil className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
                  </Button>
                  {brand.logo && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleDeleteLogo(brand)}
                      className="h-8 w-8 rounded-lg p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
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

      <Dialog open={dialogOpen} onOpenChange={(open) => open ? setDialogOpen(true) : closeDialog()}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingBrand?.logo ? "Trocar logo" : "Adicionar logo"}</DialogTitle>
            <DialogDescription>Adicione ou substitua a logo da marca.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="relative flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/50">
                {logoUrl ? (
                  <img src={logoUrl} alt="Pré-visualização da logo" className="max-h-full max-w-full object-contain" />
                ) : (
                  <ImageIcon className="h-8 w-8 text-muted-foreground/40" aria-hidden="true" />
                )}
                {logoUrl && (
                  <button type="button" onClick={() => setLogoUrl(null)} className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80" title="Remover pré-visualização" aria-label="Remover imagem selecionada">
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleFileChange} />
                <Button type="button" variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={busy}>
                  <Upload className="mr-1 h-4 w-4" />{logoUrl ? "Trocar imagem" : "Upload"}
                </Button>
                <p className="mt-1 text-xs text-muted-foreground">JPG, PNG ou WebP · máx. 5MB</p>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium">Marca</label>
              <div className="rounded-md border bg-muted/50 px-3 py-2 text-sm">{brandName}</div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={closeDialog} disabled={busy}>Cancelar</Button>
            <Button onClick={() => void handleSave()} disabled={busy || !logoUrl}>
              {busy ? <><Loader2 className="mr-1 h-4 w-4 animate-spin" /> Salvando...</> : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ImageCropDialog open={cropOpen} onOpenChange={setCropOpen} file={cropFile} onConfirm={(blob) => void handleCropConfirm(blob)} />
    </div>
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

function dataUrlToBase64(dataUrl: string): string {
  const comma = dataUrl.indexOf(",");
  if (comma === -1) throw new Error("Pré-visualização da imagem inválida.");
  return dataUrl.slice(comma + 1);
}

function dataUrlContentType(dataUrl: string): "image/jpeg" | "image/png" | "image/webp" {
  if (dataUrl.startsWith("data:image/png;base64,")) return "image/png";
  if (dataUrl.startsWith("data:image/webp;base64,")) return "image/webp";
  return "image/jpeg";
}
