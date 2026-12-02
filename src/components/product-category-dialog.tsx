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

type LineTarget = { lineId: string; categoryId: string | null };

export function ProductCategoryDialog({ companyId, productIds, onClose, onSaved }: ProductCategoryDialogProps) {
  const client = useQueryClient();
  const categories = useQuery(categoriesQuery(companyId));
  const assignments = useQuery(assignmentsQuery(companyId, productIds));
  const [search, setSearch] = useState("");
  const [targets, setTargets] = useState<Record<string, LineTarget>>({});
  const [creatingInLine, setCreatingInLine] = useState<string | null>(null);

  const allCategories = categories.data ?? [];
  const lines = useMemo(
    () => allCategories
      .filter((item) => item.parent_id === null)
      .filter((item) => item.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()) ||
        allCategories.some((child) => child.parent_id === item.id && child.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    [allCategories, search],
  );

  const selectedTargets = useMemo(() => Object.values(targets), [targets]);
  const selectedCategoryIds = useMemo(
    () => selectedTargets.map((target) => target.categoryId ?? target.lineId),
    [selectedTargets],
  );
  const summary = assignmentSummary(productIds, selectedCategoryIds, assignments.data ?? []);

  useEffect(() => {
    if (!assignments.data) return;
    setTargets((current) => {
      if (Object.keys(current).length > 0) return current;
      const next: Record<string, LineTarget> = {};
      for (const line of allCategories.filter((item) => item.parent_id === null)) {
        const assigned = (assignments.data ?? []).find((item) => allCategories.some((category) => category.id === item.category_id && (category.id === line.id || category.parent_id === line.id)));
        if (!assigned) continue;
        const assignedCategory = allCategories.find((category) => category.id === assigned.category_id);
        next[line.id] = { lineId: line.id, categoryId: assignedCategory?.parent_id === line.id ? assignedCategory.id : null };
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

  const selectLine = (lineId: string, checked: boolean) => {
    setTargets((current) => {
      const next = { ...current };
      if (checked) next[lineId] = { lineId, categoryId: null };
      else delete next[lineId];
      return next;
    });
  };

  const selectCategory = (lineId: string, categoryId: string) => {
    setTargets((current) => ({ ...current, [lineId]: { lineId, categoryId } }));
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !mutation.isPending) onClose(); }}>
      <DialogContent className="max-h-[85dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Organizar produtos em linhas</DialogTitle>
          <DialogDescription>
            {productIds.length} produto(s) selecionado(s). Escolha uma ou mais linhas e, se desejar, uma categoria de cada linha.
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
              selectCategory(creatingInLine, id);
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
              const target = targets[line.id];
              const selected = Boolean(target);
              const children = allCategories
                .filter((item) => item.parent_id === line.id)
                .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
              const existingCount = (assignments.data ?? []).filter((assignment) =>
                allCategories.some((category) => category.id === assignment.category_id && (category.id === line.id || category.parent_id === line.id)),
              ).length;

              return (
                <div key={line.id} className="rounded-lg border p-3">
                  <div className="flex items-center gap-3">
                    <Checkbox
                      id={`line-${line.id}`}
                      checked={selected}
                      onCheckedChange={(checked) => selectLine(line.id, checked === true)}
                    />
                    <label htmlFor={`line-${line.id}`} className="min-w-0 flex-1 cursor-pointer">
                      <span className="block text-sm font-medium">{line.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {existingCount} produto(s) associado(s) nesta linha
                      </span>
                    </label>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setCreatingInLine(line.id)}>
                      <FolderPlus className="mr-1 h-4 w-4" /> Categoria
                    </Button>
                  </div>

                  {selected && (
                    <div className="ml-7 mt-3 space-y-1 border-l pl-3">
                      <p className="mb-2 text-xs font-medium text-muted-foreground">Categoria da linha (opcional)</p>
                      <label className="flex cursor-pointer items-center gap-2 rounded-md p-2 text-sm hover:bg-muted">
                        <input
                          type="radio"
                          name={`category-line-${line.id}`}
                          checked={target?.categoryId === null}
                          onChange={() => selectCategory(line.id, line.id)}
                          className="h-4 w-4 accent-primary"
                        />
                        Sem categoria — manter somente na linha
                      </label>
                      {children.map((category) => (
                        <label key={category.id} className="flex cursor-pointer items-center gap-2 rounded-md p-2 text-sm hover:bg-muted">
                          <input
                            type="radio"
                            name={`category-line-${line.id}`}
                            checked={target?.categoryId === category.id}
                            onChange={() => selectCategory(line.id, category.id)}
                            className="h-4 w-4 accent-primary"
                          />
                          {category.name}
                        </label>
                      ))}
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
