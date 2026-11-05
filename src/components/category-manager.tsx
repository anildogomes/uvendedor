import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Folder, FolderPlus, Pencil, Trash2, ChevronDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { categoriesQuery } from "@/lib/product-categories-query";
import { categoryPath, type ProductCategory } from "@/lib/product-categories";
import { supabase } from "@/integrations/supabase/client";
import { CategoryEditor } from "@/components/category-editor";
import { CategoryProducts } from "@/components/category-products";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

export interface CategoryManagerProps { companyId: string }

export function CategoryManager({ companyId }: CategoryManagerProps) {
  const client = useQueryClient();
  const categories = useQuery(categoriesQuery(companyId));
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState<{ category?: ProductCategory; parentId?: string } | null>(null);
  const [deleting, setDeleting] = useState<ProductCategory | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const list = categories.data ?? [];
  const remove = useMutation({
    mutationFn: async (category: ProductCategory) => {
      if (list.some((c) => c.parent_id === category.id)) throw new Error("Mova ou exclua as subcategorias antes de excluir esta categoria.");
      const { error } = await supabase.from("product_categories").delete().eq("id", category.id).eq("company_id", companyId);
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => { setDeleting(null); await client.invalidateQueries({ queryKey: ["product-categories", companyId] }); await client.invalidateQueries({ queryKey: ["category-assignments", companyId] }); toast.success("Categoria excluída; produtos preservados."); },
    onError: (error) => toast.error(error.message),
  });
  return <section className="mt-8 border-t border-border pt-6">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Categorias e subcategorias</h2><Button variant="outline" onClick={() => setEditor({})}><FolderPlus className="h-4 w-4" />Nova categoria</Button></div>
    <Input className="mb-4" aria-label="Buscar categorias" placeholder="Buscar categorias" value={search} onChange={(e) => setSearch(e.target.value)} />
    {categories.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : categories.error ? <p role="alert" className="text-sm text-destructive">{categories.error.message}</p> : <div className="divide-y divide-border">
      {list.length === 0 && <p className="py-6 text-sm text-muted-foreground">Nenhuma categoria cadastrada.</p>}
      {list.filter((c) => categoryPath(c, list).toLocaleLowerCase().includes(search.toLocaleLowerCase())).sort((a, b) => categoryPath(a, list).localeCompare(categoryPath(b, list))).map((c) => <div key={c.id} className="py-3">
        <div className="flex items-center gap-2"><Folder className="h-4 w-4 shrink-0 text-primary" /><span className="min-w-0 flex-1 break-words text-sm font-medium">{categoryPath(c, list)}</span>
          <Button size="icon" variant="ghost" title="Criar subcategoria" aria-label={`Criar subcategoria em ${c.name}`} onClick={() => setEditor({ parentId: c.id })}><FolderPlus className="h-4 w-4" /></Button>
          <Button size="icon" variant="ghost" title="Editar categoria" aria-label={`Editar ${c.name}`} onClick={() => setEditor({ category: c })}><Pencil className="h-4 w-4" /></Button>
          <Button size="icon" variant="ghost" title="Excluir categoria" aria-label={`Excluir ${c.name}`} onClick={() => setDeleting(c)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
          <Button size="icon" variant="ghost" title="Ver produtos" aria-label={`Ver produtos de ${c.name}`} aria-expanded={expanded === c.id} onClick={() => setExpanded(expanded === c.id ? null : c.id)}><ChevronDown className="h-4 w-4" /></Button>
        </div>
        {expanded === c.id && <CategoryProducts key={c.id} companyId={companyId} categoryId={c.id} />}
      </div>)}
    </div>}
    <Dialog open={Boolean(editor)} onOpenChange={(open) => { if (!open) setEditor(null); }}><DialogContent className="max-h-[85dvh] overflow-y-auto"><DialogHeader><DialogTitle>{editor?.category ? "Editar categoria" : editor?.parentId ? "Nova subcategoria" : "Nova categoria"}</DialogTitle></DialogHeader>{editor && <CategoryEditor companyId={companyId} categories={list} {...editor} onSaved={() => setEditor(null)} onCancel={() => setEditor(null)} />}</DialogContent></Dialog>
    <AlertDialog open={Boolean(deleting)} onOpenChange={(open) => { if (!open) setDeleting(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Excluir {deleting?.name}?</AlertDialogTitle><AlertDialogDescription>Os produtos não serão excluídos e permanecerão nas outras categorias. Categorias com subcategorias precisam ser reorganizadas antes.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={remove.isPending}>Cancelar</AlertDialogCancel><AlertDialogAction disabled={remove.isPending || list.some((c) => c.parent_id === deleting?.id)} onClick={(event) => { event.preventDefault(); if (deleting) remove.mutate(deleting); }}>Excluir categoria</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </section>;
}