import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderPlus, Loader2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { categoriesQuery, assignmentsQuery } from "@/lib/product-categories-query";
import { assignmentSummary } from "@/lib/product-categories";
import { CategoryEditor } from "@/components/category-editor";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";

export interface ProductCategoryDialogProps {
  companyId: string;
  productIds: string[];
  onClose: () => void;
  onSaved: () => void;
}

export function ProductCategoryDialog({ companyId, productIds, onClose, onSaved }: ProductCategoryDialogProps) {
  const client = useQueryClient();
  const categories = useQuery(categoriesQuery(companyId));
  const assignments = useQuery(assignmentsQuery(companyId, productIds));
  const [search, setSearch] = useState("");
  /** destinos escolhidos por linha: id da linha (categoria principal) e/ou ids das subcategorias */
  const [targets, setTargets] = useState<Record<string, string[]>>({});
  const [creatingInLine, setCreatingInLine] = useState<string | null>(null);

  const allCategories = useMemo(() => categories.data ?? [], [categories.data]);
  const lines = useMemo(
    () => allCategories
      .filter((item) => item.parent_id === null)
      .filter((item) => item.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()) ||
        allCategories.some((child) => child.parent_id === item.id && child.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    [allCategories, search],
  );

  const selectedTargets = useMemo(() => Object.values(targets).flat(), [targets]);
  const selectedCategoryIds = useMemo(
    () => [...new Set(selectedTargets)],
    [selectedTargets],
  );
  const summary = assignmentSummary(productIds, selectedCategoryIds, assignments.data ?? []);

  /** produtos já cadastrados em cada destino (categoria ou subcategoria) */
  const existingByCategory = useMemo(() => {
    const map = new Map<string, number>();
    const wanted = new Set(productIds);
    for (const assignment of assignments.data ?? []) {
      if (!wanted.has(assignment.product_id)) continue;
      map.set(assignment.category_id, (map.get(assignment.category_id) ?? 0) + 1);
    }
    return map;
  }, [assignments.data, productIds]);

  useEffect(() => {
    if (!assignments.data) return;
    setTargets((current) => {
      if (Object.keys(current).length > 0) return current;
      const next: Record<string, string[]> = {};
      for (const line of allCategories.filter((item) => item.parent_id === null)) {
        const ids: string[] = [];
        for (const assignment of assignments.data ?? []) {
          const category = allCategories.find((item) => item.id === assignment.category_id);
          if (!category) continue;
          if (category.id === line.id || category.parent_id === line.id) ids.push(category.id);
        }
        if (ids.length > 0) next[line.id] = [...new Set(ids)];
      }
      return next;
    });
  }, [allCategories, assignments.data]);

  const mutation = useMutation({
    mutationFn: async () => {
      await client.fetchQuery(assignmentsQuery(companyId, productIds));
      if (selectedCategoryIds.length === 0) throw new Error("Selecione ao menos uma linha ou categoria.");
      const { data, error } = await supabase.rpc("assign_product_categories", {
        _company: companyId,
        _products: productIds,
        _categories: selectedCategoryIds,
      });
      if (error) throw new Error(error.message);
      return data as { added: number; duplicates: number };
    },
    onSuccess: async (data) => {
      await client.invalidateQueries({ queryKey: ["category-assignments", companyId] });
      await client.invalidateQueries({ queryKey: ["category-products", companyId] });
      toast.success(`${data.added} associação(ões) adicionada(s).${data.duplicates ? ` ${data.duplicates} já existente(s), sem repetir.` : ""}`);
      onSaved();
      onClose();
    },
    onError: (error) => toast.error(error.message),
  });

  const busy = categories.isPending || assignments.isPending;
  const error = categories.error ?? assignments.error;

  const isChecked = (lineId: string, categoryId: string) => (targets[lineId] ?? []).includes(categoryId);

  const toggle = (lineId: string, categoryId: string, checked: boolean, label: string) => {
    const already = existingByCategory.get(categoryId) ?? 0;
    setTargets((current) => {
      const list = current[lineId] ?? [];
      const nextList = checked
        ? (list.includes(categoryId) ? list : [...list, categoryId])
        : list.filter((id) => id !== categoryId);
      return { ...current, [lineId]: nextList };
    });
    if (checked && already > 0) {
      toast.warning(`"${label}" já possui produto cadastrado. A duplicata não será gravada.`);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !mutation.isPending) onClose(); }}>
      <DialogContent className="max-h-[85dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Organizar produtos em linhas</DialogTitle>
          <DialogDescription>
            {productIds.length} produto(s) selecionado(s). Escolha uma ou mais linhas e, se desejar, uma ou mais categorias de cada linha.
          </DialogDescription>
        </DialogHeader>

        <Input aria-label="Buscar linhas ou categorias" placeholder="Buscar linha ou categoria" value={search} onChange={(event) => setSearch(event.target.value)} />

        {creatingInLine && (
          <CategoryEditor
            companyId={companyId}
            categories={allCategories}
            mode="category"
            parentId={creatingInLine}
            onCancel={() => setCreatingInLine(null)}
            onSaved={(id) => {
              toggle(creatingInLine, id, true, allCategories.find((item) => item.id === id)?.name ?? "Nova categoria");
              setCreatingInLine(null);
            }}
          />
        )}

        {busy ? (
          <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
        ) : error ? (
          <p role="alert" className="text-sm text-destructive">{error.message}</p>
        ) : lines.length === 0 ? (
          <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Nenhuma linha encontrada.</p>
        ) : (
          <div className="max-h-[24rem] space-y-2 overflow-y-auto">
            {lines.map((line) => {
              const children = allCategories
                .filter((item) => item.parent_id === line.id)
                .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
              const lineExisting = existingByCategory.get(line.id) ?? 0;
              const selected = isChecked(line.id, line.id);
              const selectedChildren = children.filter((child) => isChecked(line.id, child.id)).length;

              return (
                <div key={line.id} className="rounded-lg border p-3">
                  <div className="flex items-center gap-3">
                    <Checkbox
                      id={`line-${line.id}`}
                      checked={selected}
                      onCheckedChange={(checked) => toggle(line.id, line.id, checked === true, line.name)}
                    />
                    <label htmlFor={`line-${line.id}`} className="min-w-0 flex-1 cursor-pointer">
                      <span className="block text-sm font-medium">{line.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        Categoria principal · {lineExisting} produto(s) já cadastrado(s) aqui
                      </span>
                    </label>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setCreatingInLine(line.id)}>
                      <FolderPlus className="mr-1 h-4 w-4" /> Categoria
                    </Button>
                  </div>

                  {children.length > 0 && (
                    <div className="ml-7 mt-3 space-y-1 border-l pl-3">
                      <p className="mb-2 text-xs font-medium text-muted-foreground">
                        Subcategorias {selectedChildren > 0 ? `· ${selectedChildren} selecionada(s)` : "(opcional)"}
                      </p>
                      {children.map((category) => {
                        const childExisting = existingByCategory.get(category.id) ?? 0;
                        const childChecked = isChecked(line.id, category.id);
                        return (
                          <div key={category.id} className="rounded-md p-2 hover:bg-muted">
                            <div className="flex items-center gap-2">
                              <Checkbox
                                id={`cat-${category.id}`}
                                checked={childChecked}
                                onCheckedChange={(checked) => toggle(line.id, category.id, checked === true, category.name)}
                              />
                              <label htmlFor={`cat-${category.id}`} className="min-w-0 flex-1 cursor-pointer text-sm">
                                {category.name}
                              </label>
                              {childExisting > 0 && (
                                <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                                  já existe aqui
                                </span>
                              )}
                            </div>
                            {childExisting > 0 && (
                              <p className="mt-1 flex items-center gap-1 pl-6 text-[11px] text-amber-700">
                                <TriangleAlert className="h-3 w-3 shrink-0" />
                                {childExisting} produto(s) já cadastrado(s) nesta subcategoria.
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {summary.duplicates > 0 && (
          <div role="alert" className="flex gap-2 rounded-md border border-border bg-muted p-3 text-sm">
            <TriangleAlert className="h-4 w-4 shrink-0 text-primary" />
            <span>{summary.duplicates} associação(ões) já existe(m) e não será(ão) repetida(s). {summary.added > 0 ? "Somente as novas serão adicionadas." : "Todas as escolhas já estão aplicadas."}</span>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>Cancelar</Button>
          <Button
            disabled={busy || Boolean(error) || mutation.isPending || selectedCategoryIds.length === 0 || summary.added === 0}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Salvar escolha
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
