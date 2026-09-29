import { useEffect, useState, useRef } from "react";
import {
  AlertTriangle,
  BarChart3,
  Check,
  ChevronLeft,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  MoreHorizontal,
  Package,
  Palette,
  Pencil,
  Plus,
  Save,
  Search,
  ShoppingBag,
  Star,
  Store,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useProductsRealtime } from "@/hooks/use-products-realtime";
import { sharedProductSearch } from "@/lib/product-search.functions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

// ─── Tipos ────────────────────────────────────────────────────────────────────
type Section = {
  id: string;
  title: string;
  product_ids: string[];
  position: number;
};

type ProductSearchResult = {
  id: string;
  name: string;
  sku: string | null;
  price: number | string;
  brand?: string | null;
  category?: string | null;
  stock?: number | null;
  image_url?: string | null;
};

// ─── Modal de busca minimalista Apple ───────────────────────────────────────
function ProductSearchModal({
  open,
  onOpenChange,
  onConfirm,
  title = "Adicionar produtos",
  description,
  initialSelected = [],
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onConfirm: (productIds: string[]) => void;
  title?: string;
  description?: string;
  initialSelected?: string[];
}) {
  const { currentCompanyId } = useAuth();
  const productsTick = useProductsRealtime(currentCompanyId);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ProductSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showOutOfStock, setShowOutOfStock] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setSelected(new Set(initialSelected));
      setQuery("");
      setResults([]);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open]);

  useEffect(() => {
    if (!currentCompanyId) return;
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const t = setTimeout(async () => {
      const found = await sharedProductSearch(currentCompanyId, q, {
        hideHidden: true,
        stockFilter: showOutOfStock ? "all" : "available",
      });
      setResults(
        found.map((p) => ({
          id: p.id,
          name: p.name,
          sku: p.sku,
          price: Number(p.price),
          brand: p.brand,
          category: p.category,
          stock: p.stock,
          image_url: p.image_url,
        }))
      );
      setSearching(false);
    }, 250);
    return () => clearTimeout(t);
  }, [query, currentCompanyId, showOutOfStock, productsTick]);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirm = () => {
    onConfirm(Array.from(selected));
    onOpenChange(false);
  };

  const handleClose = (o: boolean) => {
    if (!o) {
      setSelected(new Set());
      setQuery("");
      setResults([]);
    }
    onOpenChange(o);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="flex flex-col overflow-hidden p-0" style={{ maxHeight: "85vh", maxWidth: "560px" }}>
        <DialogHeader className="shrink-0 space-y-0 border-b border-border px-5 pt-5 pb-4">
          <div className="flex items-center justify-between">
            <div>
              <DialogTitle className="text-base font-semibold">{title}</DialogTitle>
              {description && <DialogDescription className="text-xs mt-0.5">{description}</DialogDescription>}
            </div>
            <button
              onClick={() => handleClose(false)}
              className="rounded-full p-1.5 text-muted-foreground hover:bg-muted transition"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="relative mt-3">
            {searching ? (
              <Loader2 className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
            ) : (
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            )}
            <Input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nome, SKU, marca..."
              className="h-11 rounded-xl border-border bg-muted/50 pl-10 pr-10 text-sm"
              autoComplete="off"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-muted"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <label className="mt-2 flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={showOutOfStock}
              onChange={(e) => setShowOutOfStock(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-border"
            />
            Mostrar esgotados
          </label>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-3">
          {query.trim().length < 2 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="mb-3 rounded-2xl bg-muted/60 p-4">
                <Search className="h-7 w-7 text-muted-foreground/40" />
              </div>
              <p className="text-sm font-medium text-muted-foreground">Comece a digitar</p>
              <p className="mt-1 text-xs text-muted-foreground/60">
                Mínimo 2 caracteres para buscar
              </p>
            </div>
          ) : results.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="mb-3 rounded-2xl bg-muted/60 p-4">
                <Package className="h-7 w-7 text-muted-foreground/40" />
              </div>
              <p className="text-sm font-medium text-muted-foreground">
                {searching ? "Buscando..." : "Nenhum produto encontrado"}
              </p>
              {!showOutOfStock && !searching && (
                <p className="mt-1 text-xs text-muted-foreground/60">
                  Tente outro termo ou ative "mostrar esgotados"
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              {results.map((p) => {
                const isSelected = selected.has(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggle(p.id)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl border p-2.5 transition-all text-left",
                      isSelected
                        ? "border-primary/40 bg-primary/5"
                        : "border-transparent bg-muted/30 hover:bg-muted/60"
                    )}
                  >
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-muted">
                      {p.image_url ? (
                        <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                      ) : (
                        <div className="grid h-full w-full place-items-center">
                          <Package className="h-5 w-5 text-muted-foreground/30" />
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{p.name}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        {p.sku && <span className="font-mono">{p.sku}</span>}
                        {p.price !== undefined && (
                          <span className="font-semibold text-foreground">
                            R$ {Number(p.price).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                          </span>
                        )}
                        {p.stock != null && (
                          <span className={cn(p.stock > 0 ? "text-emerald-600" : "text-red-500")}>
                            {p.stock > 0 ? `${p.stock} un.` : "Esgotado"}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0">
                      {isSelected ? (
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500 text-white">
                          <Check className="h-4 w-4" />
                        </div>
                      ) : (
                        <div className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-background text-muted-foreground hover:border-primary hover:text-primary transition">
                          <Plus className="h-4 w-4" />
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {selected.size > 0 && (
          <div className="shrink-0 border-t border-border bg-muted/30 px-5 py-4">
            <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
              <span>
                <strong className="text-foreground">{selected.size}</strong> selecionado{selected.size > 1 ? "s" : ""}
              </span>
              <button onClick={() => setSelected(new Set())} className="hover:text-foreground underline underline-offset-2">
                Limpar
              </button>
            </div>
            <Button onClick={handleConfirm} className="w-full rounded-xl">
              <Check className="mr-1.5 h-4 w-4" />
              Adicionar {selected.size} produto{selected.size > 1 ? "s" : ""}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ─── Aba: Seções ─────────────────────────────────────────────────────────────
function StorefrontSectionsTab({
  sections,
  onAdd,
  onUpdate,
  onDelete,
  onSaveAll,
  isDirty,
}: {
  sections: Section[];
  onAdd: (s: Partial<Section>) => void;
  onUpdate: (s: Section) => void;
  onDelete: (id: string) => void;
  onSaveAll: () => void;
  isDirty: boolean;
}) {
  const { currentCompanyId } = useAuth();
  const [allProducts, setAllProducts] = useState<Record<string, ProductSearchResult>>({});
  const [searchOpen, setSearchOpen] = useState(false);
  const [editingSection, setEditingSection] = useState<Section | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    if (!currentCompanyId) return;
    supabase
      .from("products")
      .select("id, name, sku, price, brand, category, stock, image_url")
      .eq("company_id", currentCompanyId)
      .eq("hidden", false)
      .order("name")
      .then(({ data }) => {
        const map: Record<string, ProductSearchResult> = {};
        (data ?? []).forEach((p) => { map[p.id] = p as ProductSearchResult; });
        setAllProducts(map);
      });
  }, [currentCompanyId]);

  const handleCreate = () => {
    if (!newTitle.trim()) { toast.error("Informe o nome da seção."); return; }
    onAdd({ title: newTitle.trim(), product_ids: [] });
    setNewTitle("");
    setIsCreating(false);
  };

  const handleOpenEdit = (section: Section) => {
    setEditingSection(section);
    setSearchOpen(true);
  };

  const handleSearchConfirm = (ids: string[]) => {
    if (!editingSection) return;
    const existing = new Set(editingSection.product_ids);
    ids.forEach((id) => existing.add(id));
    // Não salva imediatamente — marca como dirty via onUpdate
    onUpdate({ ...editingSection, product_ids: Array.from(existing) });
    setSearchOpen(false);
    setEditingSection(null);
  };

  const handleRemoveProduct = (section: Section, productId: string) => {
    // Não salva imediatamente
    onUpdate({
      ...section,
      product_ids: section.product_ids.filter((id) => id !== productId),
    });
  };

  const handleDelete = () => {
    if (deleteTarget) {
      onDelete(deleteTarget);
      setDeleteTarget(null);
      if (expandedId === deleteTarget) setExpandedId(null);
    }
  };

  return (
    <>
      {/* Header */}
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Seções da vitrine</h2>
          <p className="mt-0.5 text-sm text-gray-400">
            Agrupe produtos para expor na sua loja.
          </p>
        </div>
        {!isCreating ? (
          <Button
            onClick={() => setIsCreating(true)}
            className="h-9 gap-1.5 rounded-full bg-black px-4 text-white hover:bg-gray-800"
          >
            <Plus className="h-4 w-4" /> Nova seção
          </Button>
        ) : (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => { setIsCreating(false); setNewTitle(""); }}
              className="h-9 rounded-full border-gray-200 px-4"
            >
              Cancelar
            </Button>
            <Button
              onClick={handleCreate}
              className="h-9 gap-1.5 rounded-full bg-black px-4 text-white hover:bg-gray-800"
            >
              <Check className="h-4 w-4" /> Criar
            </Button>
          </div>
        )}
      </div>

      {/* Campo de criação inline */}
      {isCreating && (
        <div className="mb-6 flex items-center gap-3 rounded-2xl border border-dashed border-gray-200 bg-gray-50/50 p-4">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-gray-200 bg-white">
            <Layers className="h-5 w-5 text-gray-400" />
          </div>
          <Input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Nome da seção (ex: Mais Vendidos, Novidades, Ofertas)"
            className="h-10 flex-1 rounded-xl border-gray-200 bg-white"
            autoFocus
            onKeyDown={(e) => { if (e.key === "Enter") handleCreate(); }}
          />
        </div>
      )}

      {/* Empty state */}
      {sections.length === 0 && !isCreating && (
        <div className="flex flex-col items-center gap-4 rounded-2xl border-2 border-dashed border-gray-200 p-14 text-center">
          <div className="grid h-16 w-16 place-items-center rounded-full bg-gray-50">
            <Layers className="h-8 w-8 text-gray-300" />
          </div>
          <div>
            <p className="font-semibold text-gray-700">Nenhuma seção criada</p>
            <p className="mt-1 text-sm text-gray-400">Crie seções para organizar sua vitrine.</p>
          </div>
          <Button onClick={() => setIsCreating(true)} className="mt-1 rounded-full bg-black text-white hover:bg-gray-800">
            <Plus className="mr-1.5 h-4 w-4" /> Criar primeira seção
          </Button>
        </div>
      )}

      {/* Lista de seções */}
      <div className="space-y-3">
        {sections.map((section) => {
          const items = (section.product_ids ?? [])
            .map((id) => allProducts[id])
            .filter(Boolean) as ProductSearchResult[];
          const isExpanded = expandedId === section.id;

          return (
            <div key={section.id} className="rounded-2xl border border-gray-200 bg-white transition hover:shadow-sm">
              {/* Cabeçalho */}
              <div
                className="flex cursor-pointer items-center justify-between p-4"
                onClick={() => setExpandedId(isExpanded ? null : section.id)}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-gray-100 bg-gray-50">
                    <Layers className="h-5 w-5 text-gray-400" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="truncate font-semibold text-[15px] text-gray-900">{section.title}</h3>
                    <p className="text-xs text-gray-400">
                      {items.length} produto{items.length !== 1 ? "s" : ""}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {/* Preview de thumbnails dos produtos */}
                  {items.length > 0 && (
                    <div className="flex items-center">
                      {items.slice(0, 5).map((p) => (
                        <div
                          key={p.id}
                          className="relative h-8 w-8 overflow-hidden rounded-full border-2 border-white bg-gray-100 shadow-sm"
                          style={{ marginLeft: items.indexOf(p) > 0 ? '-8px' : '0' }}
                        >
                          {p.image_url ? (
                            <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                          ) : (
                            <div className="grid h-full w-full place-items-center">
                              <Package className="h-4 w-4 text-gray-300" />
                            </div>
                          )}
                        </div>
                      ))}
                      {items.length > 5 && (
                        <div
                          className="relative flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-gray-100 text-[10px] font-medium text-gray-500 shadow-sm"
                          style={{ marginLeft: '-8px' }}
                        >
                          +{items.length - 5}
                        </div>
                      )}
                    </div>
                  )}

                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={(e) => { e.stopPropagation(); handleOpenEdit(section); }}
                    className="h-8 gap-1 rounded-full px-3 text-xs text-gray-500 hover:bg-gray-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Produtos
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={(e) => { e.stopPropagation(); setDeleteTarget(section.id); }}
                    className="h-8 w-8 rounded-full p-0 text-red-400 hover:bg-red-50 hover:text-red-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              {/* Preview expandido com imagens e detalhes dos produtos */}
              {isExpanded && (
                <div className="border-t border-gray-100 p-4">
                  {items.length === 0 ? (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); handleOpenEdit(section); }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-100 py-6 text-sm text-gray-400 transition hover:border-emerald-300 hover:text-emerald-600"
                    >
                      <Plus className="h-4 w-4" /> Adicionar produtos
                    </button>
                  ) : (
                    <>
                      {/* Grid de imagens compactas */}
                      <div className="mb-4 grid grid-cols-4 gap-2 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10">
                        {items.map((p) => (
                          <div key={p.id} className="group/image relative">
                            <div className="aspect-square overflow-hidden rounded-xl bg-gray-50">
                              {p.image_url ? (
                                <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                              ) : (
                                <div className="grid h-full w-full place-items-center">
                                  <Package className="h-6 w-6 text-gray-200" />
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); handleRemoveProduct(section, p.id); }}
                              className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white opacity-0 transition-opacity hover:bg-red-500 group-hover/image:opacity-100"
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); handleOpenEdit(section); }}
                          className="flex aspect-square items-center justify-center rounded-xl border-2 border-dashed border-gray-200 text-gray-300 transition hover:border-emerald-400 hover:text-emerald-500"
                        >
                          <Plus className="h-5 w-5" />
                        </button>
                      </div>

                      {/* Lista de detalhes dos produtos */}
                      <div className="space-y-1.5">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="text-xs font-medium text-gray-400">
                            {items.length} produto{items.length !== 1 ? "s" : ""} na seção
                          </span>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); handleOpenEdit(section); }}
                            className="text-xs text-primary hover:underline underline-offset-2"
                          >
                            + Adicionar mais
                          </button>
                        </div>
                        {items.map((p) => (
                          <div
                            key={p.id}
                            className="flex items-center gap-3 rounded-xl border border-gray-100 bg-gray-50/50 p-2.5 transition hover:bg-gray-50"
                          >
                            <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-white">
                              {p.image_url ? (
                                <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                              ) : (
                                <div className="grid h-full w-full place-items-center">
                                  <Package className="h-4 w-4 text-gray-300" />
                                </div>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-gray-900">{p.name}</p>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-gray-400">
                                {p.sku && <span className="font-mono">{p.sku}</span>}
                                {p.price !== undefined && (
                                  <span className="font-semibold text-gray-700">
                                    R$ {Number(p.price).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                                  </span>
                                )}
                                {p.stock != null && (
                                  <span className={cn(
                                    "rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                                    p.stock > 0 ? "bg-emerald-50 text-emerald-600" : "bg-red-50 text-red-500"
                                  )}>
                                    {p.stock > 0 ? `${p.stock} un.` : "Esgotado"}
                                  </span>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); handleRemoveProduct(section, p.id); }}
                              className="shrink-0 rounded-full p-1.5 text-gray-300 transition hover:bg-red-50 hover:text-red-400"
                              title="Remover da seção"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Botão flutuante de salvar */}
      {isDirty && (
        <div className="fixed bottom-6 right-6 z-50">
          <Button
            onClick={onSaveAll}
            className="gap-2 rounded-2xl bg-black px-6 text-white shadow-xl hover:bg-gray-800"
          >
            <Save className="h-4 w-4" />
            Salvar alterações
          </Button>
        </div>
      )}

      {/* Modal */}
      <ProductSearchModal
        open={searchOpen}
        onOpenChange={(o) => {
          setSearchOpen(o);
          if (!o) setEditingSection(null);
        }}
        onConfirm={handleSearchConfirm}
        title={editingSection ? `Adicionar em: ${editingSection.title}` : "Buscar produtos"}
        description="Toque em um produto para selecionar. Toque novamente para desmarcar."
        initialSelected={editingSection?.product_ids ?? []}
      />

      {/* Dialog exclusão */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir seção?</AlertDialogTitle>
            <AlertDialogDescription>A seção será removida. Os produtos não são afetados.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="rounded-full bg-red-500 hover:bg-red-600">
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// ─── Aba: Identidade ─────────────────────────────────────────────────────────
function IdentityTab({ store }: { store: Record<string, string> }) {
  const [name, setName] = useState(store.store_display_name ?? "");
  const [description, setDescription] = useState(store.description ?? "");
  const [logoUrl, setLogoUrl] = useState(store.logo_url ?? "");
  const [saving, setSaving] = useState(false);
  const { currentCompanyId } = useAuth();

  const save = async () => {
    if (!currentCompanyId) return;
    setSaving(true);
    const { error } = await supabase
      .from("companies")
      .update({ store_display_name: name, logo_url: logoUrl, description, updated_at: new Date().toISOString() })
      .eq("id", currentCompanyId);
    setSaving(false);
    if (error) toast.error(error.message);
    else toast.success("Alterações salvas.");
  };

  return (
    <div className="space-y-6">
      <div className="space-y-5">
        <div className="space-y-2">
          <Label className="text-sm font-medium text-gray-700">Nome da loja</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Sua Loja" className="h-11 rounded-xl border-gray-200 bg-gray-50" />
          <p className="text-xs text-gray-400">Exibido no topo da sua loja virtual.</p>
        </div>
        <div className="space-y-2">
          <Label className="text-sm font-medium text-gray-700">Logo (URL da imagem)</Label>
          <Input value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} placeholder="https://..." className="h-11 rounded-xl border-gray-200 bg-gray-50" />
          {logoUrl && (
            <div className="mt-3 flex items-center gap-3">
              <div className="h-16 w-16 overflow-hidden rounded-2xl border border-gray-100 bg-gray-50">
                <img src={logoUrl} alt="Logo preview" className="h-full w-full object-contain" />
              </div>
              <span className="text-xs text-gray-400">Prévia</span>
            </div>
          )}
        </div>
        <div className="space-y-2">
          <Label className="text-sm font-medium text-gray-700">Descrição</Label>
          <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Uma frase de apresentação..." className="h-11 rounded-xl border-gray-200 bg-gray-50" />
          <p className="text-xs text-gray-400">Curta frase de boas-vindas para seus clientes.</p>
        </div>
      </div>
      <Button onClick={save} disabled={saving} className="rounded-full bg-black px-8 text-white hover:bg-gray-800">
        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
        Salvar
      </Button>
    </div>
  );
}

// ─── Aba: Cores ─────────────────────────────────────────────────────────────
function ColorsTab({ store }: { store: Record<string, string> }) {
  const [primary, setPrimary] = useState(store.primary_color ?? "#111111");
  const [accent, setAccent] = useState(store.accent_color ?? "#555555");
  const [saving, setSaving] = useState(false);
  const { currentCompanyId } = useAuth();

  const save = async () => {
    if (!currentCompanyId) return;
    setSaving(true);
    const { error } = await supabase.from("companies").update({ primary_color: primary, accent_color: accent, updated_at: new Date().toISOString() }).eq("id", currentCompanyId);
    setSaving(false);
    if (error) toast.error(error.message);
    else toast.success("Cores atualizadas.");
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-8 sm:grid-cols-2">
        {[{ label: "Cor primária", sub: "Botões, links e destaques.", value: primary, set: setPrimary }, { label: "Cor de destaque", sub: "Elementos secundários.", value: accent, set: setAccent }].map(({ label, sub, value, set }) => (
          <div key={label} className="space-y-3">
            <Label className="text-sm font-medium text-gray-700">{label}</Label>
            <p className="text-xs text-gray-400">{sub}</p>
            <div className="flex items-center gap-3">
              <input type="color" value={value} onChange={(e) => set(e.target.value)} className="h-14 w-20 shrink-0 cursor-pointer rounded-2xl border border-gray-200" />
              <Input value={value} onChange={(e) => set(e.target.value)} className="font-mono rounded-xl border-gray-200 bg-gray-50" />
            </div>
            <div className="h-16 w-full rounded-2xl shadow-sm" style={{ backgroundColor: value }} />
          </div>
        ))}
      </div>
      <Button onClick={save} disabled={saving} className="rounded-full bg-black px-8 text-white hover:bg-gray-800">
        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
        Salvar cores
      </Button>
    </div>
  );
}

// ─── Aba: Preços ───────────────────────────────────────────────────────────
function PricesTab({ store }: { store: Record<string, string> }) {
  const [showPrices, setShowPrices] = useState(store.show_prices !== "false");
  const [stockFilter, setStockFilter] = useState(store.store_default_stock_filter ?? "available");
  const [saving, setSaving] = useState(false);
  const { currentCompanyId } = useAuth();

  const save = async () => {
    if (!currentCompanyId) return;
    setSaving(true);
    const { error } = await supabase.from("companies").update({ show_prices: showPrices ? "true" : "false", store_default_stock_filter: stockFilter, updated_at: new Date().toISOString() }).eq("id", currentCompanyId);
    setSaving(false);
    if (error) toast.error(error.message);
    else toast.success("Configurações salvas.");
  };

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex items-center justify-between rounded-2xl border border-gray-100 bg-gray-50/50 p-5">
          <div className="flex items-center gap-4">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-gray-100 bg-white">
              <BarChart3 className="h-5 w-5 text-gray-500" />
            </div>
            <div>
              <Label className="cursor-pointer text-sm font-medium text-gray-700">Exibir preços</Label>
              <p className="mt-0.5 text-xs text-gray-400">Mostrar valores dos produtos na loja virtual.</p>
            </div>
          </div>
          <Switch checked={showPrices} onCheckedChange={setShowPrices} />
        </div>
        <div className="space-y-2 rounded-2xl border border-gray-100 bg-gray-50/50 p-5">
          <Label className="text-sm font-medium text-gray-700">Produtos exibidos</Label>
          <p className="mb-3 text-xs text-gray-400">Produtos que aparecem na vitrine.</p>
          <Select value={stockFilter} onValueChange={setStockFilter}>
            <SelectTrigger className="rounded-xl border-gray-200 bg-white"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="available">Apenas disponíveis</SelectItem>
              <SelectItem value="all">Todos os produtos</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <Button onClick={save} disabled={saving} className="rounded-full bg-black px-8 text-white hover:bg-gray-800">
        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
        Salvar
      </Button>
    </div>
  );
}

// ─── Componente principal ─────────────────────────────────────────────────
type TabId = "identity" | "colors" | "prices" | "vitrine";

const TABS: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "identity", label: "Identidade", icon: Globe },
  { id: "colors", label: "Cores", icon: Palette },
  { id: "prices", label: "Preços", icon: BarChart3 },
  { id: "vitrine", label: "Seções", icon: Layers },
];

export function StorefrontCustomizePage({ slug }: { slug: string }) {
  const { currentCompanyId } = useAuth();
  const [activeTab, setActiveTab] = useState<TabId>("vitrine");
  const [store, setStore] = useState<Record<string, string>>({});
  const [sections, setSections] = useState<Section[]>([]);
  const [pendingSections, setPendingSections] = useState<Section[]>([]);
  const [isDirty, setIsDirty] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!currentCompanyId) return;
    Promise.all([
      supabase.from("companies").select("store_display_name, description, logo_url, primary_color, accent_color, show_prices, store_default_stock_filter").eq("id", currentCompanyId).maybeSingle(),
      supabase.from("storefront_sections").select("id, title, product_ids, position").eq("company_id", currentCompanyId).order("position"),
    ]).then(([{ data: companyData }, { data: sectionsData }]) => {
      const sections = (sectionsData as Section[]) ?? [];
      setStore((companyData as Record<string, string>) ?? {});
      setSections(sections);
      setPendingSections(sections);
      setIsDirty(false);
      setLoading(false);
    });
  }, [currentCompanyId]);

  const displaySections = isDirty ? pendingSections : sections;

  const saveSection = async (s: Section) => {
    if (!currentCompanyId) return;
    const { error } = await supabase.from("storefront_sections").upsert(
      { id: s.id, company_id: currentCompanyId, title: s.title, product_ids: s.product_ids, position: s.position, updated_at: new Date().toISOString() },
      { onConflict: "id" }
    );
    if (error) { toast.error(error.message); return; }
    setSections((prev) => prev.map((x) => (x.id === s.id ? s : x)));
  };

  const addSection = async (partial: Partial<Section>) => {
    if (!currentCompanyId) return;
    const newSection: Section = { id: crypto.randomUUID(), title: partial.title ?? "", product_ids: partial.product_ids ?? [], position: pendingSections.length };
    const { error } = await supabase.from("storefront_sections").insert(
      { id: newSection.id, company_id: currentCompanyId, title: newSection.title, product_ids: newSection.product_ids, position: newSection.position }
    );
    if (error) { toast.error(error.message); return; }
    setSections((prev) => [...prev, newSection]);
    setPendingSections((prev) => [...prev, newSection]);
    toast.success("Seção criada.");
  };

  const deleteSection = async (id: string) => {
    if (!currentCompanyId) return;
    await supabase.from("storefront_sections").delete().eq("id", id).eq("company_id", currentCompanyId);
    setSections((prev) => prev.filter((s) => s.id !== id));
    setPendingSections((prev) => prev.filter((s) => s.id !== id));
    toast.success("Seção removida.");
  };

  const handleUpdateSection = (updated: Section) => {
    setPendingSections((prev) => prev.map((s) => s.id === updated.id ? updated : s));
    setIsDirty(true);
  };

  const handleSaveAll = async () => {
    if (!currentCompanyId) return;
    setLoading(true);
    for (const section of pendingSections) {
      await supabase.from("storefront_sections").upsert(
        { id: section.id, company_id: currentCompanyId, title: section.title, product_ids: section.product_ids, position: section.position, updated_at: new Date().toISOString() },
        { onConflict: "id" }
      );
    }
    setSections(pendingSections);
    setIsDirty(false);
    setLoading(false);
    toast.success("Alterações salvas com sucesso!");
  };

  if (loading && sections.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-gray-300" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-20">
      <div className="border-b border-gray-100 bg-white">
        <div className="mx-auto max-w-4xl px-4 pt-8 pb-6">
          <div className="flex items-center gap-4">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-black">
              <Store className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-gray-900">Personalização</h1>
              <p className="mt-0.5 text-sm text-gray-400">Configure sua loja virtual</p>
            </div>
          </div>
        </div>
        <div className="mx-auto max-w-4xl px-4">
          <div className="flex gap-1 overflow-x-auto">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "flex items-center gap-2 rounded-t-xl px-4 py-3 text-sm font-medium transition-all",
                  activeTab === tab.id
                    ? "border-b-2 border-black -mb-px bg-gray-50 text-gray-900"
                    : "text-gray-400 hover:bg-gray-50 hover:text-gray-600"
                )}
              >
                <tab.icon className="h-4 w-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-4 py-8">
        <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm sm:p-8">
          {activeTab === "vitrine" && (
            <StorefrontSectionsTab
              sections={displaySections}
              onAdd={addSection}
              onUpdate={handleUpdateSection}
              onDelete={deleteSection}
              onSaveAll={handleSaveAll}
              isDirty={isDirty}
            />
          )}
          {activeTab === "identity" && (
            <div className="space-y-4">
              <div className="mb-6"><h2 className="text-lg font-semibold text-gray-900">Identidade</h2><p className="mt-1 text-sm text-gray-400">Nome, logo e descrição da sua loja.</p></div>
              <IdentityTab store={store} />
            </div>
          )}
          {activeTab === "colors" && (
            <div className="space-y-4">
              <div className="mb-6"><h2 className="text-lg font-semibold text-gray-900">Cores</h2><p className="mt-1 text-sm text-gray-400">Personalize as cores da sua loja.</p></div>
              <ColorsTab store={store} />
            </div>
          )}
          {activeTab === "prices" && (
            <div className="space-y-4">
              <div className="mb-6"><h2 className="text-lg font-semibold text-gray-900">Preços e estoque</h2><p className="mt-1 text-sm text-gray-400">Controle a exibição de preços e produtos.</p></div>
              <PricesTab store={store} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
