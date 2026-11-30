import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Package, Unlink } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

export interface CategoryProductsProps { companyId: string; categoryId: string }

export function CategoryProducts({ companyId, categoryId }: CategoryProductsProps) {
  const client = useQueryClient();
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [removeId, setRemoveId] = useState<string | null>(null);
  const products = useQuery({
    queryKey: ["category-products", companyId, categoryId, page, search],
    queryFn: async () => {
      let request = supabase.from("product_category_assignments").select("id, products!inner(id, name, sku, brand, image_url, image_thumbnail_url)", { count: "exact" }).eq("company_id", companyId).eq("category_id", categoryId);
      if (search.trim()) request = request.ilike("products.name", `%${search.trim()}%`);
      const { data, count, error } = await request.order("id").range(page * 30, page * 30 + 29);
      if (error) throw new Error(error.message);
      return { rows: data, count: count ?? 0 };
    },
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("product_category_assignments").delete().eq("id", id).eq("company_id", companyId);
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => { setRemoveId(null); await client.invalidateQueries({ queryKey: ["category-products", companyId] }); await client.invalidateQueries({ queryKey: ["category-assignments", companyId] }); toast.success("Produto removido desta categoria."); },
    onError: (error) => toast.error(error.message),
  });
  return <div className="mt-3 space-y-3 border-t border-border pt-3">
    <Input aria-label="Buscar produtos da categoria" placeholder="Buscar produtos pelo nome" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} />
    {products.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : products.error ? <p role="alert" className="text-sm text-destructive">{products.error.message}</p> : <>
      <p className="text-xs text-muted-foreground">{products.data.count} produto(s)</p>
      <div className="divide-y divide-border">{products.data.rows.map((row) => <div key={row.id} className="flex items-center gap-3 py-2">
        <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded border border-border bg-muted">{row.products.image_url || (row as any).products.image_thumbnail_url ? <img src={(row as any).products.image_thumbnail_url || row.products.image_url} alt={row.products.name} loading="lazy" decoding="async" className="h-full w-full object-contain" /> : <Package className="h-4 w-4 text-muted-foreground" />}</div>
        <div className="min-w-0 flex-1"><p className="truncate text-sm">{row.products.name}</p><p className="text-xs text-muted-foreground">{row.products.sku} · {row.products.brand}</p></div>
        <Button size="icon" variant="ghost" title="Remover desta categoria" aria-label={`Remover ${row.products.name} desta categoria`} onClick={() => setRemoveId(row.id)}><Unlink className="h-4 w-4" /></Button>
      </div>)}</div>
      <div className="flex items-center justify-end gap-2"><Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Anterior</Button><span className="text-xs text-muted-foreground">{page + 1}</span><Button variant="outline" size="sm" disabled={(page + 1) * 30 >= products.data.count} onClick={() => setPage((p) => p + 1)}>Próxima</Button></div>
    </>}
    <AlertDialog open={Boolean(removeId)} onOpenChange={(open) => { if (!open) setRemoveId(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Remover desta categoria?</AlertDialogTitle><AlertDialogDescription>O produto permanece cadastrado e nas outras categorias.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={remove.isPending}>Cancelar</AlertDialogCancel><AlertDialogAction disabled={remove.isPending} onClick={(event) => { event.preventDefault(); if (removeId) remove.mutate(removeId); }}>Remover</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>;
}