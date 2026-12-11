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
  Search,
  Package,
  EyeOff,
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
  head: () => ({ meta: [
    { title: "Marcas — Uvendedor" },
    { name: "description", content: "Gerencie marcas, logos e a visibilidade dos produtos no CRM e na loja virtual." },
    { property: "og:title", content: "Marcas — Uvendedor" },
    { property: "og:description", content: "Gestão de marcas e visibilidade do catálogo da empresa." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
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
  productCount: number;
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
  const [allBrands, setAllBrands] = useState<MergedBrand[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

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
      setAllBrands([]);
      setSuppliers([]);
      setLoading(false);
      setLoadError(null);
      return;
    }

    setLoading(true);
    setLoadError(null);

    const [productsResult, logosResult, suppliersResult] = await Promise.all([
      supabase.rpc("company_brand_stats", { _company: currentCompanyId }),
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
      setAllBrands([]);
      setLoadError("Não foi possível carregar as marcas. Tente novamente.");
      setLoading(false);
      return;
    }

    const productBrands = (productsResult.data ?? []) as unknown as { brand: string; total: number; in_stock: number }[];
    const logos = (logosResult.data ?? []) as BrandLogo[];
    const productNames = new Map<string, string>();
    const stockByBrand = new Map<string, boolean>();
    const countByBrand = new Map<string, number>();

    for (const product of productBrands) {
      if (typeof product.brand !== "string") continue;
      const displayName = product.brand.trim().replace(/\s+/g, " ");
      const key = normalizeBrandName(displayName);
      if (!key) continue;
      if (!productNames.has(key)) productNames.set(key, displayName);
      if (product.in_stock > 0) stockByBrand.set(key, true);
      countByBrand.set(key, (countByBrand.get(key) ?? 0) + product.total);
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
          productCount: countByBrand.get(key) ?? 0,
        };
      })
      .sort((a, b) => a.brandName.localeCompare(b.brandName, "pt-BR"));

    setAllBrands(merged);
    setBrands(merged);
    setSuppliers((suppliersResult.data ?? []) as SupplierOption[]);
    setLoading(false);
  }, [currentCompanyId]);

  // Filter brands when search changes
  useEffect(() => {
    if (!searchQuery.trim()) {
      setBrands(allBrands);
      return;
    }
    const query = searchQuery.toLowerCase().trim();
    setBrands(
      allBrands.filter((brand) =>
        brand.brandName.toLowerCase().includes(query)
      )
    );
  }, [searchQuery, allBrands]);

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

    setAllBrands((current) => {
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
              productCount: editingBrand?.productCount ?? 0,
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
      if (logoUrl && !logoUrl.startsWith("data:")) {
        if (editingBrand?.logo?.id) {
          const { error } = await supabase
            .from("brand_logos")
            .update({ hidden_from_store: hiddenFromStore })
            .eq("id", editingBrand.logo.id)
            .eq("company_id", currentCompanyId);
          if (error) throw error;
        } else {
          const { error: insertError } = await supabase.from("brand_logos").insert({
            company_id: currentCompanyId,
            brand_name: normalizedName,
            logo_url: null,
            hidden_from_store: hiddenFromStore,
          });
          if (insertError) throw insertError;
        }
        if (hiddenFromStore) {
          toast.success(`"${normalizedName}" e seus produtos ocultados no CRM e na loja virtual.`);
        } else {
          toast.success(`"${normalizedName}" e seus produtos voltarão a aparecer no CRM e na loja virtual, exceto produtos ocultados individualmente.`);
        }
        closeDialog();
        await loadBrands();
        return;
      }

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
          toast.success(`"${normalizedName}" e seus produtos ocultados no CRM e na loja virtual.`);
        } else {
          toast.success(editingBrand?.logo ? "Marca atualizada com sucesso." : "Logo adicionada com sucesso.");
        }
      } else if (editingBrand?.logo?.id) {
        const { error } = await supabase
          .from("brand_logos")
          .update({ hidden_from_store: hiddenFromStore })
          .eq("id", editingBrand.logo.id)
          .eq("company_id", currentCompanyId);
        if (error) throw error;
        if (hiddenFromStore) {
          toast.success(`"${normalizedName}" e seus produtos ocultados no CRM e na loja virtual.`);
        } else {
          toast.success(`"${normalizedName}" e seus produtos voltarão a aparecer no CRM e na loja virtual, exceto produtos ocultados individualmente.`);
        }
      } else if (!editingBrand?.logo?.id && hiddenFromStore) {
        const { error: insertError } = await supabase.from("brand_logos").insert({
          company_id: currentCompanyId,
          brand_name: normalizedName,
          logo_url: null,
          hidden_from_store: hiddenFromStore,
        });
        if (insertError) throw insertError;
        toast.success(`"${normalizedName}" e seus produtos ocultados no CRM e na loja virtual.`);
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
      setAllBrands((current) =>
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

  const brandsWithLogo = allBrands.filter((b) => b.logo).length;
  const brandsWithoutLogo = allBrands.length - brandsWithLogo;

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <nav aria-label="breadcrumb" className="mb-6 flex items-center gap-2 text-sm text-muted-foreground">
        <Link to="/app/$slug/suppliers" params={{ slug }} className="transition-colors hover:text-foreground">
          Fornecedores
        </Link>
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
        <span className="font-medium text-foreground">Marcas</span>
      </nav>

      <header className="mb-8 flex flex-col gap-5 border-b border-border/70 pb-7 sm:flex-row sm:items-start sm:justify-between">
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
      </header>

      {/* Stats Cards */}
      <div className="mb-6 grid grid-cols-3 gap-3">
        <div className="rounded-xl border border-border/60 bg-card p-4">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
              <Tag className="h-5 w-5" />
            </div>
            <div>
              <p className="text-2xl font-bold">{allBrands.length}</p>
              <p className="text-xs text-muted-foreground">Marcas</p>
            </div>
          </div>
        </div>
        <div className="rounded-xl border border-border/60 bg-card p-4">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-lg bg-emerald-500/10 text-emerald-600">
              <Check className="h-5 w-5" />
            </div>
            <div>
              <p className="text-2xl font-bold">{brandsWithLogo}</p>
              <p className="text-xs text-muted-foreground">Com logo</p>
            </div>
          </div>
        </div>
        <div className="rounded-xl border border-border/60 bg-card p-4">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-lg bg-amber-500/10 text-amber-600">
              <ImageIcon className="h-5 w-5" />
            </div>
            <div>
              <p className="text-2xl font-bold">{brandsWithoutLogo}</p>
              <p className="text-xs text-muted-foreground">Sem logo</p>
            </div>
          </div>
        </div>
      </div>

      {/* Search */}
      {allBrands.length > 0 && (
        <div className="mb-6">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Buscar marcas..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-11 rounded-xl pl-10"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 hover:bg-muted"
              >
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            )}
          </div>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" role="status" aria-label="Carregando marcas">
          {Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className="rounded-[20px] border border-border/60 bg-card p-3">
              <div className="aspect-square animate-pulse rounded-[16px] bg-muted" />
              <div className="mt-3 h-4 w-2/3 animate-pulse rounded-full bg-muted" />
              <div className="mt-2 h-3 w-1/2 animate-pulse rounded-full bg-muted" />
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
          <p className="text-lg font-semibold">
            {searchQuery ? "Nenhuma marca encontrada" : "Nenhuma marca encontrada"}
          </p>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
            {searchQuery
              ? `Não encontramos marcas correspondentes a "${searchQuery}"`
              : allBrands.length === 0
              ? "Cadastre produtos com o campo da marca preenchido para começar sua vitrine."
              : "Limpe a busca para ver todas as marcas."}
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
                className="group relative flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-2xl border border-border/60 bg-card shadow-[0_1px_2px_rgba(0,0,0,0.02)] transition-all duration-300 hover:-translate-y-1 hover:border-foreground/15 hover:shadow-[0_18px_45px_rgba(15,23,42,0.10)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                {/* Status badge */}
                <div className="absolute right-2 top-2 z-10 flex items-center gap-1">
                  {brand.logo?.hidden_from_store && (
                    <div
                      className="flex h-6 items-center gap-1 rounded-full bg-amber-500 px-2 text-[10px] font-semibold uppercase tracking-wide text-white shadow-sm"
                      title="Marca oculta: os produtos dela não aparecem no CRM nem na loja virtual"
                    >
                      <EyeOff className="h-3 w-3" />
                      Oculta
                    </div>
                  )}
                  {brand.logo ? (
                    <div className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white shadow-sm" title="Logo configurada">
                      <Check className="h-3.5 w-3.5" />
                    </div>
                  ) : (
                    <div className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-400 text-white shadow-sm" title="Sem logo">
                      <ImageIcon className="h-3.5 w-3.5" />
                    </div>
                  )}
                </div>

                <div className="flex aspect-square items-center justify-center overflow-hidden bg-gradient-to-br from-secondary/50 to-muted/30 p-4">
                  {brand.logo && imageUrl ? (
                    <img
                      src={imageUrl}
                      alt={`Logo ${brand.brandName}`}
                      className="max-h-20 max-w-full object-contain transition-transform duration-300 group-hover:scale-110"
                      loading="lazy"
                      onError={(e) => {
                        (e.target as HTMLImageElement).style.display = "none";
                      }}
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-center">
                      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-muted/50">
                        <Tag className="h-6 w-6 text-muted-foreground/40" />
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-1 flex-col p-3">
                  <h3 className="line-clamp-2 text-sm font-semibold leading-tight tracking-[-0.01em] text-foreground">
                    {brand.brandName}
                  </h3>
                  <div className="mt-auto flex items-center gap-2 pt-2">
                    <div className={`h-1.5 w-1.5 rounded-full ${brand.hasStock ? "bg-emerald-500" : "bg-muted-foreground/30"}`} />
                    <span className="text-xs text-muted-foreground">
                      {brand.hasStock ? "Em estoque" : "Sem estoque"}
                      {brand.productCount > 0 && ` · ${brand.productCount} prod.`}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-center gap-1 border-t border-border/50 bg-muted/30 p-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={(event) => {
                      event.stopPropagation();
                      openEdit(brand);
                    }}
                    className="h-8 w-8 rounded-full p-0 text-muted-foreground hover:bg-background hover:text-foreground"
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
                      className="h-8 w-8 rounded-full p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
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
        <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto rounded-2xl p-0 sm:rounded-2xl">
          <div className="border-b border-border/70 px-6 py-5">
            <DialogHeader>
              <DialogTitle className="text-xl">
                {editingBrand?.logo ? "Editar marca" : "Adicionar logo"}
              </DialogTitle>
              <DialogDescription>
                Atualize a identidade da marca exibida na vitrine da sua loja virtual.
              </DialogDescription>
            </DialogHeader>
          </div>

          <div className="grid gap-5 px-6 py-5 sm:grid-cols-[1fr_200px]">
            <div className="space-y-5">
              <div>
                <label htmlFor="brand-name" className="mb-2 block text-sm font-medium">
                  Nome da marca
                </label>
                <Input
                  id="brand-name"
                  value={brandName}
                  onChange={(event) => setBrandName(event.target.value)}
                  placeholder="Ex.: Nike"
                />
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium">
                  Fabricante ou fornecedor associado
                </label>
                <Select value={supplierId} onValueChange={setSupplierId}>
                  <SelectTrigger className="h-11 rounded-xl">
                    <SelectValue placeholder="Selecione um fornecedor" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unlinked">Não associar</SelectItem>
                    {suppliers.map((supplier) => (
                      <SelectItem key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label htmlFor="brand-notes" className="mb-2 block text-sm font-medium">
                  Descrição ou observações
                </label>
                <Textarea
                  id="brand-notes"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Adicione uma observação sobre esta marca"
                  className="min-h-20 resize-none rounded-xl"
                />
              </div>

              <div className="flex items-center justify-between rounded-xl border border-border/70 bg-secondary/20 p-4">
                <div className="flex items-start gap-2.5">
                  <Store className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />
                  <div>
                    <p className="text-sm font-medium">Ocultar marca e produtos</p>
                    <p className="text-xs text-muted-foreground">
                      Oculta esta marca das pesquisas e todos os seus produtos no CRM e na loja virtual.
                    </p>
                  </div>
                </div>
                <Switch aria-label="Ocultar marca e produtos" checked={hiddenFromStore} onCheckedChange={(v) => setHiddenFromStore(v)} disabled={busy} />
              </div>
            </div>

            <div className="flex flex-col items-center">
              <label className="mb-2 w-full text-sm font-medium">Logo da marca</label>
              <div className="relative w-full">
                <div className="relative grid aspect-square place-items-center overflow-hidden rounded-2xl border-2 border-dashed border-border bg-secondary/30">
                  {logoUrl ? (
                    <img
                      src={logoUrl}
                      alt="Preview"
                      className="h-full w-full object-contain p-2"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-center p-4">
                      <div className="grid h-12 w-12 place-items-center rounded-xl bg-muted">
                        <ImageIcon className="h-6 w-6 text-muted-foreground/50" />
                      </div>
                      <span className="text-xs text-muted-foreground">Sem logo</span>
                    </div>
                  )}
                  {logoUrl && (
                    <button
                      type="button"
                      onClick={() => setLogoUrl(null)}
                      className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-black/65 text-white transition hover:bg-black/80"
                      title="Remover imagem"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handleFileChange}
                />
                <Button
                  type="button"
                  variant={logoUrl ? "outline" : "default"}
                  className="mt-3 w-full rounded-xl"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={busy}
                >
                  <Upload className="mr-2 h-4 w-4" />
                  {logoUrl ? "Trocar" : "Selecionar"}
                </Button>
                <p className="mt-2 text-center text-xs text-muted-foreground">
                  JPG, PNG ou WebP · máx. 5 MB
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-xl bg-secondary/60 mx-6 mb-5 p-4 text-sm text-muted-foreground">
            <Store className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />
            Após salvar, a imagem será exibida imediatamente no card e sincronizada com a loja virtual.
          </div>

          <DialogFooter className="border-t border-border/70 bg-background/70 px-6 py-4 sm:rounded-b-2xl">
            <Button variant="ghost" onClick={closeDialog} disabled={busy}>
              Cancelar
            </Button>
            <Button onClick={() => void handleSave()} disabled={busy || !brandName.trim()} className="min-w-28">
              {busy ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Salvando
                </>
              ) : (
                "Salvar alterações"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ImageCropDialog
        open={cropOpen}
        onOpenChange={setCropOpen}
        file={cropFile}
        onConfirm={(blob) => void handleCropConfirm(blob)}
      />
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
