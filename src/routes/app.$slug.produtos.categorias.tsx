import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useState, useRef } from "react";
import { toast } from "sonner";
import {
  FolderTree, Plus, Pencil, Trash2, ImagePlus, ChevronRight, Loader2,
  ArrowLeft, GripVertical, ToggleLeft, ToggleRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/app/$slug/produtos/categorias")({
  head: () => ({ meta: [{ title: "Categorias — Uvendedor" }] }),
  component: CategoriesPage,
});

type Category = {
  id: string;
  company_id: string;
  name: string;
  slug: string;
  description: string | null;
  image_url: string | null;
  parent_id: string | null;
  position: number;
  is_active: boolean;
  created_at: string;
  children?: Category[];
};

function CategoriesPage() {
  const { slug } = useParams({ from: "/app/$slug/produtos/categorias" });
  const { currentCompanyId } = useAuth();

  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [formName, setFormName] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formParent, setFormParent] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<Category | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = async () => {
    if (!currentCompanyId) return;
    setLoading(true);
    const { data } = await supabase
      .from("product_categories")
      .select("*")
      .eq("company_id", currentCompanyId)
      .order("position");
    if (data) {
      const all: Category[] = data as Category[];
      const parents = all.filter((c) => !c.parent_id);
      const withChildren = parents.map((p) => ({
        ...p,
        children: all.filter((c) => c.parent_id === p.id),
      }));
      setCategories(withChildren);
    }
    setLoading(false);
  };

  useEffect(() => { void load(); }, [currentCompanyId]);

  const openNew = (parent?: Category) => {
    setEditing(null);
    setFormName("");
    setFormDesc("");
    setFormParent(parent?.id ?? "");
    setPreviewUrl(null);
    setImageFile(null);
    setDialogOpen(true);
  };

  const openEdit = (cat: Category) => {
    setEditing(cat);
    setFormName(cat.name);
    setFormDesc(cat.description ?? "");
    setFormParent(cat.parent_id ?? "");
    setPreviewUrl(cat.image_url);
    setImageFile(null);
    setDialogOpen(true);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setImageFile(f);
    setPreviewUrl(URL.createObjectURL(f));
  };

  const handleSave = async () => {
    if (!currentCompanyId || !formName.trim()) return;
    setSaving(true);
    let imageUrl = previewUrl;
    if (imageFile) {
      const ext = imageFile.name.split(".").pop();
      const path = `${currentCompanyId}/${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("category-images")
        .upload(path, imageFile, { upsert: true });
      if (upErr) { toast.error(upErr.message); setSaving(false); return; }
      const { data: urlData } = supabase.storage
        .from("category-images")
        .getPublicUrl(path);
      imageUrl = urlData.publicUrl;
    }
    const slugify = (s: string) =>
      s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const payload: Record<string, unknown> = {
      name: formName.trim(),
      slug: editing ? editing.slug : `${slugify(formName.trim())}-${Date.now()}`,
      description: formDesc.trim() || null,
      parent_id: formParent || null,
      image_url: imageUrl,
    };
    if (editing) {
      const { error } = await supabase
        .from("product_categories")
        .update(payload)
        .eq("id", editing.id);
      if (error) { toast.error(error.message); setSaving(false); return; }
      toast.success("Categoria atualizada");
    } else {
      const { data: pos } = await supabase
        .from("product_categories")
        .select("position")
        .eq("company_id", currentCompanyId)
        .eq("parent_id", formParent || null)
        .order("position", { ascending: false })
        .limit(1)
        .maybeSingle();
      const { error } = await supabase
        .from("product_categories")
        .insert({ ...payload, company_id: currentCompanyId, position: ((pos?.position ?? 0) + 1) });
      if (error) { toast.error(error.message); setSaving(false); return; }
      toast.success("Categoria criada");
    }
    setSaving(false);
    setDialogOpen(false);
    void load();
  };

  const handleDelete = async () => {
    if (!deleteConfirm) return;
    setDeleting(true);
    const { error } = await supabase
      .from("product_categories")
      .delete()
      .eq("id", deleteConfirm.id);
    setDeleting(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Categoria removida");
    setDeleteConfirm(null);
    void load();
  };

  const handleToggle = async (cat: Category) => {
    await supabase
      .from("product_categories")
      .update({ is_active: !cat.is_active })
      .eq("id", cat.id);
    void load();
  };

  const parentOptions = categories.map((c) => ({ id: c.id, name: c.name }));

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link to="/app/$slug/produtos/" params={{ slug }} className="text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
            <FolderTree className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold">Categorias</h1>
            <p className="text-sm text-muted-foreground">Organize seus produtos em categorias e subcategorias.</p>
          </div>
        </div>
        <Button onClick={() => openNew()}>
          <Plus className="mr-2 h-4 w-4" /> Nova Categoria
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : categories.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-12 text-center">
          <FolderTree className="mx-auto mb-3 h-10 w-10 text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground">Nenhuma categoria criada ainda.</p>
          <Button variant="outline" className="mt-4" onClick={() => openNew()}>
            <Plus className="mr-2 h-4 w-4" /> Criar primeira categoria
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          {categories.map((cat) => (
            <div key={cat.id} className="rounded-xl border bg-background">
              <div className="flex items-center gap-3 p-4">
                <GripVertical className="h-4 w-4 text-muted-foreground/40" />
                {cat.image_url ? (
                  <img src={cat.image_url} alt={cat.name} className="h-10 w-10 rounded-lg object-cover" />
                ) : (
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted">
                    <FolderTree className="h-5 w-5 text-muted-foreground" />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="font-medium truncate">{cat.name}</p>
                  {cat.description && <p className="text-xs text-muted-foreground truncate">{cat.description}</p>}
                </div>
                <button onClick={() => handleToggle(cat)} className="text-muted-foreground hover:text-foreground">
                  {cat.is_active ? <ToggleRight className="h-5 w-5 text-emerald-500" /> : <ToggleLeft className="h-5 w-5" />}
                </button>
                <Button variant="ghost" size="icon" onClick={() => openNew(cat)}><ChevronRight className="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon" onClick={() => openEdit(cat)}><Pencil className="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon" onClick={() => setDeleteConfirm(cat)} className="text-destructive hover:text-destructive"><Trash2 className="h-4 w-4" /></Button>
              </div>
              {cat.children && cat.children.length > 0 && (
                <div className="border-t px-4 py-2 space-y-1">
                  {cat.children.map((sub) => (
                    <div key={sub.id} className="flex items-center gap-3 py-2 pl-6">
                      {sub.image_url ? (
                        <img src={sub.image_url} alt={sub.name} className="h-8 w-8 rounded-lg object-cover" />
                      ) : (
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted">
                          <FolderTree className="h-4 w-4 text-muted-foreground" />
                        </div>
                      )}
                      <span className="flex-1 text-sm truncate">{sub.name}</span>
                      <button onClick={() => handleToggle(sub)} className="text-muted-foreground hover:text-foreground">
                        {sub.is_active ? <ToggleRight className="h-4 w-4 text-emerald-500" /> : <ToggleLeft className="h-4 w-4" />}
                      </button>
                      <Button variant="ghost" size="icon" onClick={() => openEdit(sub)} className="h-7 w-7"><Pencil className="h-3 w-3" /></Button>
                      <Button variant="ghost" size="icon" onClick={() => setDeleteConfirm(sub)} className="h-7 w-7 text-destructive hover:text-destructive"><Trash2 className="h-3 w-3" /></Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Dialog criar/editar */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Editar Categoria" : "Nova Categoria"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => fileRef.current?.click()} className="relative flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border-2 border-dashed border-border bg-muted/50 hover:bg-muted transition cursor-pointer overflow-hidden">
                {previewUrl ? <img src={previewUrl} alt="Preview" className="h-full w-full object-cover" /> : <ImagePlus className="h-6 w-6 text-muted-foreground" />}
              </button>
              <div>
                <p className="text-sm font-medium">Imagem da categoria</p>
                <p className="text-xs text-muted-foreground">JPG ou PNG, até 2MB</p>
              </div>
            </div>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
            <div>
              <Label>Nome *</Label>
              <Input value={formName} onChange={(e) => setFormName(e.target.value)} placeholder="Ex.: Bebidas" className="mt-1" />
            </div>
            <div>
              <Label>Descrição</Label>
              <Textarea value={formDesc} onChange={(e) => setFormDesc(e.target.value)} placeholder="Breve descrição (opcional)" className="mt-1" rows={2} />
            </div>
            <div>
              <Label>Subcategoria de</Label>
              <select value={formParent} onChange={(e) => setFormParent(e.target.value)} className="mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm">
                <option value="">Nenhuma (categoria principal)</option>
                {parentOptions.map((p) => editing?.id !== p.id && (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancelar</Button>
            <Button onClick={() => void handleSave()} disabled={saving || !formName.trim()}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editing ? "Salvar" : "Criar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog confirmar exclusão */}
      <Dialog open={!!deleteConfirm} onOpenChange={() => setDeleteConfirm(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Remover categoria</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground py-2">
            Deseja remover <strong>{deleteConfirm?.name}</strong>{deleteConfirm?.children?.length ? " e suas subcategorias" : ""}? Esta ação não pode ser desfeita.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirm(null)}>Cancelar</Button>
            <Button variant="destructive" onClick={() => void handleDelete()} disabled={deleting}>
              {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Remover
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
