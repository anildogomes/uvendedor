import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useState, useRef, useCallback } from "react";
import { toast } from "sonner";
import {
  FolderTree, Plus, Pencil, Trash2, ImagePlus, ChevronRight, ChevronDown,
  Loader2, ArrowLeft, FolderOpen, Folder, Search, MoreHorizontal,
  FolderPlus, ArrowUp, FileQuestion,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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

// ─── Tree Node ───────────────────────────────────────────────────────────────
type TreeNode = Category & { children: TreeNode[]; expanded: boolean };

function buildTree(cats: Category[], expandedIds: Set<string>): TreeNode[] {
  const map = new Map<string, TreeNode>();
  cats.forEach((c) => map.set(c.id, { ...c, children: [], expanded: expandedIds.has(c.id) }));
  const roots: TreeNode[] = [];
  map.forEach((node) => {
    if (node.parent_id && map.has(node.parent_id)) {
      map.get(node.parent_id)!.children.push(node);
    } else {
      roots.push(node);
    }
  });
  roots.sort((a, b) => a.position - b.position);
  map.forEach((n) => n.children.sort((a, b) => a.position - b.position));
  return roots;
}

function flattenTree(nodes: TreeNode[]): TreeNode[] {
  const out: TreeNode[] = [];
  function walk(ns: TreeNode[]) {
    ns.forEach((n) => { out.push(n); if (n.expanded) walk(n.children); });
  }
  walk(nodes);
  return out;
}

function getBreadcrumb(cats: Category[], targetId: string | null): Category[] {
  const crumbs: Category[] = [];
  let cur = targetId;
  while (cur) {
    const cat = cats.find((c) => c.id === cur);
    if (!cat) break;
    crumbs.unshift(cat);
    cur = cat.parent_id;
  }
  return crumbs;
}

function countDescendants(cats: Category[], parentId: string): number {
  return cats.filter((c) => c.parent_id === parentId).reduce(
    (acc, child) => acc + 1 + countDescendants(cats, child.id), 0
  );
}

// ─── Tree Item ────────────────────────────────────────────────────────────────
type TreeItemProps = {
  node: TreeNode;
  depth: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
  onNewChild: (parent: Category) => void;
  onEdit: (cat: Category) => void;
  onDelete: (cat: Category) => void;
  onMove: (draggedId: string, newParentId: string | null) => void;
  allCats: Category[];
};

function TreeItem({
  node, depth, selectedId, onSelect, onToggle, onNewChild,
  onEdit, onDelete, onMove, allCats,
}: TreeItemProps) {
  const [dragOver, setDragOver] = useState(false);

  const handleDragStart = (e: React.DragEvent) => {
    e.dataTransfer.setData("text/plain", node.id);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!e.currentTarget.getAttribute("data-droppable")) return;
    if (e.currentTarget.getAttribute("data-id") === node.id) return;
    setDragOver(true);
  };

  const handleDragLeave = () => setDragOver(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const draggedId = e.dataTransfer.getData("text/plain");
    if (!draggedId || draggedId === node.id) return;
    // Prevent dropping a parent into its own descendant
    const isDescendant = (parentId: string, childId: string): boolean => {
      const child = allCats.find((c) => c.id === childId);
      if (!child) return false;
      if (child.parent_id === parentId) return true;
      if (!child.parent_id) return false;
      return isDescendant(parentId, child.parent_id);
    };
    if (isDescendant(node.id, draggedId)) {
      toast.error("Não é possível mover uma pasta para dentro de suas subpastas.");
      return;
    }
    onMove(draggedId, node.id);
  };

  const handleDragEnd = () => setDragOver(false);

  return (
    <>
      <div
        data-id={node.id}
        data-droppable="true"
        draggable
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onDragEnd={handleDragEnd}
        onClick={() => onSelect(node.id)}
        className={`group flex items-center gap-1.5 rounded-md px-2 py-1.5 cursor-pointer select-none text-sm transition-colors ${
          selectedId === node.id
            ? "bg-primary/10 text-primary font-medium"
            : "hover:bg-muted text-foreground"
        } ${dragOver ? "ring-2 ring-primary/50 bg-primary/5" : ""}`}
        style={{ paddingLeft: `${depth * 16 + 8}px` }}
      >
        {/* Toggle expand */}
        <button
          onClick={(e) => { e.stopPropagation(); onToggle(node.id); }}
          className="shrink-0 rounded-sm p-0.5 hover:bg-black/10"
        >
          {node.children.length > 0 ? (
            node.expanded
              ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
              : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
          ) : <span className="h-3.5 w-3.5 block" />}
        </button>

        {/* Folder icon */}
        {node.expanded && node.children.length > 0
          ? <FolderOpen className="h-4 w-4 shrink-0 text-primary" />
          : <Folder className="h-4 w-4 shrink-0 text-primary" />}

        {/* Name */}
        <span className="flex-1 truncate">{node.name}</span>

        {/* Count badge */}
        {node.children.length > 0 && (
          <span className="text-xs text-muted-foreground mr-1">{node.children.length}</span>
        )}

        {/* Actions menu */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
            <button className="opacity-0 group-hover:opacity-100 rounded-sm p-0.5 hover:bg-black/10 transition-opacity">
              <MoreHorizontal className="h-3.5 w-3.5 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="right">
            <DropdownMenuItem onClick={() => onNewChild(node)}>
              <FolderPlus className="mr-2 h-4 w-4" />Nova subpasta
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onEdit(node)}>
              <Pencil className="mr-2 h-4 w-4" />Editar
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => onDelete(node)}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="mr-2 h-4 w-4" />Excluir
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Children */}
      {node.expanded && node.children.map((child) => (
        <TreeItem
          key={child.id}
          node={child}
          depth={depth + 1}
          selectedId={selectedId}
          onSelect={onSelect}
          onToggle={onToggle}
          onNewChild={onNewChild}
          onEdit={onEdit}
          onDelete={onDelete}
          onMove={onMove}
          allCats={allCats}
        />
      ))}
    </>
  );
}

