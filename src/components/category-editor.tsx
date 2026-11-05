import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { categoryDescendants, categoryPath, type ProductCategory } from "@/lib/product-categories";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export interface CategoryEditorProps {
  companyId: string;
  categories: ProductCategory[];
  category?: ProductCategory;
  parentId?: string;
  onSaved: (id: string) => void;
  onCancel: () => void;
}

export function CategoryEditor({ companyId, categories, category, parentId, onSaved, onCancel }: CategoryEditorProps) {
  const client = useQueryClient();
  const [name, setName] = useState(category?.name ?? "");
  const [parent, setParent] = useState(category?.parent_id ?? parentId ?? "root");
  const excluded = category ? categoryDescendants(category.id, categories) : [];
  const mutation = useMutation({
    mutationFn: async () => {
      const cleanName = name.trim();
      if (!cleanName) throw new Error("Informe um nome.");
      const parent_id = parent === "root" ? null : parent;
      if (categories.some((c) => c.id !== category?.id && c.parent_id === parent_id && c.name.trim().toLocaleLowerCase() === cleanName.toLocaleLowerCase())) {
        throw new Error("Já existe uma categoria com esse nome nesta pasta.");
      }
      // Stable identity keeps names editable without changing the association.
      const payload = { company_id: companyId, name: cleanName, parent_id };
      const request = category
        ? supabase.from("product_categories").update(payload).eq("id", category.id).eq("company_id", companyId)
        : supabase.from("product_categories").insert({ ...payload, slug: crypto.randomUUID() });
      const { data, error } = await request.select("id").single();
      if (error) throw new Error(error.message);
      return data.id;
    },
    onSuccess: async (id) => { await client.invalidateQueries({ queryKey: ["product-categories", companyId] }); onSaved(id); },
    onError: (error) => toast.error(error.message),
  });
  return (
    <form className="space-y-3 rounded-md border border-border p-3" onSubmit={(event) => { event.preventDefault(); mutation.mutate(); }}>
      <div className="space-y-1"><Label htmlFor="category-name">Nome</Label><Input id="category-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} autoFocus /></div>
      <div className="space-y-1"><Label>Categoria superior</Label>
        <Select value={parent} onValueChange={setParent}><SelectTrigger aria-label="Categoria superior"><SelectValue /></SelectTrigger><SelectContent>
          <SelectItem value="root">Nenhuma — categoria principal</SelectItem>
          {categories.filter((c) => !excluded.includes(c.id)).map((c) => <SelectItem key={c.id} value={c.id}>{categoryPath(c, categories)}</SelectItem>)}
        </SelectContent></Select>
      </div>
      <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onCancel} disabled={mutation.isPending}>Cancelar</Button><Button disabled={mutation.isPending || !name.trim()}>{mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Salvar categoria</Button></div>
    </form>
  );
}