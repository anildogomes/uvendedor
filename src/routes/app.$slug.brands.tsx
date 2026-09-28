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
  name: string;
  logo_url: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

const BUCKET = "brand-logos";
const MAX_SIZE = 5 * 1024 * 1024; // 5MB

function BrandsPage() {
  const { slug } = Route.useParams();
  const { currentCompanyId } = useAuth();

  const [brands, setBrands] = useState<BrandLogo[]>([]);
  const [loading, setLoading] = useState(true);

  // Dialog state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<BrandLogo | null>(null);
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
    const { data, error } = await supabase
      .from("brand_logos")
      .select("*")
      .eq("company_id", currentCompanyId)
      .order("name");
    if (error) {
      toast.error(error.message);
    } else {
      setBrands(data ?? []);
    }
    setLoading(false);
  }, [currentCompanyId]);

  useEffect(() => {
    loadBrands();
  }, [loadBrands]);

  const openAdd = () => {
    setEditingBrand(null);
    setBrandName("");
    setLogoUrl(null);
    setDialogOpen(true);
  };

  const openEdit = (brand: BrandLogo) => {
    setEditingBrand(brand);
    setBrandName(brand.name);
    setLogoUrl(brand.logo_url);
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
        finalLogoUrl = await uploadLogo(blob);
      }
      if (editingBrand) {
        const { error } = await supabase
          .from("brand_logos")
          .update({
            name: brandName.trim(),
            logo_url: finalLogoUrl,
            updated_at: new Date().toISOString(),
          })
          .eq("id", editingBrand.id);
        if (error) throw error;
        toast.success("Marca atualizada.");
      } else {
        const { error } = await supabase
          .from("brand_logos")
          .insert({
            company_id: currentCompanyId,
            name: brandName.trim(),
            logo_url: finalLogoUrl,
          });
        if (error) throw error;
        toast.success("Marca cadastrada.");
      }
      setDialogOpen(false);
      loadBrands();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar.");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (brand: BrandLogo) => {
    if (!confirm(`Excluir a marca "${brand.name}"?`)) return;
    try {
      if (brand.logo_url) {
        const pathMatch = brand.logo_url.match(/\/storage\/v1\/object\/public\/brand-logos\/(.+)/);
        if (pathMatch) {
          await supabase.storage.from(BUCKET).remove([pathMatch[1]]);
        }
      }
      const { error } = await supabase
        .from("brand_logos")
        .delete()
        .eq("id", brand.id);
      if (error) throw error;
      toast.success("Marca excluída.");
      loadBrands();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao excluir.");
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
              Cadastre e gerencie as logos das marcas dos seus produtos.
            </p>
          </div>
        </div>
        <Button onClick={openAdd} size="sm">
          <Plus className="mr-1 h-4 w-4" /> Nova marca
        </Button>
      </header>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Carregando...
        </div>
      ) : brands.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border py-20 text-center">
          <ImageIcon className="mb-3 h-10 w-10 text-muted-foreground/50" />
          <p className="mb-1 text-sm font-medium text-muted-foreground">Nenhuma marca cadastrada</p>
          <p className="mb-4 text-xs text-muted-foreground">
            Cadastre logos das marcas para identificar seus produtos.
          </p>
          <Button variant="outline" size="sm" onClick={openAdd}>
            <Plus className="mr-1 h-4 w-4" /> Cadastrar primeira marca
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {brands.map((brand) => (
            <div
              key={brand.id}
              className="group relative flex flex-col items-center rounded-xl border border-border bg-background p-4 text-center transition-shadow hover:shadow-md"
            >
              <div className="mb-3 flex h-24 w-full items-center justify-center overflow-hidden rounded-lg bg-muted/50">
                {brand.logo_url ? (
                  <img
                    src={brand.logo_url}
                    alt={brand.name}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <ImageIcon className="h-10 w-10 text-muted-foreground/40" />
                )}
              </div>
              <p className="mb-3 line-clamp-2 min-h-[2.5rem] w-full text-sm font-medium">
                {brand.name}
              </p>
              <div className="mt-auto flex w-full items-center justify-center gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => openEdit(brand)}
                  className="h-8 w-8 p-0"
                >
                  <Pencil className="h-4 w-4" />
                  <span className="sr-only">Editar {brand.name}</span>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => handleDelete(brand)}
                  className="h-8 w-8 p-0 text-destructive hover:text-destructive"
                >
                  <Trash2 className="h-4 w-4" />
                  <span className="sr-only">Excluir {brand.name}</span>
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingBrand ? "Editar marca" : "Nova marca"}
            </DialogTitle>
            <DialogDescription>
              {editingBrand
                ? "Altere o nome e a logo da marca."
                : "Informe o nome e o logo da marca."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-sm font-medium">Logo da marca</p>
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
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Nome da marca</label>
              <Input
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="Ex: ELITTE"
                disabled={busy}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setDialogOpen(false)}
              disabled={busy}
            >
              Cancelar
            </Button>
            <Button onClick={handleSave} disabled={busy}>
              {busy ? (
                <>
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" /> Salvando...
                </>
              ) : editingBrand ? (
                "Salvar"
              ) : (
                "Cadastrar"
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
