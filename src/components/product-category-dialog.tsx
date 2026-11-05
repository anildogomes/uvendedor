import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderPlus, Loader2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { categoriesQuery, assignmentsQuery } from "@/lib/product-categories-query";
import { assignmentSummary, categoryPath } from "@/lib/product-categories";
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
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const list = categories.data ?? [];
  const summary = assignmentSummary(productIds, selected, assignments.data ?? []);
  const mutation = useMutation({
    mutationFn: async () => {
      // Recheck immediately before saving; the unique DB key also protects concurrent clients.
      await client.fetchQuery(assignmentsQuery(companyId, productIds));
      const { data, error } = await supabase.rpc("assign_product_categories", { _company: companyId, _products: productIds, _categories: selected });
      if (error) throw new Error(error.message);
      return data as { added: number; duplicates: number };
    },
    onSuccess: async (data) => {
      await client.invalidateQueries({ queryKey: ["category-assignments", companyId] });
      await client.invalidateQueries({ queryKey: ["category-products", companyId] });
      toast.success(`${data.added} associação(ões) adicionada(s).${data.duplicates ? ` ${data.duplicates} já existente(s), sem repetir.` : ""}`);
      onSaved(); onClose();
    },
    onError: (error) => toast.error(error.message),
  });
  const busy = categories.isPending || assignments.isPending;
  const error = categories.error ?? assignments.error;
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !mutation.isPending) onClose(); }}>
      <DialogContent className="max-h-[85dvh] max-w-lg overflow-y-auto">
        <DialogHeader><DialogTitle>Organizar em categorias</DialogTitle><DialogDescription>{productIds.length} produto(s) selecionado(s)</DialogDescription></DialogHeader>
        <div className="flex gap-2"><Input aria-label="Buscar categorias" placeholder="Buscar categorias" value={search} onChange={(e) => setSearch(e.target.value)} /><Button variant="outline" size="icon" aria-label="Criar categoria ou subcategoria" title="Criar categoria ou subcategoria" onClick={() => setCreating(true)}><FolderPlus className="h-4 w-4" /></Button></div>
        {creating && <CategoryEditor companyId={companyId} categories={list} onCancel={() => setCreating(false)} onSaved={(id) => { setSelected((prev) => [...prev, id]); setCreating(false); }} />}
        {busy ? <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" /> : error ? <p role="alert" className="text-sm text-destructive">{error.message}</p> : (
          <div className="max-h-64 overflow-y-auto divide-y divide-border rounded-md border border-border">
            {list.length === 0 && <p className="p-4 text-sm text-muted-foreground">Nenhuma categoria cadastrada.</p>}
            {list.filter((c) => categoryPath(c, list).toLocaleLowerCase().includes(search.toLocaleLowerCase())).sort((a, b) => categoryPath(a, list).localeCompare(categoryPath(b, list))).map((c) => {
              const existing = (assignments.data ?? []).filter((a) => a.category_id === c.id).length;
              return <label key={c.id} className="flex cursor-pointer items-center gap-3 p-3"><Checkbox checked={selected.includes(c.id)} onCheckedChange={(checked) => setSelected((prev) => checked ? [...prev, c.id] : prev.filter((id) => id !== c.id))} /><span className="min-w-0 flex-1 break-words text-sm">{categoryPath(c, list)}{existing > 0 && <span className="block text-xs text-muted-foreground">{existing} produto(s) já nesta categoria</span>}</span></label>;
            })}
          </div>
        )}
        {summary.duplicates > 0 && <div role="alert" className="flex gap-2 rounded-md border border-border bg-muted p-3 text-sm"><TriangleAlert className="h-4 w-4 shrink-0 text-primary" /><span>{summary.duplicates} associação(ões) já existe(m) e não será(ão) repetida(s). {summary.added > 0 ? "Somente as novas serão adicionadas." : "Todos já estão nas categorias escolhidas."}</span></div>}
        <DialogFooter><Button variant="outline" onClick={onClose} disabled={mutation.isPending}>Cancelar</Button><Button disabled={busy || Boolean(error) || mutation.isPending || summary.added === 0} onClick={() => mutation.mutate()}>{mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Salvar{summary.duplicates > 0 ? " somente novas" : ""}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}