import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { ProductCategory } from "@/lib/product-categories";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

export interface CategoryEditorProps {
  companyId: string;
  categories: ProductCategory[];
  mode: "line" | "category";
  categoryId?: string;
  parentId?: string;
  onSaved: (id: string) => void;
  onCancel: () => void;
}

export function CategoryEditor({ companyId, categories, mode, categoryId, parentId, onSaved, onCancel }: CategoryEditorProps) {
  const client = useQueryClient();
  const category = categories.find((item) => item.id === categoryId);
  const parent = categories.find((item) => item.id === (category?.parent_id ?? parentId));
  const [name, setName] = useState(category?.name ?? "");
  const [isActive, setIsActive] = useState(category?.is_active ?? true);

  const mutation = useMutation({
    mutationFn: async () => {
      const cleanName = name.trim();
      if (!cleanName) throw new Error("Informe um nome.");
      if (mode === "category") {
        const targetParentId = category?.parent_id ?? parentId;
        if (!targetParentId) throw new Error("Selecione uma linha para criar a categoria.");
        const parentRow = categories.find((item) => item.id === targetParentId);
        if (!parentRow || parentRow.parent_id !== null) throw new Error("A categoria deve pertencer diretamente a uma linha.");
        const duplicate = categories.some((item) => item.id !== category?.id && item.parent_id === targetParentId && item.name.trim().toLocaleLowerCase() === cleanName.toLocaleLowerCase());
        if (duplicate) throw new Error("Já existe uma categoria com esse nome nesta linha.");
      } else {
        const duplicate = categories.some((item) => item.id !== category?.id && item.parent_id === null && item.name.trim().toLocaleLowerCase() === cleanName.toLocaleLowerCase());
        if (duplicate) throw new Error("Já existe uma linha com esse nome.");
      }

      const payload = mode === "line"
        ? { company_id: companyId, name: cleanName, parent_id: null, is_active: isActive }
        : { company_id: companyId, name: cleanName, parent_id: category?.parent_id ?? parentId!, is_active: isActive };
      const request = category
        ? supabase.from("product_categories").update(payload).eq("id", category.id).eq("company_id", companyId)
        : supabase.from("product_categories").insert({ ...payload, slug: crypto.randomUUID() });
      const { data, error } = await request.select("id").single();
      if (error) throw new Error(error.message);
      return data.id;
    },
    onSuccess: async (id) => {
      await client.invalidateQueries({ queryKey: ["product-categories", companyId] });
      await client.invalidateQueries({ queryKey: ["category-assignments", companyId] });
      toast.success(mode === "line" ? "Linha salva." : "Categoria salva.");
      onSaved(id);
    },
    onError: (error) => toast.error(error.message),
  });

  return <form className="space-y-4 rounded-md border border-border p-4" onSubmit={(event) => { event.preventDefault(); mutation.mutate(); }}>
    {mode === "category" && <div className="rounded-lg bg-muted/50 p-3 text-sm">
      <span className="text-muted-foreground">Linha:</span> <strong>{parent?.name ?? "Selecionada"}</strong>
    </div>}
    <div className="space-y-1"><Label htmlFor="category-name">{mode === "line" ? "Nome da linha" : "Nome da categoria"}</Label><Input id="category-name" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} autoFocus /></div>
    <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3">
      <div><Label htmlFor="category-active">{isActive ? "Ativa" : "Desativada"}</Label><p className="mt-0.5 text-xs text-muted-foreground">Desativar preserva os produtos já associados.</p></div>
      <Switch id="category-active" checked={isActive} onCheckedChange={setIsActive} />
    </div>
    <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onCancel} disabled={mutation.isPending}>Cancelar</Button><Button disabled={mutation.isPending || !name.trim()}>{mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{mode === "line" ? "Salvar linha" : "Salvar categoria"}</Button></div>
  </form>;
}