// ─── Main Component ──────────────────────────────────────────────────────────
function CategoriesPage() {
  const { slug } = useParams({ from: "/app/$slug/produtos/categorias" });
  const { currentCompanyId } = useAuth();

  const [allCategories, setAllCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  // Current folder in view
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);

  // Tree state
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  // Dialogs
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

  // Search
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Category[] | null>(null);

  // Drop zone for root
  const [rootDragOver, setRootDragOver] = useState(false);

  const load = useCallback(async () => {
    if (!currentCompanyId) return;
    setLoading(true);
    const { data } = await supabase
      .from("product_categories")
      .select("*")
      .eq("company_id", currentCompanyId)
      .order("position");
    if (data) setAllCategories(data as Category[]);
    setLoading(false);
  }, [currentCompanyId]);

  useEffect(() => { void load(); }, [load]);

  const tree = buildTree(allCategories, expandedIds);
  const breadcrumb = getBreadcrumb(allCategories, currentFolderId);
  const currentChildren = searchResults
    ? searchResults
    : allCategories.filter((c) => c.parent_id === currentFolderId);
  const currentFolder = currentFolderId
    ? allCategories.find((c) => c.id === currentFolderId) ?? null
    : null;

  // ─── Actions ────────────────────────────────────────────────────────────────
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
    let imageUrl = editing?.image_url ?? null;

    if (imageFile) {
      try {
        const { uploadCategoryImage } = await import("@/lib/category-image.functions");
        imageUrl = await uploadCategoryImage({
          companyId: currentCompanyId,
          file: imageFile,
        }) as string | null;
        if (!imageUrl) throw new Error("Retorno vazio do upload");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao enviar imagem");
        setSaving(false);
        return;
      }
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
      toast.success("Pasta atualizada");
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
      toast.success("Pasta criada");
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
    toast.success("Pasta removida");
    setDeleteConfirm(null);
    if (currentFolderId === deleteConfirm.id) setCurrentFolderId(null);
    void load();
  };

  const handleToggle = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleMove = async (draggedId: string, newParentId: string | null) => {
    const { error } = await supabase
      .from("product_categories")
      .update({ parent_id: newParentId })
      .eq("id", draggedId);
    if (error) { toast.error(error.message); return; }
    toast.success("Pasta movida");
    void load();
  };

  const handleSearch = async (q: string) => {
    setSearchQuery(q);
    if (!q.trim()) { setSearchResults(null); return; }
    const lower = q.toLowerCase();
    setSearchResults(allCategories.filter((c) => c.name.toLowerCase().includes(lower)));
  };

  const handleGoUp = () => {
    if (!currentFolderId) return;
    const parent = allCategories.find((c) => c.id === currentFolder?.parent_id);
    setCurrentFolderId(parent?.id ?? null);
    setSearchResults(null);
    setSearchQuery("");
  };

  // ─── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="flex h-[calc(100vh-8rem)] gap-4 px-4 pb-4">
      {/* ── Left panel: Tree ── */}
      <div className="w-64 shrink-0 flex flex-col rounded-xl border bg-card">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="text-sm font-semibold">Pastas</span>
          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => openNew()}>
            <FolderPlus className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto py-1.5">
          {/* Root item */}
          <div
            data-id="__root__"
            data-droppable="true"
            onDragOver={(e) => { e.preventDefault(); setRootDragOver(true); }}
            onDragLeave={() => setRootDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setRootDragOver(false);
              const draggedId = e.dataTransfer.getData("text/plain");
              if (draggedId) handleMove(draggedId, null);
            }}
            onClick={() => { setCurrentFolderId(null); setSearchResults(null); setSearchQuery(""); }}
            className={`group flex items-center gap-1.5 rounded-md px-2 py-1.5 cursor-pointer select-none text-sm transition-colors mx-1 mb-0.5 ${
              currentFolderId === null ? "bg-primary/10 text-primary font-medium" : "hover:bg-muted"
            } ${rootDragOver ? "ring-2 ring-primary/50 bg-primary/5" : ""}`}
          >
            <FolderOpen className="h-4 w-4 shrink-0 text-primary" />
            <span className="flex-1">Raiz</span>
            <Button
              size="icon"
              variant="ghost"
              className="opacity-0 group-hover:opacity-100 h-6 w-6 shrink-0"
              onClick={(e) => { e.stopPropagation(); openNew(); }}
            >
              <Plus className="h-3.5 w-3.5" />
            </Button>
          </div>

          {/* Tree nodes */}
          {loading ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : tree.length === 0 ? (
            <p className="px-3 py-4 text-xs text-muted-foreground text-center">
              Nenhuma pasta ainda.{' '}
              <button
                onClick={() => openNew()}
                className="text-primary underline"
              >
                Criar primeira
              </button>
            </p>
          ) : (
            tree.map((node) => (
              <TreeItem
                key={node.id}
                node={node}
                depth={0}
                selectedId={currentFolderId}
                onSelect={(id) => {
                  setCurrentFolderId(id);
                  setSearchResults(null);
                  setSearchQuery("");
                }}
                onToggle={handleToggle}
                onNewChild={openNew}
                onEdit={openEdit}
                onDelete={(cat) => {
                  const descCount = countDescendants(allCategories, cat.id);
                  if (descCount > 0) {
                    toast.error(`Esta pasta contém ${descCount} subpasta${descCount > 1 ? "s" : ""}. Remova-as primeiro.`);
                    return;
                  }
                  setDeleteConfirm(cat);
                }}
                onMove={handleMove}
                allCats={allCategories}
              />
            ))
          )}
        </div>
      </div>

      {/* ── Right panel: Content ── */}
      <div className="flex-1 flex flex-col rounded-xl border bg-card overflow-hidden">
        {/* Toolbar */}
        <div className="flex items-center gap-2 border-b px-4 py-2">
          <Link to="/app/$slug/produtos/" params={{ slug }}>
            <Button size="icon" variant="ghost" className="h-8 w-8">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>

          {currentFolderId && (
            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={handleGoUp}>
              <ArrowUp className="h-4 w-4" />
            </Button>
          )}

          {/* Breadcrumb */}
          <nav className="flex items-center gap-1 text-sm flex-1 min-w-0">
            {breadcrumb.map((crumb, i) => (
              <span key={crumb.id} className="flex items-center gap-1 min-w-0">
                {i > 0 && <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />}
                <button
                  onClick={() => { setCurrentFolderId(crumb.id); setSearchResults(null); setSearchQuery(""); }}
                  className={`truncate max-w-[120px] hover:text-primary transition-colors ${
                    i === breadcrumb.length - 1 ? "font-medium text-foreground" : "text-muted-foreground"
                  }`}
                >
                  {crumb.name}
                </button>
              </span>
            ))}
            {!currentFolderId && (
              <span className="text-muted-foreground">Raiz</span>
            )}
          </nav>

          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Buscar pastas..."
              value={searchQuery}
              onChange={(e) => void handleSearch(e.target.value)}
              className="h-8 w-48 pl-8 text-sm"
            />
          </div>

          <Button size="sm" className="gap-1.5" onClick={() => openNew(currentFolder || undefined)}>
            <FolderPlus className="h-4 w-4" />Nova pasta
          </Button>
        </div>

        {/* Content area */}
        <div className="flex-1 overflow-y-auto p-4">
          {loading ? (
            <div className="flex items-center justify-center h-48">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : currentChildren.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-center">
              <div className="grid h-16 w-16 place-items-center rounded-2xl bg-muted mb-4">
                <FolderTree className="h-8 w-8 text-muted-foreground" />
              </div>
              {searchResults !== null ? (
                <>
                  <p className="font-medium">Nenhum resultado para "{searchQuery}"</p>
                  <p className="mt-1 text-sm text-muted-foreground">Tente outro termo de busca.</p>
                </>
              ) : (
                <>
                  <p className="font-medium">Pasta vazia</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {currentFolderId ? "Esta pasta ainda não contém subpastas." : "Organize seus produtos criando pastas."}
                  </p>
                  <Button
                    variant="outline"
                    className="mt-4 gap-1.5"
                    onClick={() => openNew(currentFolder || undefined)}
                  >
                    <FolderPlus className="h-4 w-4" />Criar primeira pasta
                  </Button>
                </>
              )}
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-2 mb-3 text-sm text-muted-foreground">
                <FolderTree className="h-4 w-4" />
                <span>{currentChildren.length} pasta{currentChildren.length !== 1 ? "s" : ""}</span>
                {searchResults !== null && (
                  <button
                    onClick={() => { setSearchResults(null); setSearchQuery(""); }}
                    className="ml-auto text-xs text-primary underline"
                  >
                    Limpar busca
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                {currentChildren.map((cat) => (
                  <div
                    key={cat.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", cat.id);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDoubleClick={() => {
                      setCurrentFolderId(cat.id);
                      setSearchResults(null);
                      setSearchQuery("");
                    }}
                    className="group relative flex flex-col items-center rounded-xl border bg-background p-4 cursor-pointer hover:border-primary/40 hover:bg-primary/5 transition-all select-none"
                  >
                    {cat.image_url ? (
                      <img src={cat.image_url} alt={cat.name} className="h-12 w-12 rounded-lg object-cover mb-2" />
                    ) : (
                      <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10 mb-2">
                        <FolderOpen className="h-6 w-6 text-primary" />
                      </div>
                    )}
                    <p className="text-xs font-medium text-center line-clamp-2 leading-tight">{cat.name}</p>
                    {cat.children?.length ? (
                      <p className="text-[10px] text-muted-foreground mt-0.5">{cat.children.length} sub</p>
                    ) : (
                      <p className="text-[10px] text-muted-foreground mt-0.5">vazia</p>
                    )}
                    {/* Actions */}
                    <div className="absolute top-1.5 right-1.5 flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={(e) => { e.stopPropagation(); openNew(cat); }}
                        className="rounded-sm p-1 bg-background/80 hover:bg-background text-muted-foreground hover:text-primary"
                        title="Nova subpasta"
                      >
                        <FolderPlus className="h-3 w-3" />
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); openEdit(cat); }}
                        className="rounded-sm p-1 bg-background/80 hover:bg-background text-muted-foreground hover:text-foreground"
                        title="Editar"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          const desc = countDescendants(allCategories, cat.id);
                          if (desc > 0) {
                            toast.error(`Remova ${desc} subpasta${desc > 1 ? "s" : ""} primeiro.`);
                            return;
                          }
                          setDeleteConfirm(cat);
                        }}
                        className="rounded-sm p-1 bg-background/80 hover:bg-background text-muted-foreground hover:text-destructive"
                        title="Excluir"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Create/Edit Dialog ── */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Editar pasta" : "Nova pasta"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="relative flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border-2 border-dashed border-border bg-muted/50 hover:bg-muted transition cursor-pointer overflow-hidden"
              >
                {previewUrl ? (
                  <img src={previewUrl} alt="Preview" className="h-full w-full object-cover" />
                ) : (
                  <ImagePlus className="h-6 w-6 text-muted-foreground" />
                )}
              </button>
              <div>
                <p className="text-sm font-medium">Ícone da pasta</p>
                <p className="text-xs text-muted-foreground">JPG, PNG ou WebP, até 5MB</p>
              </div>
            </div>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
            <div>
              <Label>Nome *</Label>
              <Input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="Ex.: Bebidas, Eletrônicos..."
                className="mt-1"
              />
            </div>
            <div>
              <Label>Descrição</Label>
              <Textarea
                value={formDesc}
                onChange={(e) => setFormDesc(e.target.value)}
                placeholder="Breve descrição (opcional)"
                className="mt-1"
                rows={2}
              />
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

      {/* ── Delete Confirm Dialog ── */}
      <Dialog open={!!deleteConfirm} onOpenChange={() => setDeleteConfirm(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Excluir pasta</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground py-2">
            Deseja excluir <strong>{deleteConfirm?.name}</strong>? Esta ação não pode ser desfeita.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirm(null)}>Cancelar</Button>
            <Button variant="destructive" onClick={() => void handleDelete()} disabled={deleting}>
              {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Excluir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
