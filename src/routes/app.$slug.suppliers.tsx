import {
  createFileRoute,
  useParams,
} from "@tanstack/react-router";
import {
  Truck,
  Plus,
  Pencil,
  Trash2,
  Upload,
  X,
  Check,
  ImageIcon,
  Building2,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

// ─── Tipos ────────────────────────────────────────────────
type BrandLogo = {
  id: string;
  company_id: string;
  name: string;
  logo_url: string | null;
  created_at: string;
  updated_at: string;
};

type SupplierCompany = {
  id: string;
  name: string;
  logo_url: string | null;
};

// ─── Dialog de Crop de Logo ──────────────────────────────
function LogoCropDialog({
  open,
  onOpenChange,
  file,
  onConfirm,
  busy,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  file: File | null;
  onConfirm: (blob: Blob) => void;
  busy?: boolean;
}) {
  const [src, setSrc] = useState("");
  const [cropped, setCropped] = useState<Blob | null>(null);

  useEffect(() => {
    if (!file) { setSrc(""); setCropped(null); return; }
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const confirm = () => {
    if (!cropped) { onConfirm(cropped as Blob); return; }
    onConfirm(cropped);
  };

  if (!open || !src) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Recortar logo da marca</DialogTitle>
          </DialogHeader>
          <div className="flex items-center justify-center py-12 text-muted-foreground">
            <p className="text-sm">Carregue uma imagem para recortar.</p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Recortar logo da marca</DialogTitle>
        </DialogHeader>
        <div className="relative h-72 w-full overflow-hidden rounded-lg bg-muted">
          <img
            src={src}
            alt="Preview"
            className="h-full w-full object-contain"
          />
        </div>
        <p className="text-xs text-muted-foreground">
          A imagem será salva com o tamanho máximo de 400×400 px.
        </p>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button onClick={confirm} disabled={busy}>{busy ? "Salvando..." : "Usar imagem"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Card de Marca ───────────────────────────────────────
function BrandCard({
  brand,
  onEdit,
  onDelete,
}: {
  brand: BrandLogo;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="group relative flex flex-col items-center rounded-xl border bg-card p-5 text-center shadow-sm transition hover:border-primary/40 hover:shadow-md">
      <div className="mb-3 flex h-20 w-20 items-center justify-center overflow-hidden rounded-lg bg-muted">
        {brand.logo_url ? (
          <img
            src={brand.logo_url}
            alt={brand.name}
            className="h-full w-full object-contain"
          />
        ) : (
          <ImageIcon className="h-8 w-8 text-muted-foreground/40" />
        )}
      </div>
      <p className="max-w-full truncate text-sm font-medium">{brand.name}</p>
      <div className="absolute right-2 top-2 opacity-0 transition group-hover:opacity-100">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" variant="ghost" className="h-7 w-7">
              <Pencil className="h-3.5 w-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={onEdit} className="gap-2">
              <Pencil className="h-3.5 w-3.5" /> Editar
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onDelete} className="gap-2 text-destructive">
              <Trash2 className="h-3.5 w-3.5" /> Excluir
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

// ─── Card de Fornecedor ──────────────────────────────────
function SupplierCard({
  supplier,
}: {
  supplier: SupplierCompany;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-card p-4 shadow-sm">
      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
        {supplier.logo_url ? (
          <img
            src={supplier.logo_url}
            alt={supplier.name}
            className="h-full w-full object-contain"
          />
        ) : (
          <Building2 className="h-6 w-6 text-muted-foreground/40" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{supplier.name}</p>
        <p className="truncate text-xs text-muted-foreground">Fornecedor</p>
      </div>
    </div>
  );
}

// ─── Dialog de Editar/Criar Marca ────────────────────────
function BrandDialog({
  open,
  onOpenChange,
  brand,
  companyId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  brand: BrandLogo | null;
  companyId: string;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cropOpen, setCropOpen] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setName(brand?.name ?? "");
      setPreviewUrl(brand?.logo_url ?? null);
      setLogoFile(null);
    }
  }, [open, brand]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Selecione um arquivo de imagem.");
      return;
    }
    setCropFile(file);
    setCropOpen(true);
  };

  const handleCropConfirm = (blob: Blob) => {
    const file = new File([blob], "logo.jpg", { type: "image/jpeg" });
    setLogoFile(file);
    setPreviewUrl(URL.createObjectURL(blob));
    setCropOpen(false);
  };

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) { toast.error("Informe o nome da marca."); return; }
    setBusy(true);
    try {
      let logoUrl = brand?.logo_url ?? null;
      if (logoFile) {
        const ext = "jpg";
        const path = `${companyId}/brand_logos/${Date.now()}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from("brand-assets")
          .upload(path, logoFile, { upsert: true });
        if (upErr) { toast.error("Erro ao enviar logo: " + upErr.message); setBusy(false); return; }
        const { data: urlData } = supabase.storage.from("brand-assets").getPublicUrl(path);
        logoUrl = urlData.publicUrl;
      }
      const payload = { name: trimmed, logo_url: logoUrl, updated_at: new Date().toISOString() };
      const { error } = brand
        ? await supabase.from("brand_logos").update(payload).eq("id", brand.id)
        : await supabase.from("brand_logos").insert({ ...payload, company_id: companyId });
      if (error) { toast.error(error.message); setBusy(false); return; }
      toast.success(brand ? "Marca atualizada." : "Marca cadastrada.");
      onOpenChange(false);
      onSaved();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{brand ? "Editar marca" : "Nova marca"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium">Nome da marca</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Bosch, Michelin, Continental..."
                maxLength={100}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium">Logo (opcional)</label>
              <div className="flex items-center gap-3">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted">
                  {previewUrl ? (
                    <img src={previewUrl} alt="Logo" className="h-full w-full object-contain" />
                  ) : (
                    <ImageIcon className="h-8 w-8 text-muted-foreground/40" />
                  )}
                </div>
                <div className="flex-1">
                  <input ref={fileRef} type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => fileRef.current?.click()}
                    className="gap-1.5"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {previewUrl ? "Trocar" : "Enviar logo"}
                  </Button>
                  {logoFile && (
                    <p className="mt-1 text-xs text-muted-foreground">{logoFile.name}</p>
                  )}
                </div>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
            <Button onClick={handleSave} disabled={busy || !name.trim()}>
              {busy ? "Salvando..." : brand ? "Salvar" : "Cadastrar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <LogoCropDialog
        open={cropOpen}
        onOpenChange={setCropOpen}
        file={cropFile}
        onConfirm={handleCropConfirm}
      />
    </>
  );
}

// ─── Página principal ─────────────────────────────────────
export const Route = createFileRoute("/app/$slug/suppliers")({
  head: () => ({ meta: [{ title: "Fornecedores — Uvendedor" }] }),
  component: SuppliersPage,
});

function SuppliersPage() {
  const { slug } = useParams({ from: "/app/$slug/suppliers" });
  const { currentCompanyId, isOwner } = useAuth();

  const [brands, setBrands] = useState<BrandLogo[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierCompany[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<BrandLogo | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BrandLogo | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    if (!currentCompanyId) return;
    setLoading(true);
    const [{ data: bData }, { data: sData }] = await Promise.all([
      supabase
        .from("brand_logos")
        .select("id, company_id, name, logo_url, created_at, updated_at")
        .eq("company_id", currentCompanyId)
        .order("name"),
      supabase
        .from("suppliers")
        .select("id, name, logo_url")
        .eq("company_id", currentCompanyId)
        .order("name"),
    ]);
    setBrands((bData ?? []) as BrandLogo[]);
    setSuppliers((sData ?? []) as SupplierCompany[]);
    setLoading(false);
  }, [currentCompanyId]);

  useEffect(() => { load(); }, [load]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const { error } = await supabase.from("brand_logos").delete().eq("id", deleteTarget.id);
    setDeleting(false);
    setDeleteTarget(null);
    if (error) { toast.error(error.message); return; }
    toast.success("Marca removida.");
    load();
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      {/* Cabeçalho */}
      <div className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
            <Truck className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold">Fornecedores</h1>
            <p className="text-sm text-muted-foreground">Marcas e fornecedores da sua empresa.</p>
          </div>
        </div>
        {isOwner && (
          <Button
            size="sm"
            className="gap-1.5"
            onClick={() => { setEditingBrand(null); setDialogOpen(true); }}
          >
            <Plus className="h-3.5 w-3.5" /> Nova marca
          </Button>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex flex-col items-center rounded-xl border p-5">
              <Skeleton className="mb-3 h-20 w-20 rounded-lg" />
              <Skeleton className="h-4 w-24" />
            </div>
          ))}
        </div>
      ) : (
        <>
          {/* Seção: Fornecedores */}
          {(suppliers.length > 0 || brands.length > 0) && (
            <section className="mb-8">
              <h2 className="mb-3 text-sm font-semibold text-muted-foreground">Fornecedores</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {suppliers.map((s) => (
                  <SupplierCard key={s.id} supplier={s} />
                ))}
                {suppliers.length === 0 && (
                  <p className="col-span-full py-4 text-center text-sm text-muted-foreground">
                    Nenhum fornecedor cadastrado.
                  </p>
                )}
              </div>
            </section>
          )}

          {/* Seção: Marcas */}
          <section>
            <h2 className="mb-3 text-sm font-semibold text-muted-foreground">
              Marcas{brands.length > 0 ? ` (${brands.length})` : ""}
            </h2>
            {brands.length > 0 ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {brands.map((b) => (
                  <BrandCard
                    key={b.id}
                    brand={b}
                    onEdit={() => { setEditingBrand(b); setDialogOpen(true); }}
                    onDelete={() => setDeleteTarget(b)}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed bg-card py-12 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                  <Building2 className="h-6 w-6 text-muted-foreground/40" />
                </div>
                <p className="mb-1 text-sm font-medium">Nenhuma marca cadastrada</p>
                <p className="mb-4 text-xs text-muted-foreground">
                  Cadastre as marcas dos seus fornecedores para exibi-las na loja.
                </p>
                {isOwner && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    onClick={() => { setEditingBrand(null); setDialogOpen(true); }}
                  >
                    <Plus className="h-3.5 w-3.5" /> Cadastrar primeira marca
                  </Button>
                )}
              </div>
            )}
          </section>
        </>
      )}

      {/* Dialog de criar/editar marca */}
      {currentCompanyId && (
        <BrandDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          brand={editingBrand}
          companyId={currentCompanyId}
          onSaved={load}
        />
      )}

      {/* Confirmação de exclusão */}
      <AlertDialog open={deleteTarget !== null} onOpenChange={(o) => { if (!o) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover marca?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação não pode ser desfeita. A marca "{deleteTarget?.name}" será removida.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? "Removendo..." : "Remover"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
