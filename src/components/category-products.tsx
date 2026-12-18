import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Folder, Layers3, Loader2, MoveRight, Package, Trash2, Unlink } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/fetch-all-rows";
import { categoriesQuery } from "@/lib/product-categories-query";
import type { ProductCategory } from "@/lib/product-categories";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

export interface CategoryProductsProps { companyId: string; categoryId: string }

type ProductRow = {
  id: string;
  product_id: string;
  products: {
    id: string;
    name: string;
    sku: string | null;
    internal_code?: string | null;
    brand: string | null;
    image_url: string | null;
    image_thumbnail_url: string | null;
  };
};

const PAGE_SIZE = 20;
const DELETE_BATCH = 100;

export function CategoryProducts({ companyId, categoryId }: CategoryProductsProps) {
  const client = useQueryClient();
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [removeOpen, setRemoveOpen] = useState(false);
  const [action, setAction] = useState<"copy" | "move" | null>(null);
  const [destSearch, setDestSearch] = useState("");

  const products = useQuery({
    queryKey: ["category-products", companyId, categoryId],
    queryFn: () => fetchAllRows<ProductRow>(() =>
      supabase.from("product_category_assignments")
        .select("id, product_id, products!inner(id, name, sku, internal_code, brand, image_url, image_thumbnail_url)")
        .eq("company_id", companyId)
        .eq("category_id", categoryId),
    ),
  });
  const categories = useQuery(categoriesQuery(companyId));

  const rows = useMemo(() => products.data ?? [], [products.data]);
  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    if (!term) return rows;
    return rows.filter((row) => {
      const name = row.products?.name?.toLocaleLowerCase() ?? "";
      const sku = row.products?.sku?.toLocaleLowerCase() ?? "";
      const internalCode = row.products?.internal_code?.toLocaleLowerCase() ?? "";
      const brand = row.products?.brand?.toLocaleLowerCase() ?? "";
      return name.includes(term) || sku.includes(term) || internalCode.includes(term) || brand.includes(term);
    });
  }, [rows, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const filteredIds = useMemo(() => filtered.map((row) => row.id), [filtered]);
  const allFilteredSelected = filteredIds.length > 0 && filteredIds.every((id) => selected.has(id));
  const selectedCount = selected.size;

  const clearSelection = () => setSelected(new Set());

  const toggleRow = (id: string, checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(id); else next.delete(id);
      return next;
    });
  };

  const toggleAllFiltered = (checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      for (const id of filteredIds) {
        if (checked) next.add(id); else next.delete(id);
      }
      return next;
    });
  };

  const invalidate = async () => {
    await client.invalidateQueries({ queryKey: ["category-products", companyId] });
    await client.invalidateQueries({ queryKey: ["category-assignments", companyId] });
  };

  const remove = useMutation({
    mutationFn: async (ids: string[]) => {
      for (let start = 0; start < ids.length; start += DELETE_BATCH) {
        const chunk = ids.slice(start, start + DELETE_BATCH);
        const { error } = await supabase.from("product_category_assignments").delete().eq("company_id", companyId).in("id", chunk);
        if (error) throw new Error(error.message);
      }
      return ids.length;
    },
    onSuccess: async (count) => {
      setRemoveOpen(false);
      clearSelection();
      await invalidate();
      toast.success(count === 1 ? "Produto removido desta categoria. Ele continua no cadastro de produtos." : `${count} produtos removidos desta categoria. Eles continuam no cadastro de produtos.`);
    },
    onError: (error) => toast.error(error.message),
  });

  const transfer = useMutation({
    mutationFn: async ({ destinationId, mode }: { destinationId: string; mode: "copy" | "move" }) => {
      const chosen = rows.filter((row) => selected.has(row.id));
      if (chosen.length === 0) throw new Error("Selecione ao menos um produto.");
      const productIds = [...new Set(chosen.map((row) => row.product_id))];
      const { data, error } = await supabase.rpc("assign_product_categories", {
        _company: companyId,
        _products: productIds,
        _categories: [destinationId],
      });
      if (error) throw new Error(error.message);
      const added = Number((data as { added?: number } | null)?.added ?? 0);
      if (mode === "move") {
        const ids = chosen.map((row) => row.id);
        for (let start = 0; start < ids.length; start += DELETE_BATCH) {
          const chunk = ids.slice(start, start + DELETE_BATCH);
          const { error: deleteError } = await supabase.from("product_category_assignments").delete().eq("company_id", companyId).in("id", chunk);
          if (deleteError) throw new Error(deleteError.message);
        }
      }
      return { added, total: chosen.length, mode };
    },
    onSuccess: async ({ added, total, mode }) => {
      setAction(null);
      setDestSearch("");
      clearSelection();
      await invalidate();
      if (mode === "copy") {
        toast.success(`${added} de ${total} produto(s) copiado(s) para o destino escolhido.`);
      } else {
        toast.success(`${total} produto(s) movido(s) para o destino escolhido.`);
      }
    },
    onError: (error) => toast.error(error.message),
  });

  const allCategories = categories.data ?? [];
  const lines = useMemo(
    () => allCategories
      .filter((item) => item.parent_id === null && item.id !== categoryId)
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    [allCategories, categoryId],
  );
  const destTerm = destSearch.trim().toLocaleLowerCase();
  const visibleDestinations = useMemo(() => {
    const result: { id: string; name: string; lineName: string; isLine: boolean }[] = [];
    for (const line of lines) {
      if (!destTerm || line.name.toLocaleLowerCase().includes(destTerm)) {
        result.push({ id: line.id, name: line.name, lineName: "Linha", isLine: true });
      }
      const children = allCategories
        .filter((item) => item.parent_id === line.id && item.id !== categoryId)
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
      for (const child of children) {
        if (!destTerm || child.name.toLocaleLowerCase().includes(destTerm) || line.name.toLocaleLowerCase().includes(destTerm)) {
          result.push({ id: child.id, name: child.name, lineName: line.name, isLine: false });
        }
      }
    }
    return result;
  }, [allCategories, destTerm, lines, categoryId]);

  return <div className="mt-3 space-y-3 border-t border-border pt-3">
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <Input aria-label="Buscar produtos da categoria" placeholder="Buscar por nome, SKU, COD ou marca" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} />
    </div>

    {products.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : products.error ? <p role="alert" className="text-sm text-destructive">{products.error.message}</p> : <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{filtered.length} produto(s){search.trim() ? ` · filtro aplicado` : ""}</p>
        {filtered.length > 0 && <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
          <Checkbox checked={allFilteredSelected} onCheckedChange={(checked) => toggleAllFiltered(checked === true)} aria-label="Selecionar todos os produtos" />
          {allFilteredSelected ? "Limpar seleção" : `Selecionar todos (${filtered.length})`}
        </label>}
      </div>

      {selectedCount > 0 && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 p-2">
        <span className="mr-1 text-xs font-medium">{selectedCount} selecionado(s)</span>
        <Button size="sm" variant="outline" disabled={transfer.isPending || remove.isPending} onClick={() => setAction("copy")}><Copy className="h-3.5 w-3.5" />Copiar para…</Button>
        <Button size="sm" variant="outline" disabled={transfer.isPending || remove.isPending} onClick={() => setAction("move")}><MoveRight className="h-3.5 w-3.5" />Mover para…</Button>
        <Button size="sm" variant="ghost" disabled={transfer.isPending || remove.isPending} onClick={() => setRemoveOpen(true)}><Trash2 className="h-3.5 w-3.5" />Remover da categoria</Button>
        <Button size="sm" variant="ghost" onClick={clearSelection} disabled={transfer.isPending || remove.isPending}>Limpar</Button>
      </div>}

      {filtered.length === 0 ? <p className="rounded-lg border border-dashed border-border px-3 py-5 text-center text-sm text-muted-foreground">{search.trim() ? "Nenhum produto encontrado com esse filtro." : "Nenhum produto nesta categoria."}</p>
        : <div className="divide-y divide-border rounded-lg border border-border bg-background">
          {pageRows.map((row) => <div key={row.id} className={`flex items-center gap-3 p-2 ${selected.has(row.id) ? "bg-primary/[0.04]" : ""}`}>
            <Checkbox checked={selected.has(row.id)} onCheckedChange={(checked) => toggleRow(row.id, checked === true)} aria-label={`Selecionar ${row.products.name}`} />
            <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded border border-border bg-muted">{row.products.image_url || row.products.image_thumbnail_url ? <img src={row.products.image_thumbnail_url || row.products.image_url || ""} alt={row.products.name} loading="lazy" decoding="async" className="h-full w-full object-contain" /> : <Package className="h-4 w-4 text-muted-foreground" />}</div>
            <div className="min-w-0 flex-1"><p className="truncate text-sm">{row.products.name}</p><p className="truncate text-xs text-muted-foreground">{row.products.sku}{row.products.internal_code ? ` · COD: ${row.products.internal_code}` : ""}{row.products.brand ? ` · ${row.products.brand}` : ""}</p></div>
            <Button size="icon" variant="ghost" title="Remover desta categoria" aria-label={`Remover ${row.products.name} desta categoria`} onClick={() => { setSelected(new Set([row.id])); setRemoveOpen(true); }} disabled={remove.isPending}><Unlink className="h-4 w-4" /></Button>
          </div>)}
        </div>}

      {totalPages > 1 && <div className="flex items-center justify-end gap-2">
        <Button variant="outline" size="sm" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>Anterior</Button>
        <span className="text-xs text-muted-foreground">{safePage + 1} / {totalPages}</span>
        <Button variant="outline" size="sm" disabled={safePage + 1 >= totalPages} onClick={() => setPage(safePage + 1)}>Próxima</Button>
      </div>}
    </>}

    {/* Escolha de destino para copiar ou mover */}
    <Dialog open={Boolean(action)} onOpenChange={(open) => { if (!open && !transfer.isPending) { setAction(null); setDestSearch(""); } }}>
      <DialogContent className="max-h-[85dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{action === "move" ? "Mover produtos para…" : "Copiar produtos para…"}</DialogTitle>
          <DialogDescription>
            {selectedCount} produto(s) selecionado(s). Escolha a linha ou subcategoria de destino. {action === "move" ? "Os produtos sairão desta categoria." : "Os produtos também continuarão nesta categoria."}
          </DialogDescription>
        </DialogHeader>
        <Input aria-label="Buscar destino" placeholder="Buscar linha ou subcategoria" value={destSearch} onChange={(event) => setDestSearch(event.target.value)} />
        {categories.isPending ? <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          : categories.error ? <p role="alert" className="text-sm text-destructive">{categories.error.message}</p>
          : visibleDestinations.length === 0 ? <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Nenhum destino encontrado.</p>
          : <div className="max-h-[20rem] space-y-1 overflow-y-auto">
            {visibleDestinations.map((dest) => <button
              key={dest.id}
              type="button"
              disabled={transfer.isPending}
              onClick={() => transfer.mutate({ destinationId: dest.id, mode: action ?? "copy" })}
              className="flex w-full items-center gap-3 rounded-lg border border-border bg-card p-3 text-left transition hover:border-primary/40 hover:bg-primary/[0.03] disabled:opacity-60"
            >
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">{dest.isLine ? <Layers3 className="h-4 w-4" /> : <Folder className="h-4 w-4" />}</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{dest.name}</span><span className="block truncate text-xs text-muted-foreground">{dest.isLine ? "Linha / categoria principal" : `Subcategoria de ${dest.lineName}`}</span></span>
              {transfer.isPending ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : <MoveRight className="h-4 w-4 text-muted-foreground" />}
            </button>)}
          </div>}
        <DialogFooter>
          <Button variant="outline" onClick={() => { setAction(null); setDestSearch(""); }} disabled={transfer.isPending}>Cancelar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <AlertDialog open={removeOpen} onOpenChange={(open) => { if (!open && !remove.isPending) setRemoveOpen(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{selectedCount > 1 ? `Remover ${selectedCount} produtos desta categoria?` : "Remover este produto desta categoria?"}</AlertDialogTitle>
          <AlertDialogDescription>Os produtos continuam cadastrados no sistema e nas outras categorias. Apenas o vínculo com esta categoria é removido.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>Cancelar</AlertDialogCancel>
          <AlertDialogAction disabled={remove.isPending} onClick={(event) => { event.preventDefault(); remove.mutate([...selected]); }}>Remover</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}
