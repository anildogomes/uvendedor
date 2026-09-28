import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Tag,
  Plus,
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  updated_at: string;
};

const BUCKET = "brand-logos";
const MAX_SIZE = 5 * 1024 * 1024; // 5MB

type MergedBrand = {
  brandName: string;
  logo: BrandLogo | null;
  hasStock: boolean;
};

function BrandsPage() {
  const { slug } = Route.useParams();
  const { currentCompanyId } = useAuth();

  const [brands, setBrands] = useState<MergedBrand[]>([]);
  const [loading, setLoading] = useState(true);

  // Dialog state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<MergedBrand | null>(null);
  const [brandName, setBrandName] = useState("");
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Crop dialog
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadBrands = useCallback(async () => {
    if (!currentCompanyId) return;
    setLoading(true);

    // 1. Busca marcas distintas dos produtos
    const { data: productBrands } = await supabase
      .from("products")
      .select("brand, stock")
      .eq("company_id", currentCompanyId)
      .not("brand", "is", null)
      .not("brand", "eq", "");

    const brandNames = new Set<string>();
    const brandStockMap = new Map<string, boolean>();
    (productBrands ?? []).forEach((p: any) => {
      if (p.brand) {
        brandNames.add(p.brand);
        if (!brandStockMap.has(p.brand) && (p.stock == null || Number(p.stock) > 0)) {
          brandStockMap.set(p.brand, true);
        }
      }
    });

    // 2. Busca logos já cadastradas
    const { data: logos } = await supabase
      .from("brand_logos")
      .select("*")
      .eq("company_id", currentCompanyId)
      .order("brand_name");

    const logoMap = new Map<string, BrandLogo>();
    (logos ?? []).forEach((l: any) => {
      if (l.brand_name) logoMap.set(l.brand_name, l);
    });

    // 3. Merge: todas as marcas dos produtos + logos existentes
    const allBrandNames = Array.from(brandNames).sort((a, b) => a.localeCompare(b));
    const merged: MergedBrand[] = allBrandNames.map((name) => ({
      brandName: name,
      logo: logoMap.get(name) ?? null,
      hasStock: brandStockMap.get(name) ?? false,
    }));

    // Adiciona marcas que têm logo mas não aparecem em produtos
    logos?.forEach((l) => {
      if (l.brand_name && !brandNames.has(l.brand_name)) {
        merged.push({ brandName: l.brand_name, logo: l, hasStock: false });
      }
    });

    merged.sort((a, b) => a.brandName.localeCompare(b.brandName));
    setBrands(merged);
    setLoading(false);
  }, [currentCompanyId]);

  useEffect(() => {
    loadBrands();
  }, [loadBrands]);

  const openEdit = (brand: MergedBrand) => {
    setEditingBrand(brand);
    setBrandName(brand.brandName);
    setLogoUrl(brand.logo?.logo_url ?? null);
    setDialogOpen(true);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_SIZE) {
      toast.error("Imagem muito grande. Máximo 5MB.");
      return;
    }
    if (!/^image\//.test(file.type)) {
      toast.error("Selecione uma imagem.");
      return;
    }
    setCropFile(file);
    setCropOpen(true);
  };

  const handleCropConfirm = async (blob: Blob) => {
    setCropOpen(false);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    setLogoUrl(url);
  };

  const uploadLogo = async (blob: Blob, brandId?: string): Promise<string | null> => {
    if (!currentCompanyId) return null;
    const filename = `logo-${Date.now()}.jpg`;
    const arrayBuffer = await blob.arrayBuffer();
    const base64 = btoa(
      new Uint8Array(arrayBuffer).reduce(
        (data, byte) => data + String.fromCharCode(byte),
        "",
      ),
    );
    const path = `${currentCompanyId}/${brandId ?? "new"}/${filename}`;
    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(path, base64, { contentType: "image/jpeg", upsert: true });
    if (uploadError) {
      throw new Error(uploadError.message);
    }
    const { data: urlData } = supabase.storage
      .from(BUCKET)
      .getPublicUrl(path);
    return urlData.publicUrl;
  };

  const handleSave = async () => {
    if (!brandName.trim()) {
      toast.error("Informe o nome da marca.");
      return;
    }
    if (!currentCompanyId) return;
    setBusy(true);
    try {
      let finalLogoUrl = logoUrl;
      if (logoUrl && logoUrl.startsWith("blob:")) {
        const response = await fetch(logoUrl);
        const blob = await response.blob();
        finalLogoUrl = await uploadLogo(blob, editingBrand?.logo?.id);
      }
      if (editingBrand?.logo) {
        // Atualiza logo existente
        const { error } = await supabase
          .from("brand_logos")
          .update({
            logo_url: finalLogoUrl,
            updated_at: new Date().toISOString(),
          })
          .eq("id", editingBrand.logo.id);
        if (error) throw error;
        toast.success("Logo atualizada.");
      } else {
        // Cria novo registro de logo
        const { error } = await supabase
          .from("brand_logos")
          .insert({
            company_id: currentCompanyId,
            brand_name: brandName.trim(),
            logo_url: finalLogoUrl,
          });
        if (error) throw error;
        toast.success("Logo cadastrada.");
      }
      setDialogOpen(false);
      loadBrands();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteLogo = async (brand: MergedBrand) => {
    if (!brand.logo) return;
    if (!confirm(`Remover o logo da marca "${brand.brandName}"?`)) return;
    try {
      if (brand.logo.logo_url) {
        const pathMatch = brand.logo.logo_url.match("/storage/v2/object/public/brand-logos/(.+)");
        if (pathMatch) {
          await supabase.storage.from(BUCKET).remove([pathMatch[1]]);
        }
      }
      const { error } = await supabase
        .from("brand_logos")
        .delete()
        .eq("id", brand.logo.id);
      if (error) throw error;
      toast.success("Logo removida.");
      loadBrands();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao remover.");
    }
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-3 py-4 sm:px-6 sm:py-6">
      <nav aria-label="breadcrumb" className="mb-3 flex items-center gap-1 text-xs text-muted-foreground">
        <Link to="/app/$slug/suppliers" params={{ slug }} className="hover:text-foreground">
          Fornecedores
        </Link>
        <ChevronRight className="h-3 w-3" />
        <span className="text-foreground">Marcas</span>
      </nav>

      <header className="mb-6 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <Tag className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">Marcas</h1>
            <p className="hidden text-sm text-muted-foreground sm:block">
              Logos das marcas extraídas dos seus produtos.
            </p>
          </div>
        </div>
        <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
          {brands.length} {brands.length === 1 ? "marca" : "marcas"}
        </span>
      </header>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Carregando...
        </div>
      ) : brands.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border py-20 text-center">
          <ImageIcon className="mb-3 h-10 w-10 text-muted-foreground/50" />
          <p className="mb-1 text-sm font-medium text-muted-foreground">Nenhuma marca encontrada</p>
          <p className="mb-4 text-xs text-muted-foreground">
            Cadastre produtos com marca para vê-las aqui.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {brands.map((brand) => (
            <div
              key={brand.brandName}
              className="group relative flex flex-col items-center rounded-xl border border-border bg-background p-4 text-center transition-shadow hover:shadow-md"
            >
              {/* Indicador de estoque */}
              {brand.hasStock && (
                <div className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-green-100 text-green-600">
                  <Check className="h-3 w-3" />
                </div>
              )}

              {/* Logo */}
              <div className="mb-3 flex h-24 w-full items-center justify-center overflow-hidden rounded-lg bg-muted/50">
                {brand.logo?.logo_url ? (
                  <img
                    src={brand.logo.logo_url}
                    alt={brand.brandName}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <ImageIcon className="h-10 w-10 text-muted-foreground/30" />
                )}
              </div>

              {/* Nome */}
              <p className="mb-3 line-clamp-2 min-h-[2.5rem] w-full text-sm font-medium">
                {brand.brandName}
              </p>

              {/* Ações */}
              <div className="mt-auto flex w-full items-center justify-center gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => openEdit(brand)}
                  className="h-8 w-8 p-0"
                  title={brand.logo ? "Trocar logo" : "Adicionar logo"}
                >
                  {brand.logo ? (
                    <Pencil className="h-4 w-4" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                </Button>
                {brand.logo && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleDeleteLogo(brand)}
                    className="h-8 w-8 p-0 text-destructive hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Dialog para adicionar/trocar logo */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingBrand?.logo ? "Trocar logo" : "Adicionar logo"}
            </DialogTitle>
            <DialogDescription>
              Adicione ou substitua a logo da marca.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {/* Preview */}
            <div className="flex items-center gap-3">
              <div className="relative flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/50">
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt="Logo"
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <ImageIcon className="h-8 w-8 text-muted-foreground/40" />
                )}
                {logoUrl && (
                  <button
                    type="button"
                    onClick={() => setLogoUrl(null)}
                    className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              <div className="flex-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handleFileChange}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={busy}
                >
                  <Upload className="mr-1 h-4 w-4" />
                  {logoUrl ? "Trocar imagem" : "Upload"}
                </Button>
                <p className="mt-1 text-xs text-muted-foreground">JPG, PNG ou WebP · máx. 5MB</p>
              </div>
            </div>

            {/* Nome (só leitura) */}
            <div>
              <label className="mb-1 block text-sm font-medium">Marca</label>
              <Input value={brandName} disabled className="bg-muted/50" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDialogOpen(false)} disabled={busy}>
              Cancelar
            </Button>
            <Button onClick={handleSave} disabled={busy || !logoUrl}>
              {busy ? (
                <>
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" /> Salvando...
                </>
              ) : (
                "Salvar"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ImageCropDialog
        open={cropOpen}
        onOpenChange={setCropOpen}
        file={cropFile}
        onConfirm={handleCropConfirm}
      />
    </div>
  );
}
