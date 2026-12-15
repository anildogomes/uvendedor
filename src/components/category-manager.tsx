import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Folder, FolderPlus, Pencil, Power, ChevronDown, Loader2, Layers3, Package, Trash2, PackageSearch } from "lucide-react";
import { toast } from "sonner";
import { categoriesQuery } from "@/lib/product-categories-query";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { supabase } from "@/integrations/supabase/client";
import { CategoryEditor } from "@/components/category-editor";
import { CategoryProducts } from "@/components/category-products";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

type CategoryAssignment = { id: string; product_id: string; category_id: string };

export interface CategoryManagerProps { companyId: string }

export function CategoryManager({ companyId }: CategoryManagerProps) {
  const client = useQueryClient();
  const categories = useQuery(categoriesQuery(companyId));
  const assignments = useQuery({
    queryKey: ["category-assignments", companyId],
    queryFn: () => fetchAllRows<CategoryAssignment>(() =>
      supabase.from("product_category_assignments")
        .select("id, product_id, category_id")
        .eq("company_id", companyId),
    ),
  });
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState<{ mode: "line" | "category"; categoryId?: string; parentId?: string } | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [productsFor, setProductsFor] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string; subCount: number } | null>(null);

  const all = useMemo(() => categories.data ?? [], [categories.data]);
  const lines = useMemo(() => all.filter((item) => item.parent_id === null), [all]);
  const childrenByParent = useMemo(() => {
    const map = new Map<string, typeof all>();
    for (const item of all.filter((entry) => entry.parent_id !== null)) {
      const parentId = item.parent_id!;
      const siblings = map.get(parentId) ?? [];
      siblings.push(item);
      map.set(parentId, siblings);
    }
    return map;
  }, [all]);

  const productCounts = useMemo(() => {
    const direct = new Map<string, number>();
    for (const assignment of assignments.data ?? []) {
      direct.set(assignment.category_id, (direct.get(assignment.category_id) ?? 0) + 1);
    }
    const lineCounts = new Map<string, number>();
    for (const line of lines) {
      const children = childrenByParent.get(line.id) ?? [];
      const ids = new Set([line.id, ...children.map((child) => child.id)]);
      lineCounts.set(line.id, (assignments.data ?? []).filter((assignment) => ids.has(assignment.category_id)).length);
    }
    return { direct, line: lineCounts };
  }, [assignments.data, childrenByParent, lines]);

  const toggleCategory = useMutation({
    mutationFn: async ({ id, isActive, name }: { id: string; isActive: boolean; name: string }) => {
      const { error } = await supabase
        .from("product_categories")
        .update({ is_active: isActive })
        .eq("id", id)
        .eq("company_id", companyId);
      if (error) throw new Error(error.message);
      return { name, isActive };
    },
    onSuccess: async ({ name, isActive }) => {
      await client.invalidateQueries({ queryKey: ["product-categories", companyId] });
      await client.invalidateQueries({ queryKey: ["category-assignments", companyId] });
      await client.invalidateQueries({ queryKey: ["category-products", companyId] });
      toast.success(`"${name}" foi ${isActive ? "ativada" : "desativada"}. Os produtos e o estoque não foram alterados.`);
    },
    onError: (error) => toast.error(error.message),
  });

  const deleteTree = useMutation({
    mutationFn: async (target: { id: string; name: string }) => {
      const ids = new Set<string>([target.id]);
      const collect = (parentId: string) => {
        for (const child of childrenByParent.get(parentId) ?? []) {
          if (ids.has(child.id)) continue;
          ids.add(child.id);
          collect(child.id);
        }
      };
      collect(target.id);
      const list = [...ids];
      for (let start = 0; start < list.length; start += 100) {
        const chunk = list.slice(start, start + 100);
        const { error } = await supabase
          .from("product_category_assignments")
          .delete()
          .eq("company_id", companyId)
          .in("category_id", chunk);
        if (error) throw new Error(error.message);
      }
      const depth = (id: string): number => {
        let level = 0;
        let current = all.find((item) => item.id === id);
        while (current?.parent_id) {
          level += 1;
          const parentId: string = current.parent_id;
          current = all.find((item) => item.id === parentId);
        }
        return level;
      };
      const ordered = [...list].sort((a, b) => depth(b) - depth(a));
      for (const id of ordered) {
        const { error } = await supabase
          .from("product_categories")
          .delete()
          .eq("id", id)
          .eq("company_id", companyId);
        if (error) throw new Error(error.message);
      }
      return { name: target.name, ids: list };
    },
    onSuccess: async ({ name, ids }) => {
      setDeleteTarget(null);
      setExpanded((current) => (current && ids.includes(current) ? null : current));
      setProductsFor((current) => (current && ids.includes(current) ? null : current));
      await client.invalidateQueries({ queryKey: ["product-categories", companyId] });
      await client.invalidateQueries({ queryKey: ["category-assignments", companyId] });
      await client.invalidateQueries({ queryKey: ["category-products", companyId] });
      toast.success(`"${name}" foi excluída. Os produtos continuam cadastrados no sistema.`);
    },
    onError: (error) => toast.error(error.message),
  });

  const normalizedSearch = search.trim().toLocaleLowerCase();
  const visibleLines = lines.filter((line) => {
    if (!showInactive && !line.is_active) return false;
    if (!normalizedSearch) return true;
    const children = childrenByParent.get(line.id) ?? [];
    return line.name.toLocaleLowerCase().includes(normalizedSearch)
      || children.some((child) => child.name.toLocaleLowerCase().includes(normalizedSearch));
  });

  const isLoading = categories.isPending || assignments.isPending;
  const loadError = categories.error ?? assignments.error;

  return <section className="mt-8 border-t border-border pt-6">
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold">Linhas e categorias</h2>
        <p className="mt-1 text-sm text-muted-foreground">Organize os produtos por linhas e categorize cada linha.</p>
      </div>
      <Button onClick={() => setEditor({ mode: "line" })}><Layers3 className="h-4 w-4" />Nova linha</Button>
    </div>

    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
      <Input className="sm:max-w-sm" aria-label="Buscar linhas e categorias" placeholder="Buscar linhas ou categorias" value={search} onChange={(event) => setSearch(event.target.value)} />
      <Button variant={showInactive ? "secondary" : "ghost"} size="sm" onClick={() => setShowInactive((value) => !value)}>
        {showInactive ? "Ocultar desativadas" : "Mostrar desativadas"}
      </Button>
    </div>

    {isLoading ? <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" />Carregando linhas...</div>
      : loadError ? <p role="alert" className="text-sm text-destructive">{loadError.message}</p>
      : visibleLines.length === 0 ? <div className="rounded-xl border border-dashed border-border py-8 text-center text-sm text-muted-foreground">Nenhuma linha encontrada.</div>
      : <div className="space-y-3">
        {visibleLines.map((line) => {
          const children = (childrenByParent.get(line.id) ?? [])
            .filter((child) => showInactive || child.is_active)
            .filter((child) => !normalizedSearch || child.name.toLocaleLowerCase().includes(normalizedSearch));
          const isExpanded = expanded === line.id;
          return <div key={line.id} className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex items-center gap-3 p-3 sm:p-4">
              <Button variant="ghost" size="icon" aria-label={isExpanded ? `Recolher ${line.name}` : `Expandir ${line.name}`} aria-expanded={isExpanded} onClick={() => setExpanded(isExpanded ? null : line.id)}>
                <ChevronDown className={`h-4 w-4 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
              </Button>
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Layers3 className="h-5 w-5" /></div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold">{line.name}</p>
                  {!line.is_active && <Badge variant="secondary">Desativada</Badge>}
                </div>
                <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground"><Package className="h-3.5 w-3.5" />{productCounts.line.get(line.id) ?? 0} produto(s) na linha</p>
              </div>
              <Button size="icon" variant="ghost" title="Editar linha" aria-label={`Editar linha ${line.name}`} onClick={() => setEditor({ mode: "line", categoryId: line.id })}><Pencil className="h-4 w-4" /></Button>
              <Button size="icon" variant="ghost" title={line.is_active ? "Desativar linha" : "Ativar linha"} aria-label={`${line.is_active ? "Desativar" : "Ativar"} linha ${line.name}`} disabled={toggleCategory.isPending} onClick={() => toggleCategory.mutate({ id: line.id, isActive: !line.is_active, name: line.name })}><Power className={`h-4 w-4 ${line.is_active ? "text-muted-foreground" : "text-emerald-600"}`} /></Button>
              <Button size="icon" variant="ghost" title="Excluir linha" aria-label={`Excluir linha ${line.name}`} disabled={deleteTree.isPending} onClick={() => setDeleteTarget({ id: line.id, name: line.name, subCount: (childrenByParent.get(line.id) ?? []).length })}><Trash2 className="h-4 w-4 text-destructive" /></Button>
            </div>

            {isExpanded && <div className="border-t border-border bg-muted/20 p-3 sm:p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <p className="text-sm font-medium">Categorias da linha</p>
                <Button size="sm" variant="outline" onClick={() => setEditor({ mode: "category", parentId: line.id })}><FolderPlus className="h-4 w-4" />Nova categoria</Button>
              </div>
              {children.length === 0 ? <p className="rounded-lg border border-dashed border-border px-3 py-5 text-center text-sm text-muted-foreground">Nenhuma categoria nesta linha.</p> : <div className="divide-y divide-border rounded-lg border border-border bg-background">
                {children.map((category) => <div key={category.id}>
                  <div className="flex flex-wrap items-center gap-2 p-3 sm:flex-nowrap">
                    <div className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-primary/10 text-primary"><Folder className="h-4 w-4" /></div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2"><p className="truncate text-sm font-medium">{category.name}</p>{!category.is_active && <Badge variant="secondary">Desativada</Badge>}</div>
                      <p className="text-xs text-muted-foreground">{productCounts.direct.get(category.id) ?? 0} produto(s)</p>
                    </div>
                    <Button size="icon" variant="ghost" title={productsFor === category.id ? "Ocultar produtos" : "Ver produtos da categoria"} aria-label={`${productsFor === category.id ? "Ocultar" : "Ver"} produtos da categoria ${category.name}`} aria-expanded={productsFor === category.id} onClick={() => setProductsFor(productsFor === category.id ? null : category.id)}><PackageSearch className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" title="Editar categoria" aria-label={`Editar categoria ${category.name}`} onClick={() => setEditor({ mode: "category", categoryId: category.id, parentId: line.id })}><Pencil className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" title={category.is_active ? "Desativar categoria" : "Ativar categoria"} aria-label={`${category.is_active ? "Desativar" : "Ativar"} categoria ${category.name}`} disabled={toggleCategory.isPending} onClick={() => toggleCategory.mutate({ id: category.id, isActive: !category.is_active, name: category.name })}><Power className={`h-4 w-4 ${category.is_active ? "text-muted-foreground" : "text-emerald-600"}`} /></Button>
                    <Button size="icon" variant="ghost" title="Excluir categoria" aria-label={`Excluir categoria ${category.name}`} disabled={deleteTree.isPending} onClick={() => setDeleteTarget({ id: category.id, name: category.name, subCount: 0 })}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                  </div>
                  {productsFor === category.id && <div className="px-3 pb-3"><CategoryProducts companyId={companyId} categoryId={category.id} /></div>}
                </div>)}
              </div>}
              <div className="mt-4">
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Produtos direto na linha</p>
                <CategoryProducts companyId={companyId} categoryId={line.id} />
              </div>
            </div>}
          </div>;
        })}
      </div>}

    <Dialog open={Boolean(editor)} onOpenChange={(open) => { if (!open) setEditor(null); }}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>{editor?.mode === "line" ? (editor.categoryId ? "Editar linha" : "Nova linha") : (editor?.categoryId ? "Editar categoria" : "Nova categoria")}</DialogTitle></DialogHeader>
        {editor && <CategoryEditor companyId={companyId} categories={all} mode={editor.mode} categoryId={editor.categoryId} parentId={editor.parentId} onSaved={() => setEditor(null)} onCancel={() => setEditor(null)} />}
      </DialogContent>
    </Dialog>

    <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open && !deleteTree.isPending) setDeleteTarget(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Excluir "{deleteTarget?.name}"?</AlertDialogTitle>
          <AlertDialogDescription>
            {deleteTarget && deleteTarget.subCount > 0 ? `A linha e suas ${deleteTarget.subCount} subcategoria(s) serão excluídas. ` : ""}
            Os produtos NÃO serão apagados: eles permanecem no cadastro de produtos e nas outras categorias, apenas saem desta categoria.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleteTree.isPending}>Cancelar</AlertDialogCancel>
          <AlertDialogAction disabled={deleteTree.isPending} onClick={(event) => { event.preventDefault(); if (deleteTarget) deleteTree.mutate({ id: deleteTarget.id, name: deleteTarget.name }); }}>
            {deleteTree.isPending ? "Excluindo..." : "Excluir categoria"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>;
}
