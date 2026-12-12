import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Tag,
  Trash2,
  Upload,
  X,
  ChevronRight,
  ArrowLeft,
  ImageIcon,
  Loader2,
  Check,
  Search,
  Package,
  EyeOff,
  Eye,
  Plus,
  Pencil,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { saveBrandLogo, deleteBrandLogo } from "@/lib/brand-logo.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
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
  /** Todas as grafias usadas nos produtos (diferenças de caixa/espaços). */
  variants: string[];
  /** Linha principal (a que tem imagem, ou a mais recente). */
  logo: BrandLogo | null;
  /**
   * Todas as linhas de `brand_logos` desta marca. A restrição de unicidade do
   * banco é por `brand_name` (sensível a caixa), então podem existir linhas
   * duplicadas que diferem apenas em caixa/espaços.
   */
  logoRows: BrandLogo[];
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
  const { currentCompanyId, isOwner } = useAuth();
  const loadRequestRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [allBrands, setAllBrands] = useState<MergedBrand[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<BrandFilter>("todas");

  const [creating, setCreating] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [cropFile, setCropFile] = useState<File | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const [cropTarget, setCropTarget] = useState<{ kind: "row"; key: string } | null>(null);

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

    const productBrands = (productsResult.data ?? []) as unknown as {
      brand: string;
      total: number;
      in_stock: number;
    }[];
    const logos = (logosResult.data ?? []) as BrandLogo[];

    const variantsByKey = new Map<string, { name: string; total: number; inStock: boolean }[]>();
    const countByKey = new Map<string, number>();
    const stockByKey = new Map<string, boolean>();

    for (const product of productBrands) {
      if (typeof product.brand !== "string") continue;
      const displayName = product.brand.trim().replace(/\s+/g, " ");
      const key = normalizeBrandName(displayName);
      if (!key) continue;
      const list = variantsByKey.get(key) ?? [];
      list.push({ name: displayName, total: product.total ?? 0, inStock: (product.in_stock ?? 0) > 0 });
      variantsByKey.set(key, list);
      countByKey.set(key, (countByKey.get(key) ?? 0) + (product.total ?? 0));
      if ((product.in_stock ?? 0) > 0) stockByKey.set(key, true);
    }

    const logoRowsByBrand = new Map<string, BrandLogo[]>();
    for (const logo of logos) {
      if (typeof logo.brand_name !== "string") continue;
      const key = normalizeBrandName(logo.brand_name);
      if (!key) continue;
      const rows = logoRowsByBrand.get(key) ?? [];
      rows.push(logo);
      logoRowsByBrand.set(key, rows);
    }

    const allKeys = new Set([...variantsByKey.keys(), ...logoRowsByBrand.keys()]);
    const merged = Array.from(allKeys)
      .map((key) => {
        // A linha principal é a que possui imagem; em empate, a mais recente.
        const logoRows = (logoRowsByBrand.get(key) ?? []).slice().sort((a, b) => {
          const aHasImage = a.logo_url ? 1 : 0;
          const bHasImage = b.logo_url ? 1 : 0;
          if (aHasImage !== bHasImage) return bHasImage - aHasImage;
          return (b.updated_at ?? b.created_at ?? "").localeCompare(a.updated_at ?? a.created_at ?? "");
        });
        const logo = logoRows[0] ?? null;
        const variants = (variantsByKey.get(key) ?? [])
          .slice()
          .sort((a, b) => b.total - a.total)
          .map((item) => item.name);
        const bestName = variants[0] ?? logo?.brand_name.trim() ?? key;
        return {
          brandName: bestName,
          variants: variants.length > 0 ? variants : [bestName],
          logo,
          logoRows,
          hasStock: stockByKey.get(key) ?? false,
          productCount: countByKey.get(key) ?? 0,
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

  const brandsWithLogo = useMemo(
    () => allBrands.filter((brand) => Boolean(brand.logo?.logo_url)).length,
    [allBrands],
  );
  const brandsWithoutLogo = allBrands.length - brandsWithLogo;
  const hiddenCount = useMemo(
    () => allBrands.filter((brand) => brand.logo?.hidden_from_store).length,
    [allBrands],
  );

  const visibleBrands = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase("pt-BR");
    return allBrands.filter((brand) => {
      if (query && !brand.brandName.toLocaleLowerCase("pt-BR").includes(query)) return false;
      if (filter === "com-logo" && !brand.logo?.logo_url) return false;
      if (filter === "sem-logo" && brand.logo?.logo_url) return false;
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

  /** Oculta/mostra a marca (e seus produtos) direto na linha. */
  const handleToggleHidden = async (brand: MergedBrand, hidden: boolean) => {
    if (!currentCompanyId || !isOwner) {
      toast.error("Apenas o dono da empresa pode alterar a visibilidade das marcas.");
      return;
    }
    setBusyKey(brand.brandName);
    try {
      if (brand.logoRows.length > 0) {
        for (const row of brand.logoRows) {
          const { error } = await supabase
            .from("brand_logos")
            .update({ hidden_from_store: hidden })
            .eq("id", row.id)
            .eq("company_id", currentCompanyId);
          if (error) throw error;
        }
      } else {
        const { error } = await supabase.from("brand_logos").insert({
          company_id: currentCompanyId,
          brand_name: brand.brandName,
          logo_url: null,
          hidden_from_store: hidden,
        });
        if (error) throw error;
      }
      toast.success(
        hidden
          ? `"${brand.brandName}" e seus produtos foram ocultados no CRM e na loja virtual.`
          : `"${brand.brandName}" voltou a aparecer no CRM e na loja virtual.`,
      );
      await loadBrands();
    } catch (error) {
      console.error("[BrandsPage] Erro ao alterar visibilidade:", error);
      toast.error(error instanceof Error ? error.message : "Não foi possível alterar a visibilidade.");
    } finally {
      setBusyKey(null);
    }
  };

  /** Renomeia a marca atualizando também a marca dos produtos do catálogo. */
  const handleRename = async (brand: MergedBrand, rawName: string) => {
    const target = rawName.trim().replace(/\s+/g, " ");
    if (!currentCompanyId) return;
    if (!isOwner) {
      toast.error("Apenas o dono da empresa pode renomear marcas.");
      return;
    }
    if (!target || target === brand.brandName) return;

    const conflict = allBrands.some(
      (item) =>
        item !== brand && normalizeBrandName(item.brandName) === normalizeBrandName(target),
    );
    if (conflict) {
      toast.error("Já existe uma marca com esse nome.");
      return;
    }

    const productCount = brand.productCount;
    const confirmed = window.confirm(
      `Renomear "${brand.brandName}" para "${target}"?\n\n` +
        (productCount > 0
          ? `A marca de ${productCount} produto(s) do catálogo será atualizada.`
          : "Nenhum produto será alterado."),
    );
    if (!confirmed) return;

    setBusyKey(brand.brandName);
    try {
      for (const row of brand.logoRows) {
        const { error } = await supabase
          .from("brand_logos")
          .update({ brand_name: target })
          .eq("id", row.id)
          .eq("company_id", currentCompanyId);
        if (error) throw error;
      }

      for (const variant of brand.variants) {
        const { error: productError } = await supabase
          .from("products")
          .update({ brand: target })
          .eq("company_id", currentCompanyId)
          .eq("brand", variant);
        if (productError) throw productError;

        const { error: conversionError } = await supabase
          .from("product_conversions")
          .update({ brand: target })
          .eq("company_id", currentCompanyId)
          .eq("brand", variant);
        if (conversionError) {
          console.error("[BrandsPage] Erro ao renomear conversões:", conversionError);
        }
      }

      toast.success(`Marca renomeada para "${target}".`);
      await loadBrands();
    } catch (error) {
      console.error("[BrandsPage] Erro ao renomear marca:", error);
      toast.error(error instanceof Error ? error.message : "Não foi possível renomear a marca.");
      await loadBrands();
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveLogo = async (brand: MergedBrand) => {
    if (!currentCompanyId || !isOwner) return;
    const rowsWithImage = brand.logoRows.filter((row) => Boolean(row.logo_url));
    if (rowsWithImage.length === 0) return;
    if (!window.confirm(`Remover a logo da marca "${brand.brandName}"?`)) return;

    setBusyKey(brand.brandName);
    try {
      for (const row of rowsWithImage) {
        await deleteBrandLogo({
          data: {
            logoId: row.id,
            logoUrl: row.logo_url ?? undefined,
          },
        });
      }
      toast.success("Logo removida.");
      await loadBrands();
    } catch (error) {
      console.error("[BrandsPage] Erro ao remover logo:", error);
      toast.error(error instanceof Error ? error.message : "Não foi possível remover a logo.");
    } finally {
      setBusyKey(null);
    }
  };

  /** Cria uma marca nova (sem produtos e sem logo) já visível na lista. */
  const handleCreate = async (name: string) => {
    const target = name.trim().replace(/\s+/g, " ");
    if (!currentCompanyId) return;
    if (!isOwner) {
      toast.error("Apenas o dono da empresa pode criar marcas.");
      return;
    }
    if (!target) {
      toast.error("Informe o nome da marca.");
      return;
    }
    if (allBrands.some((item) => normalizeBrandName(item.brandName) === normalizeBrandName(target))) {
      toast.error("Já existe uma marca com esse nome.");
      return;
    }

    setBusyKey("__create__");
    try {
      const { error } = await supabase.from("brand_logos").insert({
        company_id: currentCompanyId,
        brand_name: target,
        logo_url: null,
        hidden_from_store: false,
      });
      if (error) throw error;
      toast.success(`Marca "${target}" criada. Você já pode enviar a logo na linha.`);
      setCreating(false);
      await loadBrands();
    } catch (error) {
      console.error("[BrandsPage] Erro ao criar marca:", error);
      toast.error(error instanceof Error ? error.message : "Não foi possível criar a marca.");
    } finally {
      setBusyKey(null);
    }
  };

  const openFilePicker = (target: { kind: "row"; key: string }) => {
    setCropTarget(target);
    fileInputRef.current?.click();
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
    if (!blob || !cropTarget || !currentCompanyId) return;

    const brand = allBrands.find((item) => item.brandName === cropTarget.key);
    if (!brand) return;

    setBusyKey(brand.brandName);
    let uploadedPath: string | null = null;
    try {
      const contentType = blob.type || "image/jpeg";
      const extension = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";

      // Consolida linhas duplicadas da mesma marca (diferentes apenas em caixa)
      // antes de gravar, preservando a visibilidade definida pelo usuário.
      const targetRow = brand.logoRows.find((row) => Boolean(row.logo_url)) ?? brand.logoRows[0] ?? null;
      const hiddenFromStore = brand.logoRows.some((row) => Boolean(row.hidden_from_store));
      for (const row of brand.logoRows) {
        if (targetRow && row.id === targetRow.id) continue;
        try {
          await deleteBrandLogo({
            data: { logoId: row.id, logoUrl: row.logo_url ?? undefined },
          });
        } catch (duplicateError) {
          console.error("[BrandsPage] Erro ao remover linha duplicada:", duplicateError);
        }
      }

      const fileId = targetRow?.id ?? crypto.randomUUID();
      uploadedPath = `${currentCompanyId}/${fileId}-${Date.now()}.${extension}`;

      const { error: uploadError } = await supabase.storage
        .from("brand-logos")
        .upload(uploadedPath, blob, {
          contentType,
          cacheControl: "31536000",
          upsert: false,
        });
      if (uploadError) throw new Error(`Não foi possível enviar a imagem: ${uploadError.message}`);

      await saveBrandLogo({
        data: {
          companyId: currentCompanyId,
          brandName: brand.brandName,
          existingLogoId: targetRow?.id,
          logoPath: uploadedPath,
          previousLogoUrl: targetRow?.logo_url ?? undefined,
          hiddenFromStore,
        },
      });

      toast.success("Logo atualizada.");
      await loadBrands();
    } catch (error) {
      console.error("[BrandsPage] Erro ao salvar logo:", error);
      if (uploadedPath) {
        const { error: cleanupError } = await supabase.storage
          .from("brand-logos")
          .remove([uploadedPath]);
        if (cleanupError) console.error("[BrandsPage] Erro ao remover upload órfão:", cleanupError);
      }
      await loadBrands();
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar a logo.");
    } finally {
      setBusyKey(null);
      setCropTarget(null);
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
              Renomeie, envie logos e defina a visibilidade de cada marca direto na lista.
            </p>
          </div>
        </div>
        <Button
          onClick={() => setCreating((value) => !value)}
          variant={creating ? "outline" : "default"}
          disabled={!isOwner}
          title={isOwner ? undefined : "Apenas o dono da empresa pode criar marcas"}
          className="shrink-0 gap-2 self-start"
        >
          {creating ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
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

      {/* Nova marca (inline) */}
      {creating && (
        <NewBrandRow busy={busyKey === "__create__"} onCancel={() => setCreating(false)} onCreate={handleCreate} />
      )}

      {loading ? (
        <div className="space-y-2" role="status" aria-label="Carregando marcas">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="flex items-center gap-3 rounded-lg border bg-card p-3">
              <div className="h-12 w-12 animate-pulse rounded-lg bg-muted" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-1/3 animate-pulse rounded-full bg-muted" />
                <div className="h-3 w-1/4 animate-pulse rounded-full bg-muted" />
              </div>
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
              : "Cadastre produtos com o campo da marca preenchido ou crie uma nova marca para começar."}
          </p>
          {!searchQuery && filter === "todas" && (
            <Button className="mt-5 gap-2" onClick={() => setCreating(true)}>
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
          <ul className="space-y-2">
            {visibleBrands.map((brand) => (
              <BrandRow
                key={normalizeBrandName(brand.brandName)}
                brand={brand}
                canEdit={isOwner}
                busy={busyKey === brand.brandName}
                onRename={(name) => handleRename(brand, name)}
                onToggleHidden={(hidden) => handleToggleHidden(brand, hidden)}
                onPickLogo={() => openFilePicker({ kind: "row", key: brand.brandName })}
                onRemoveLogo={() => void handleRemoveLogo(brand)}
              />
            ))}
          </ul>
        </>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={handleFileChange}
      />

      <ImageCropDialog
        open={cropOpen}
        onOpenChange={(open) => {
          setCropOpen(open);
          if (!open) setCropTarget(null);
        }}
        file={cropFile}
        onConfirm={(blob) => void handleCropConfirm(blob)}
      />
    </div>
  );
}

function BrandRow({
  brand,
  canEdit,
  busy,
  onRename,
  onToggleHidden,
  onPickLogo,
  onRemoveLogo,
}: {
  brand: MergedBrand;
  canEdit: boolean;
  busy: boolean;
  onRename: (name: string) => void;
  onToggleHidden: (hidden: boolean) => void;
  onPickLogo: () => void;
  onRemoveLogo: () => void;
}) {
  const [name, setName] = useState(brand.brandName);
  const [editingName, setEditingName] = useState(false);

  useEffect(() => {
    setName(brand.brandName);
    setEditingName(false);
  }, [brand.brandName]);

  const dirty = name.trim().replace(/\s+/g, " ") !== brand.brandName;
  const imageUrl = logoSource(brand.logo);
  const hasLogo = Boolean(brand.logo?.logo_url);
  const isHidden = Boolean(brand.logo?.hidden_from_store);

  const commitName = () => {
    setEditingName(false);
    if (!dirty) return;
    onRename(name);
  };

  return (
    <li className="rounded-lg border bg-card transition hover:border-foreground/20">
      <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
        {/* Logo */}
        <button
          type="button"
          onClick={onPickLogo}
          disabled={busy || !canEdit}
          title={hasLogo ? "Trocar logo" : "Enviar logo"}
          aria-label={hasLogo ? `Trocar logo de ${brand.brandName}` : `Enviar logo de ${brand.brandName}`}
          className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-dashed bg-muted/40 transition hover:border-primary/50 disabled:opacity-60"
        >
          {hasLogo && imageUrl ? (
            <img
              src={imageUrl}
              alt={`Logo ${brand.brandName}`}
              className="h-full w-full object-contain p-1"
              loading="lazy"
              onError={(event) => {
                (event.target as HTMLImageElement).style.display = "none";
              }}
            />
          ) : (
            <ImageIcon className="h-5 w-5 text-muted-foreground/40" />
          )}
        </button>

        {/* Nome + metadados */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {editingName ? (
              <Input
                autoFocus
                disabled={!canEdit}
                value={name}
                onChange={(event) => setName(event.target.value)}
                onBlur={commitName}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    commitName();
                  }
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setName(brand.brandName);
                    setEditingName(false);
                  }
                }}
                className="h-9 max-w-xs font-medium"
                aria-label={`Nome da marca ${brand.brandName}`}
              />
            ) : (
              <button
                type="button"
                onClick={() => setEditingName(true)}
                disabled={!canEdit}
                className="group inline-flex min-w-0 items-center gap-1.5 text-left disabled:cursor-not-allowed"
                title="Renomear marca"
              >
                <span className="truncate text-sm font-semibold text-foreground">{brand.brandName}</span>
                <Pencil className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60 opacity-0 transition group-hover:opacity-100" />
              </button>
            )}
            {isHidden && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                <EyeOff className="h-3 w-3" />
                Oculta
              </span>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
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
            {hasLogo ? (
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

        {/* Ações da linha */}
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs text-muted-foreground">
            {isHidden ? (
              <EyeOff className="h-3.5 w-3.5" />
            ) : (
              <Eye className="h-3.5 w-3.5" />
            )}
            Oculta
            <Switch
              aria-label={`Ocultar ${brand.brandName} e seus produtos`}
              checked={isHidden}
              disabled={busy || !canEdit}
              onCheckedChange={(value) => onToggleHidden(value)}
            />
          </label>

          <Button
            size="sm"
            variant="outline"
            onClick={onPickLogo}
            disabled={busy || !canEdit}
            className="h-9 gap-1.5 text-xs"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            {hasLogo ? "Trocar logo" : "Enviar logo"}
          </Button>

          {dirty && editingName && (
            <Button
              size="sm"
              onClick={commitName}
              disabled={busy}
              className="h-9 gap-1.5 text-xs"
            >
              <Check className="h-3.5 w-3.5" />
              Salvar nome
            </Button>
          )}

          {hasLogo && (
            <Button
              size="sm"
              variant="ghost"
              onClick={onRemoveLogo}
              disabled={busy || !canEdit}
              className="h-9 w-9 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              title="Remover logo"
              aria-label={`Remover logo de ${brand.brandName}`}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}

function NewBrandRow({
  busy,
  onCancel,
  onCreate,
}: {
  busy: boolean;
  onCancel: () => void;
  onCreate: (name: string) => void;
}) {
  const [name, setName] = useState("");

  const submit = () => {
    if (!name.trim()) {
      toast.error("Informe o nome da marca.");
      return;
    }
    onCreate(name);
    setName("");
  };

  return (
    <div className="mb-3 rounded-lg border border-primary/40 bg-primary/5 p-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-lg border border-dashed bg-background">
          <Tag className="h-5 w-5 text-muted-foreground/40" />
        </div>
        <div className="min-w-0 flex-1">
          <Input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                submit();
              }
            }}
            placeholder="Nome da nova marca (ex.: Nike)"
            aria-label="Nome da nova marca"
            className="h-9 bg-background font-medium"
          />
          <p className="mt-1 text-xs text-muted-foreground">
            Use o mesmo nome do campo "marca" dos produtos. Depois de criada, envie a logo na linha.
          </p>
        </div>
        <div className="flex items-center gap-2 sm:justify-end">
          <Button size="sm" variant="ghost" onClick={onCancel} disabled={busy} className="h-9">
            Cancelar
          </Button>
          <Button size="sm" onClick={submit} disabled={busy || !name.trim()} className="h-9 gap-1.5">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            Criar marca
          </Button>
        </div>
      </div>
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
