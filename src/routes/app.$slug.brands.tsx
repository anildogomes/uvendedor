import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Tag,
  Pencil,
  Trash2,
  Upload,
  X,
  ChevronRight,
  ArrowLeft,
  ImageIcon,
  Loader2,
  Check,
  Store,
  Search,
  Package,
  EyeOff,
  Eye,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { saveBrandLogo, deleteBrandLogo } from "@/lib/brand-logo.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { ImageCropDialog } from "@/components/image-crop-dialog";
import { cn } from "@/lib/utils";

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

type MergedBrand = {
  brandName: string;
  logo: BrandLogo | null;
  hasStock: boolean;
  productCount: number;
};

type BrandFilter = "todas" | "com-logo" | "sem-logo" | "ocultas";

const FILTERS: { id: BrandFilter; label: string }[] = [
  { id: "todas", label: "Todas" },
  { id: "com-logo", label: "Com logo" },
  { id: "sem-logo", label: "Sem logo" },
  { id: "ocultas", label: "Ocultas" },
];

const MAX_SIZE = 5 * 1024 * 1024;

function normalizeBrandName(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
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

  const [allBrands, setAllBrands] = useState<MergedBrand[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<BrandFilter>("todas");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<MergedBrand | null>(null);
  const [brandName, setBrandName] = useState("");
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [hiddenFromStore, setHiddenFromStore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [cropOpen, setCropOpen] = useState(false);

  const loadBrands = useCallback(async () => {
    const requestId = ++loadRequestRef.current;
    if (!currentCompanyId) {
      setAllBrands([]);
      setLoading(false);
      setLoadError(null);
      return;
    }

    setLoading(true);
    setLoadError(null);

    const [productsResult, logosResult] = await Promise.all([
      supabase.rpc("company_brand_stats", { _company: currentCompanyId }),
      supabase
        .from("brand_logos")
        .select("id, company_id, brand_name, logo_url, created_by, created_at, updated_at, hidden_from_store")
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

  const brandsWithLogo = useMemo(() => allBrands.filter((brand) => brand.logo).length, [allBrands]);
  const brandsWithoutLogo = allBrands.length - brandsWithLogo;
  const hiddenCount = useMemo(
    () => allBrands.filter((brand) => brand.logo?.hidden_from_store).length,
    [allBrands],
  );

  const visibleBrands = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase("pt-BR");
    return allBrands.filter((brand) => {
      if (query && !brand.brandName.toLocaleLowerCase("pt-BR").includes(query)) return false;
      if (filter === "com-logo" && !brand.logo) return false;
      if (filter === "sem-logo" && brand.logo) return false;
      if (filter === "ocultas" && !brand.logo?.hidden_from_store) return false;
      return true;
    });
  }, [allBrands, filter, searchQuery]);

  const filterCount = (id: BrandFilter): number => {
    if (id === "todas") return allBrands.length;
    if (id === "com-logo") return brandsWithLogo;
    if (id === "sem-logo") return brandsWithoutLogo;
    return hiddenCount;
  };

  const openEdit = (brand: MergedBrand) => {
    setEditingBrand(brand);
    setBrandName(brand.brandName);
    setLogoUrl(logoSource(brand.logo));
    setHiddenFromStore(brand.logo?.hidden_from_store ?? false);
    setDialogOpen(true);
  };

  const openCreate = () => {
    setEditingBrand(null);
    setBrandName("");
    setLogoUrl(null);
    setHiddenFromStore(false);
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
    if (!editingBrand && !logoUrl) {
      toast.error("Selecione uma logo para criar a marca.");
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
          toast.success(editingBrand?.logo ? "Marca atualizada com sucesso." : "Marca adicionada com sucesso.");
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
      } else if (hiddenFromStore) {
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

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-24 pt-6 sm:px-6">
      {/* Breadcrumb */}
      <nav aria-label="breadcrumb" className="mb-4 flex items-center gap-1.5 text-sm text-muted-foreground">
        <Link to="/app/$slug/produtos" params={{ slug }} className="transition-colors hover:text-foreground">
          Produtos
        </Link>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <Link to="/app/$slug/suppliers" params={{ slug }} className="transition-colors hover:text-foreground">
          Fornecedores
        </Link>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="font-medium text-foreground">Marcas</span>
      </nav>

      {/* Header */}
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <Link
            to="/app/$slug/produtos"
            params={{ slug }}
            aria-label="Voltar para Produtos"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#0a84ff] text-white shadow-[0_6px_16px_rgba(10,132,255,0.4)] transition active:scale-95 active:bg-[#0071e3] xl:hidden"
          >
            <ArrowLeft className="h-6 w-6 stroke-[2.5]" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">Marcas</h1>
            <p className="mt-1 max-w-xl text-sm leading-6 text-muted-foreground">
              Gerencie as marcas dos seus produtos e personalize a vitrine da sua loja virtual.
            </p>
          </div>
        </div>
        <Button onClick={openCreate} className="shrink-0 gap-2 self-start">
          <Plus className="h-4 w-4" />
          Nova marca
        </Button>
      </header>

      {/* Stats */}
      <section className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Resumo das marcas">
        <StatCard
          icon={<Tag className="h-4 w-4" />}
          tone="primary"
          value={allBrands.length}
          label="Marcas"
          onClick={() => setFilter("todas")}
          active={filter === "todas"}
        />
        <StatCard
          icon={<Check className="h-4 w-4" />}
          tone="emerald"
          value={brandsWithLogo}
          label="Com logo"
          onClick={() => setFilter("com-logo")}
          active={filter === "com-logo"}
        />
        <StatCard
          icon={<ImageIcon className="h-4 w-4" />}
          tone="amber"
          value={brandsWithoutLogo}
          label="Sem logo"
          onClick={() => setFilter("sem-logo")}
          active={filter === "sem-logo"}
        />
        <StatCard
          icon={<EyeOff className="h-4 w-4" />}
          tone="slate"
          value={hiddenCount}
          label="Ocultas"
          onClick={() => setFilter("ocultas")}
          active={filter === "ocultas"}
        />
      </section>

      {/* Toolbar */}
      <section className="mb-5 space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Buscar marcas"
            placeholder="Buscar marcas..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="h-11 pl-10 pr-10"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Limpar busca"
              onClick={() => setSearchQuery("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground transition hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Filtrar marcas">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={filter === item.id}
              onClick={() => setFilter(item.id)}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-medium transition",
                filter === item.id
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-card text-muted-foreground hover:border-foreground/20 hover:text-foreground",
              )}
            >
              {item.label}
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[11px] tabular-nums",
                  filter === item.id ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground",
                )}
              >
                {filterCount(item.id)}
              </span>
            </button>
          ))}
        </div>
      </section>

      {loading ? (
        <div
          className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 sm:grid-cols-3 lg:grid-cols-4"
          role="status"
          aria-label="Carregando marcas"
        >
          {Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className="rounded-xl border bg-card p-3">
              <div className="aspect-[4/3] animate-pulse rounded-lg bg-muted" />
              <div className="mt-3 h-4 w-2/3 animate-pulse rounded-full bg-muted" />
              <div className="mt-2 h-3 w-1/2 animate-pulse rounded-full bg-muted" />
            </div>
          ))}
        </div>
      ) : loadError ? (
        <div className="rounded-xl border border-destructive/20 bg-card px-6 py-16 text-center">
          <ImageIcon className="mx-auto mb-4 h-7 w-7 text-destructive" />
          <p className="font-semibold text-foreground">{loadError}</p>
          <Button className="mt-5" variant="outline" onClick={() => void loadBrands()}>
            Tentar novamente
          </Button>
        </div>
      ) : visibleBrands.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-card/60 px-6 py-16 text-center">
          <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-xl bg-muted">
            <Tag className="h-6 w-6 text-muted-foreground/50" />
          </div>
          <p className="font-semibold text-foreground">
            {searchQuery || filter !== "todas" ? "Nenhuma marca encontrada" : "Nenhuma marca cadastrada"}
          </p>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
            {searchQuery
              ? `Não encontramos marcas correspondentes a "${searchQuery}".`
              : filter !== "todas"
              ? "Nenhuma marca neste filtro. Escolha outro filtro para ver todas."
              : "Cadastre produtos com o campo da marca preenchido ou adicione uma nova marca para começar."}
          </p>
          {!searchQuery && filter === "todas" && (
            <Button className="mt-5 gap-2" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Adicionar marca
            </Button>
          )}
        </div>
      ) : (
        <>
          <p className="mb-3 text-sm text-muted-foreground">
            {visibleBrands.length} {visibleBrands.length === 1 ? "marca" : "marcas"}
            {searchQuery ? ` para "${searchQuery}"` : ""}
          </p>
          <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {visibleBrands.map((brand) => {
              const imageUrl = logoSource(brand.logo);
              const key = normalizeBrandName(brand.brandName);
              const isHidden = Boolean(brand.logo?.hidden_from_store);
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
                  aria-label={`Editar marca ${brand.brandName}`}
                  className="group relative flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-xl border bg-card transition hover:border-foreground/20 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  <div className="flex aspect-[4/3] items-center justify-center overflow-hidden bg-muted/40 p-4">
                    {brand.logo && imageUrl ? (
                      <img
                        src={imageUrl}
                        alt={`Logo ${brand.brandName}`}
                        className="max-h-16 max-w-full object-contain transition-transform duration-300 group-hover:scale-105"
                        loading="lazy"
                        onError={(event) => {
                          (event.target as HTMLImageElement).style.display = "none";
                        }}
                      />
                    ) : (
                      <div className="grid h-12 w-12 place-items-center rounded-xl bg-background">
                        <Tag className="h-5 w-5 text-muted-foreground/40" />
                      </div>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col gap-2 p-3">
                    <div className="flex items-start gap-2">
                      <h3 className="line-clamp-2 min-w-0 flex-1 text-sm font-semibold leading-tight text-foreground">
                        {brand.brandName}
                      </h3>
                      {isHidden && (
                        <span
                          title="Marca oculta: os produtos dela não aparecem no CRM nem na loja virtual"
                          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400"
                        >
                          <EyeOff className="h-3 w-3" />
                          Oculta
                        </span>
                      )}
                    </div>

                    <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className={cn(
                            "h-1.5 w-1.5 rounded-full",
                            brand.hasStock ? "bg-emerald-500" : "bg-muted-foreground/30",
                          )}
                        />
                        {brand.hasStock ? "Em estoque" : "Sem estoque"}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Package className="h-3.5 w-3.5" />
                        {brand.productCount} {brand.productCount === 1 ? "produto" : "produtos"}
                      </span>
                      {brand.logo ? (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                          <Check className="h-3.5 w-3.5" />
                          Logo ok
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <ImageIcon className="h-3.5 w-3.5" />
                          Sem logo
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 border-t bg-muted/30 p-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={(event) => {
                        event.stopPropagation();
                        openEdit(brand);
                      }}
                      className="h-8 flex-1 gap-1.5 text-xs"
                    >
                      {brand.logo ? <Pencil className="h-3.5 w-3.5" /> : <Upload className="h-3.5 w-3.5" />}
                      {brand.logo ? "Editar" : "Logo"}
                    </Button>
                    {brand.logo && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleDeleteLogo(brand);
                        }}
                        className="h-8 w-8 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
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
        </>
      )}

      <Dialog open={dialogOpen} onOpenChange={(open) => (open ? setDialogOpen(true) : closeDialog())}>
        <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto p-0">
          <div className="border-b px-6 py-5">
            <DialogHeader>
              <DialogTitle>{editingBrand ? "Editar marca" : "Nova marca"}</DialogTitle>
              <DialogDescription>
                Atualize a identidade da marca exibida na vitrine da sua loja virtual.
              </DialogDescription>
            </DialogHeader>
          </div>

          <div className="grid gap-6 px-6 py-5 sm:grid-cols-[1fr_190px]">
            <div className="space-y-5">
              <div className="space-y-1.5">
                <label htmlFor="brand-name" className="block text-sm font-medium">
                  Nome da marca
                </label>
                <Input
                  id="brand-name"
                  value={brandName}
                  onChange={(event) => setBrandName(event.target.value)}
                  placeholder="Ex.: Nike"
                />
                <p className="text-xs text-muted-foreground">
                  Use o mesmo nome do campo "marca" cadastrado nos produtos.
                </p>
              </div>

              <div className="flex items-start justify-between gap-3 rounded-xl border bg-muted/30 p-4">
                <div className="flex items-start gap-2.5">
                  {hiddenFromStore ? (
                    <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />
                  ) : (
                    <Store className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />
                  )}
                  <div>
                    <p className="text-sm font-medium">Ocultar marca e produtos</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Oculta esta marca das pesquisas e todos os seus produtos no CRM e na loja virtual.
                    </p>
                  </div>
                </div>
                <Switch
                  aria-label="Ocultar marca e produtos"
                  checked={hiddenFromStore}
                  onCheckedChange={(value) => setHiddenFromStore(value)}
                  disabled={busy}
                />
              </div>

              <div className="flex items-start gap-2.5 rounded-xl bg-muted/50 p-3 text-xs leading-5 text-muted-foreground">
                <Store className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Após salvar, a imagem aparece imediatamente no card e é sincronizada com a loja virtual.
              </div>
            </div>

            <div className="flex flex-col items-center">
              <span className="mb-2 w-full text-sm font-medium">Logo da marca</span>
              <div className="relative w-full">
                <div className="relative grid aspect-square place-items-center overflow-hidden rounded-xl border border-dashed bg-muted/30">
                  {logoUrl ? (
                    <img src={logoUrl} alt="Preview" className="h-full w-full object-contain p-2" />
                  ) : (
                    <div className="flex flex-col items-center gap-2 p-4 text-center">
                      <div className="grid h-10 w-10 place-items-center rounded-lg bg-background">
                        <ImageIcon className="h-5 w-5 text-muted-foreground/50" />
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
                      aria-label="Remover imagem selecionada"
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
                  className="mt-3 w-full gap-2"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={busy}
                >
                  <Upload className="h-4 w-4" />
                  {logoUrl ? "Trocar imagem" : "Selecionar"}
                </Button>
                <p className="mt-2 text-center text-xs text-muted-foreground">
                  JPG, PNG ou WebP · máx. 5 MB
                </p>
              </div>
            </div>
          </div>

          <DialogFooter className="border-t bg-muted/20 px-6 py-4">
            <Button variant="ghost" onClick={closeDialog} disabled={busy}>
              Cancelar
            </Button>
            <Button
              onClick={() => void handleSave()}
              disabled={busy || !brandName.trim() || (!editingBrand && !logoUrl)}
              className="min-w-32 gap-2"
            >
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Salvando
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" /> Salvar
                </>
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

function StatCard({
  icon,
  tone,
  value,
  label,
  onClick,
  active,
}: {
  icon: React.ReactNode;
  tone: "primary" | "emerald" | "amber" | "slate";
  value: number;
  label: string;
  onClick: () => void;
  active: boolean;
}) {
  const tones = {
    primary: "bg-primary/10 text-primary",
    emerald: "bg-emerald-500/10 text-emerald-600",
    amber: "bg-amber-500/10 text-amber-600",
    slate: "bg-slate-500/10 text-slate-600",
  } as const;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex items-center gap-3 rounded-xl border bg-card p-3 text-left transition",
        active ? "border-primary/40 bg-primary/5" : "hover:border-foreground/20 hover:bg-muted/40",
      )}
    >
      <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg", tones[tone])}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-lg font-semibold leading-tight tabular-nums text-foreground">{value}</span>
        <span className="block truncate text-xs text-muted-foreground">{label}</span>
      </span>
    </button>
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
