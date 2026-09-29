import { useEffect, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Check,
  ChevronLeft,
  Globe,
  Layers,
  Loader2,
  MoreHorizontal,
  Palette,
  Pencil,
  Plus,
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

// ─── Modal de busca de produtos (reutilizável) ────────────────────────────────
function ProductSearchModal({
  open,
  onOpenChange,
  onConfirm,
  title = "Buscar produtos",
  description = "Selecione os produtos para adicionar.",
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
  const [showOutOfStock, setShowOutOfStock] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showPreview, setShowPreview] = useState(false);

  useEffect(() => {
    if (open && initialSelected.length > 0) {
      setSelected(new Set(initialSelected));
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
    setSelected(new Set());
    setQuery("");
    setResults([]);
    onOpenChange(false);
  };

  const handleClose = (o: boolean) => {
    if (!o) {
      setSelected(new Set());
      setQuery("");
      setResults([]);
      setShowPreview(false);
    }
    onOpenChange(o);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 space-y-0 border-b border-border px-4 pb-3 pt-4">
          <div className="flex items-center justify-between">
            <div>
              <DialogTitle className="text-base">{title}</DialogTitle>
              <DialogDescription className="text-xs">{description}</DialogDescription>
            </div>
            {selected.size > 0 && (
              <button
                type="button"
                onClick={() => setShowPreview((p) => !p)}
                className="flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700 lg:hidden"
              >
                <Check className="h-3 w-3" />
                {selected.size}
              </button>
            )}
          </div>

          <div className="mt-3 flex items-center gap-2">
            <div className="relative flex-1">
              {searching ? (
                <Loader2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
              ) : (
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              )}
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Nome, SKU, marca, categoria..."
                className="h-9 bg-background pl-9 pr-9 text-sm"
                autoComplete="off"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={showOutOfStock}
                onChange={(e) => setShowOutOfStock(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-border"
              />
              Esgotados
            </label>
          </div>
        </DialogHeader>

        <div className="flex flex-1 overflow-hidden">
          <div
            className={cn(
              "flex flex-col border-r border-border bg-muted/20",
              "w-56 shrink-0",
              "hidden lg:flex"
            )}
          >
            <div className="shrink-0 border-b border-border px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Selecionados ({selected.size})
              </p>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain p-2">
              {selected.size === 0 ? (
                <p className="p-2 text-xs text-muted-foreground">Nenhum produto selecionado.</p>
              ) : (
                <div className="space-y-1.5">
                  {Array.from(selected).map((id) => {
                    const p = results.find((r) => r.id === id);
                    if (!p) return null;
                    return (
                      <div key={id} className="flex items-center gap-2 rounded-lg bg-white p-2 shadow-sm">
                        <div className="h-9 w-9 shrink-0 overflow-hidden rounded-md bg-gray-100">
                          {p.image_url ? (
                            <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                          ) : (
                            <div className="grid h-full w-full place-items-center">
                              <ShoppingBag className="h-4 w-4 text-gray-200" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[11px] font-medium text-gray-700">{p.name}</p>
                          {p.sku && <p className="truncate text-[10px] text-gray-400">{p.sku}</p>}
                        </div>
                        <button
                          type="button"
                          onClick={() => toggle(id)}
                          className="shrink-0 rounded-full p-1 text-gray-400 hover:bg-red-50 hover:text-red-400"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain">
            {showPreview && (
              <div className="border-b border-border bg-muted/40 p-3 lg:hidden">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-xs font-semibold text-muted-foreground">
                    Selecionados ({selected.size})
                  </p>
                  <button onClick={() => setShowPreview(false)} className="text-muted-foreground hover:text-foreground">
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {Array.from(selected).map((id) => {
                    const p = results.find((r) => r.id === id);
                    if (!p) return null;
                    return (
                      <div key={id} className="shrink-0">
                        <div className="relative h-14 w-14 overflow-hidden rounded-xl bg-gray-100">
                          {p.image_url ? (
                            <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                          ) : (
                            <div className="grid h-full w-full place-items-center">
                              <ShoppingBag className="h-5 w-5 text-gray-200" />
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => toggle(id)}
                            className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-white shadow"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="p-3">
              {query.trim().length < 2 ? (
                <p className="py-12 text-center text-sm text-muted-foreground">
                  Digite ao menos 2 caracteres para buscar.
                </p>
              ) : results.length === 0 ? (
                <p className="py-12 text-center text-sm text-muted-foreground">
                  {searching ? "Buscando..." : "Nenhum produto encontrado"}
                  {!showOutOfStock && !searching ? " em estoque." : "."}
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {results.map((p) => {
                    const isSelected = selected.has(p.id);
                    return (
                      <div
                        key={p.id}
                        className={cn(
                          "flex flex-col gap-2 rounded-xl border p-3 transition-all sm:flex-row sm:items-center",
                          isSelected
                            ? "border-emerald-400 bg-emerald-50/60"
                            : "border-gray-100 bg-white hover:border-gray-200 hover:shadow-sm"
                        )}
                        onClick={() => toggle(p.id)}
                      >
                        <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-gray-100">
                          {p.image_url ? (
                            <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                          ) : (
                            <div className="grid h-full w-full place-items-center">
                              <ShoppingBag className="h-6 w-6 text-gray-200" />
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-gray-800 sm:text-sm">{p.name}</p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            {p.sku && (
                              <span className="text-[10px] font-mono text-gray-400">{p.sku}</span>
                            )}
                            {p.price !== undefined && (
                              <span className="text-xs font-semibold text-gray-700">
                                R$ {Number(p.price).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                              </span>
                            )}
                            {p.stock != null && (
                              <span className={cn(
                                "text-[10px]",
                                p.stock > 0 ? "text-green-600" : "text-red-500"
                              )}>
                                {p.stock > 0 ? `${p.stock} un.` : "Esgotado"}
                              </span>
                            )}
                          </div>
                        </div>

                        <Button
                          size="sm"
                          variant={isSelected ? "default" : "outline"}
                          className={cn(
                            "shrink-0 h-8 rounded-full text-xs px-3 transition-all w-full sm:w-auto",
                            isSelected
                              ? "bg-emerald-500 hover:bg-emerald-600 text-white"
                              : "border-gray-200 text-gray-600 hover:border-emerald-300 hover:text-emerald-600"
                          )}
                          onClick={(e) => { e.stopPropagation(); toggle(p.id); }}
                        >
                          <Plus className="h-3.5 w-3.5 sm:mr-1" />
                          <span className={cn("hidden", !isSelected ? "sm:inline" : "")}>Adicionar</span>
                          <span className={cn("hidden", isSelected ? "sm:inline" : "")}>Adicionado</span>
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {selected.size > 0 && (
          <div className="shrink-0 border-t border-border bg-muted/40 px-4 py-3">
            <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
              <span><strong className="text-foreground">{selected.size}</strong> produto{selected.size > 1 ? "s" : ""} selecionado{selected.size > 1 ? "s" : ""}</span>
              <button onClick={() => setSelected(new Set())} className="hover:text-foreground">Limpar tudo</button>
            </div>
            <Button
              onClick={handleConfirm}
              className="w-full bg-emerald-600 hover:bg-emerald-700"
            >
              <Check className="mr-1.5 h-4 w-4" /> Confirmar ({selected.size})
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ─── Aba: Seções (refatorada Apple style) ───────────────────────────────────
function StorefrontSectionsTab({
  sections,
  onAdd,
  onUpdate,
  onDelete,
}: {
  sections: Section[];
  onAdd: (s: Partial<Section>) => void;
  onUpdate: (s: Section) => void;
  onDelete: (id: string) => void;
}) {
  const { currentCompanyId } = useAuth();
  const [allProducts, setAllProducts] = useState<Record<string, ProductSearchResult>>({});
  const [searchOpen, setSearchOpen] = useState(false);
  const [editingSection, setEditingSection] = useState<Section | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Carrega mapa de produtos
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
        (data ?? []).forEach((p) => {
          map[p.id] = p as ProductSearchResult;
        });
        setAllProducts(map);
      });
  }, [currentCompanyId]);

  const handleCreate = () => {
    if (!newTitle.trim()) {
      toast.error("Informe o nome da seção.");
      return;
    }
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
    onUpdate({ ...editingSection, product_ids: Array.from(existing) });
    setSearchOpen(false);
    setEditingSection(null);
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
            Organize os produtos da sua loja em seções visuais.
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
        <div className="mb-6 rounded-2xl border border-dashed border-gray-200 bg-gray-50/50 p-5">
          <div className="flex items-center gap-3">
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
        </div>
      )}

      {/* Lista de seções */}
      {sections.length === 0 && !isCreating ? (
        <div className="flex flex-col items-center gap-4 rounded-2xl border-2 border-dashed border-gray-200 p-14 text-center">
          <div className="grid h-16 w-16 place-items-center rounded-full bg-gray-50">
            <Layers className="h-8 w-8 text-gray-300" />
          </div>
          <div>
            <p className="font-semibold text-gray-700">Nenhuma seção criada</p>
            <p className="mt-1 text-sm text-gray-400">
              Crie seções para organizar sua vitrine.
            </p>
          </div>
          <Button
            onClick={() => setIsCreating(true)}
            className="mt-1 rounded-full bg-black text-white hover:bg-gray-800"
          >
            <Plus className="mr-1.5 h-4 w-4" /> Criar primeira seção
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {sections.map((section) => {
            const items = (section.product_ids ?? [])
              .map((id) => allProducts[id])
              .filter(Boolean) as ProductSearchResult[];
            const isExpanded = expandedId === section.id;

            return (
              <div
                key={section.id}
                className="rounded-2xl border border-gray-200 bg-white transition hover:shadow-sm"
              >
                {/* Cabeçalho da seção */}
                <div
                  className="flex items-center justify-between p-5 cursor-pointer"
                  onClick={() => setExpandedId(isExpanded ? null : section.id)}
                >
                  <div className="flex items-center gap-4 min-w-0">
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

                  <div className="flex items-center gap-1">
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
                      onClick={(e) => { e.stopPropagation(); onDelete(section.id); }}
                      className="h-8 w-8 rounded-full p-0 text-red-400 hover:bg-red-50 hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Preview de produtos (sempre visível se tiver) */}
                {items.length > 0 && (
                  <div className="border-t border-gray-100 px-5 py-4">
                    <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
                      {items.map((p) => (
                        <div key={p.id} className="w-20 shrink-0">
                          <div className="aspect-square w-20 overflow-hidden rounded-xl bg-gray-50">
                            {p.image_url ? (
                              <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                            ) : (
                              <div className="grid h-full w-full place-items-center">
                                <ShoppingBag className="h-6 w-6 text-gray-200" />
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); handleOpenEdit(section); }}
                        className="flex w-20 shrink-0 items-center justify-center rounded-xl border-2 border-dashed border-gray-200 text-gray-300 transition hover:border-emerald-400 hover:text-emerald-500"
                      >
                        <Plus className="h-5 w-5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Empty state inline */}
                {items.length === 0 && (
                  <div className="border-t border-gray-100 px-5 py-4">
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); handleOpenEdit(section); }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-100 py-3 text-sm text-gray-400 transition hover:border-emerald-300 hover:text-emerald-600"
                    >
                      <Plus className="h-4 w-4" /> Adicionar produtos
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal de busca de produtos */}
      <ProductSearchModal
        open={searchOpen}
        onOpenChange={(o) => {
          setSearchOpen(o);
          if (!o) setEditingSection(null);
        }}
        onConfirm={handleSearchConfirm}
        title={editingSection ? `Adicionar em: ${editingSection.title}` : "Buscar produtos"}
        description="Selecione produtos para adicionar à seção."
        initialSelected={editingSection?.product_ids ?? []}
      />

      {/* Dialog de exclusão */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir seção?</AlertDialogTitle>
            <AlertDialogDescription>
              A seção será removida. Os produtos não são afetados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="rounded-full bg-red-500 hover:bg-red-600"
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// ─── Aba: Identidade ──────────────────────────────────────────────────────────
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
      .update({
        store_display_name: name,
        logo_url: logoUrl,
        description,
        updated_at: new Date().toISOString(),
      })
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
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Sua Loja"
            className="h-11 rounded-xl border-gray-200 bg-gray-50"
          />
          <p className="text-xs text-gray-400">Exibido no topo da sua loja virtual.</p>
        </div>

        <div className="space-y-2">
          <Label className="text-sm font-medium text-gray-700">Logo (URL da imagem)</Label>
          <Input
            value={logoUrl}
            onChange={(e) => setLogoUrl(e.target.value)}
            placeholder="https://..."
            className="h-11 rounded-xl border-gray-200 bg-gray-50"
          />
          <p className="text-xs text-gray-400">Cole a URL de uma imagem hospedada.</p>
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
          <Input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Uma frase de apresentação..."
            className="h-11 rounded-xl border-gray-200 bg-gray-50"
          />
          <p className="text-xs text-gray-400">Curta frase de boas-vindas para seus clientes.</p>
        </div>
      </div>

      <Button
        onClick={save}
        disabled={saving}
        className="rounded-full bg-black px-8 text-white hover:bg-gray-800"
      >
        {saving ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        ) : (
          <Check className="mr-2 h-4 w-4" />
        )}
        Salvar
      </Button>
    </div>
  );
}

// ─── Aba: Cores ──────────────────────────────────────────────────────────────
function ColorsTab({ store }: { store: Record<string, string> }) {
  const [primary, setPrimary] = useState(store.primary_color ?? "#111111");
  const [accent, setAccent] = useState(store.accent_color ?? "#555555");
  const [saving, setSaving] = useState(false);
  const { currentCompanyId } = useAuth();

  const save = async () => {
    if (!currentCompanyId) return;
    setSaving(true);
    const { error } = await supabase
      .from("companies")
      .update({
        primary_color: primary,
        accent_color: accent,
        updated_at: new Date().toISOString(),
      })
      .eq("id", currentCompanyId);
    setSaving(false);
    if (error) toast.error(error.message);
    else toast.success("Cores atualizadas.");
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-8 sm:grid-cols-2">
        <div className="space-y-3">
          <Label className="text-sm font-medium text-gray-700">Cor primária</Label>
          <p className="text-xs text-gray-400">Botões, links e destaques principais.</p>
          <div className="flex items-center gap-3">
            <input
              type="color"
              value={primary}
              onChange={(e) => setPrimary(e.target.value)}
              className="h-14 w-20 shrink-0 cursor-pointer rounded-2xl border border-gray-200"
            />
            <Input
              value={primary}
              onChange={(e) => setPrimary(e.target.value)}
              className="font-mono rounded-xl border-gray-200 bg-gray-50"
            />
          </div>
          <div className="h-16 w-full rounded-2xl shadow-sm" style={{ backgroundColor: primary }} />
        </div>

        <div className="space-y-3">
          <Label className="text-sm font-medium text-gray-700">Cor de destaque</Label>
          <p className="text-xs text-gray-400">Elementos secundários e accents.</p>
          <div className="flex items-center gap-3">
            <input
              type="color"
              value={accent}
              onChange={(e) => setAccent(e.target.value)}
              className="h-14 w-20 shrink-0 cursor-pointer rounded-2xl border border-gray-200"
            />
            <Input
              value={accent}
              onChange={(e) => setAccent(e.target.value)}
              className="font-mono rounded-xl border-gray-200 bg-gray-50"
            />
          </div>
          <div className="h-16 w-full rounded-2xl shadow-sm" style={{ backgroundColor: accent }} />
        </div>
      </div>

      <Button
        onClick={save}
        disabled={saving}
        className="rounded-full bg-black px-8 text-white hover:bg-gray-800"
      >
        {saving ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        ) : (
          <Check className="mr-2 h-4 w-4" />
        )}
        Salvar cores
      </Button>
    </div>
  );
}

// ─── Aba: Preços ─────────────────────────────────────────────────────────────
function PricesTab({ store }: { store: Record<string, string> }) {
  const [showPrices, setShowPrices] = useState(store.show_prices !== "false");
  const [stockFilter, setStockFilter] = useState(store.store_default_stock_filter ?? "available");
  const [saving, setSaving] = useState(false);
  const { currentCompanyId } = useAuth();

  const save = async () => {
    if (!currentCompanyId) return;
    setSaving(true);
    const { error } = await supabase
      .from("companies")
      .update({
        show_prices: showPrices ? "true" : "false",
        store_default_stock_filter: stockFilter,
        updated_at: new Date().toISOString(),
      })
      .eq("id", currentCompanyId);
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
              <p className="mt-0.5 text-xs text-gray-400">
                Mostrar valores dos produtos na loja virtual.
              </p>
            </div>
          </div>
          <Switch checked={showPrices} onCheckedChange={setShowPrices} />
        </div>

        <div className="space-y-2 rounded-2xl border border-gray-100 bg-gray-50/50 p-5">
          <Label className="text-sm font-medium text-gray-700">Produtos exibidos</Label>
          <p className="mb-3 text-xs text-gray-400">Produtos que aparecem na vitrine.</p>
          <Select value={stockFilter} onValueChange={setStockFilter}>
            <SelectTrigger className="rounded-xl border-gray-200 bg-white">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="available">Apenas disponíveis</SelectItem>
              <SelectItem value="all">Todos os produtos</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <Button
        onClick={save}
        disabled={saving}
        className="rounded-full bg-black px-8 text-white hover:bg-gray-800"
      >
        {saving ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        ) : (
          <Check className="mr-2 h-4 w-4" />
        )}
        Salvar
      </Button>
    </div>
  );
}

// ─── Componente principal ─────────────────────────────────────────────────────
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
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!currentCompanyId) return;
    Promise.all([
      supabase
        .from("companies")
        .select(
          "store_display_name, description, logo_url, primary_color, accent_color, show_prices, store_default_stock_filter"
        )
        .eq("id", currentCompanyId)
        .maybeSingle(),
      supabase
        .from("storefront_sections")
        .select("id, title, product_ids, position")
        .eq("company_id", currentCompanyId)
        .order("position"),
    ]).then(([{ data: companyData }, { data: sectionsData }]) => {
      setStore((companyData as Record<string, string>) ?? {});
      setSections((sectionsData as Section[]) ?? []);
      setLoading(false);
    });
  }, [currentCompanyId]);

  const saveSection = async (s: Section) => {
    if (!currentCompanyId) return;
    const { error } = await supabase
      .from("storefront_sections")
      .upsert(
        {
          id: s.id,
          company_id: currentCompanyId,
          title: s.title,
          product_ids: s.product_ids,
          position: s.position,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );
    if (error) {
      toast.error(error.message);
      return;
    }
    setSections((prev) => prev.map((x) => (x.id === s.id ? s : x)));
    toast.success("Seção salva.");
  };

  const addSection = async (partial: Partial<Section>) => {
    if (!currentCompanyId) return;
    const newSection: Section = {
      id: crypto.randomUUID(),
      title: partial.title ?? "",
      product_ids: partial.product_ids ?? [],
      position: sections.length,
    };
    const { error } = await supabase
      .from("storefront_sections")
      .insert({
        id: newSection.id,
        company_id: currentCompanyId,
        title: newSection.title,
        product_ids: newSection.product_ids,
        position: newSection.position,
      });
    if (error) {
      toast.error(error.message);
      return;
    }
    setSections((prev) => [...prev, newSection]);
    toast.success("Seção criada.");
  };

  const deleteSection = async (id: string) => {
    if (!currentCompanyId) return;
    await supabase
      .from("storefront_sections")
      .delete()
      .eq("id", id)
      .eq("company_id", currentCompanyId);
    setSections((prev) => prev.filter((s) => s.id !== id));
    toast.success("Seção removida.");
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-gray-300" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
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

        {/* Tab bar */}
        <div className="mx-auto max-w-4xl px-4">
          <div className="flex gap-1 overflow-x-auto">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "flex items-center gap-2 px-4 py-3 text-sm font-medium transition-all rounded-t-xl",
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

      {/* Content */}
      <div className="mx-auto max-w-4xl px-4 py-8">
        <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm sm:p-8">
          {activeTab === "vitrine" && (
            <div className="space-y-4">
              <StorefrontSectionsTab
                sections={sections}
                onAdd={addSection}
                onUpdate={saveSection}
                onDelete={deleteSection}
              />
            </div>
          )}
          {activeTab === "identity" && (
            <div className="space-y-4">
              <div className="mb-6">
                <h2 className="text-lg font-semibold text-gray-900">Identidade</h2>
                <p className="mt-1 text-sm text-gray-400">Nome, logo e descrição da sua loja.</p>
              </div>
              <IdentityTab store={store} />
            </div>
          )}
          {activeTab === "colors" && (
            <div className="space-y-4">
              <div className="mb-6">
                <h2 className="text-lg font-semibold text-gray-900">Cores</h2>
                <p className="mt-1 text-sm text-gray-400">Personalize as cores da sua loja.</p>
              </div>
              <ColorsTab store={store} />
            </div>
          )}
          {activeTab === "prices" && (
            <div className="space-y-4">
              <div className="mb-6">
                <h2 className="text-lg font-semibold text-gray-900">Preços e estoque</h2>
                <p className="mt-1 text-sm text-gray-400">Controle a exibição de preços e produtos.</p>
              </div>
              <PricesTab store={store} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
