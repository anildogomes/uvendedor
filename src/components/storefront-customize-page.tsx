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

  // Restore selection when modal opens with initialSelected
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

  const hasResults = results.length > 0 || (query.trim().length >= 2 && !searching);

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0">
        {/* Header */}
        <DialogHeader className="shrink-0 space-y-0 border-b border-border px-4 pb-3 pt-4">
          <div className="flex items-center justify-between">
            <div>
              <DialogTitle className="text-base">{title}</DialogTitle>
              <DialogDescription className="text-xs">{description}</DialogDescription>
            </div>
            {/* Badge de selecionados + toggle preview no mobile */}
            <div className="flex items-center gap-2">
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
          </div>

          {/* Campo de busca */}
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

        {/* Corpo: preview à esquerda (desktop) + resultados à direita */}
        <div className="flex flex-1 overflow-hidden">
          {/* Sidebar de prévia – desktop: sempre visível | mobile: toggle */}
          <div
            className={cn(
              "flex flex-col border-r border-border bg-muted/20",
              "w-56 shrink-0",
              // Mobile: hide by default, show when toggled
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

          {/* Resultados da busca */}
          <div className="flex-1 overflow-y-auto overscroll-contain">
            {/* Mobile preview toggle overlay */}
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
                        {/* Image */}
                        <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-gray-100">
                          {p.image_url ? (
                            <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                          ) : (
                            <div className="grid h-full w-full place-items-center">
                              <ShoppingBag className="h-6 w-6 text-gray-200" />
                            </div>
                          )}
                        </div>

                        {/* Info */}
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

                        {/* Add button */}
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

        {/* Footer com ação */}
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

// ─── Card de seção ────────────────────────────────────────────────────────────
function SectionCard({
  section,
  products,
  onEdit,
  onDelete,
  onAddProducts,
}: {
  section: Section;
  products: Record<string, ProductSearchResult>;
  onEdit: () => void;
  onDelete: () => void;
  onAddProducts: () => void;
}) {
  const items = section.product_ids.map((id) => products[id]).filter(Boolean);

  return (
    <div className="group rounded-2xl border border-gray-200 bg-white p-5 transition hover:shadow-md">
      <div className="mb-4 flex items-start justify-between">
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold text-[15px] text-gray-900">{section.title}</h3>
          <p className="mt-0.5 text-xs text-gray-400">
            {items.length} produto{items.length !== 1 ? "s" : ""}
          </p>
        </div>
        <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
          <Button
            size="sm"
            variant="ghost"
            onClick={onAddProducts}
            className="h-8 gap-1 rounded-full px-3 text-xs text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Adicionar
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={onEdit}
            className="h-8 gap-1 rounded-full px-3 text-xs text-gray-500 hover:bg-gray-100"
          >
            <Pencil className="h-3.5 w-3.5" />
            Editar
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={onDelete}
            className="h-8 w-8 rounded-full p-0 text-red-400 hover:bg-red-50 hover:text-red-500"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border-2 border-dashed border-gray-100 p-6 text-center">
          <ShoppingBag className="h-6 w-6 text-gray-300" />
          <p className="text-sm text-gray-400">Nenhum produto</p>
          <Button size="sm" variant="outline" onClick={onAddProducts} className="h-8 rounded-full text-xs">
            <Plus className="mr-1 h-3.5 w-3.5" /> Adicionar produtos
          </Button>
        </div>
      ) : (
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
          {items.slice(0, 10).map((p) => (
            <div key={p.id} className="w-16 shrink-0">
              <div className="aspect-square w-16 overflow-hidden rounded-xl bg-gray-50">
                {p.image_url ? (
                  <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                ) : (
                  <div className="grid h-full w-full place-items-center">
                    <ShoppingBag className="h-5 w-5 text-gray-200" />
                  </div>
                )}
              </div>
            </div>
          ))}
          {items.length > 10 && (
            <div className="flex w-16 shrink-0 items-center justify-center">
              <span className="text-xs font-medium text-gray-400">+{items.length - 10}</span>
            </div>
          )}
          <button
            type="button"
            onClick={onAddProducts}
            className="flex w-16 shrink-0 items-center justify-center rounded-xl border-2 border-dashed border-gray-200 text-gray-300 transition hover:border-emerald-400 hover:text-emerald-500"
          >
            <Plus className="h-5 w-5" />
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Modal de criar/editar seção ──────────────────────────────────────────────
function SectionFormModal({
  open,
  onOpenChange,
  onSave,
  section,
  products,
  onOpenSearch,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onSave: (data: { title: string; product_ids: string[] }) => void;
  section: Partial<Section> | null;
  products: Record<string, ProductSearchResult>;
  onOpenSearch: () => void;
}) {
  const [title, setTitle] = useState(section?.title ?? "");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set(section?.product_ids ?? []));

  useEffect(() => {
    setTitle(section?.title ?? "");
    setSelectedIds(new Set(section?.product_ids ?? []));
  }, [section]);

  const selected = Array.from(selectedIds).map((id) => products[id]).filter(Boolean);

  const remove = (id: string) => {
    setSelectedIds((prev) => {
      const n = new Set(prev);
      n.delete(id);
      return n;
    });
  };

  const handleSave = () => {
    if (!title.trim()) {
      toast.error("Informe o nome da seção.");
      return;
    }
    onSave({ title: title.trim(), product_ids: Array.from(selectedIds) });
    onOpenChange(false);
  };

  const handleClose = (o: boolean) => {
    if (!o) {
      setTitle(section?.title ?? "");
      setSelectedIds(new Set(section?.product_ids ?? []));
    }
    onOpenChange(o);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-0 p-0">
        <DialogHeader className="shrink-0 space-y-0 border-b border-border px-5 pb-4 pt-5">
          <DialogTitle className="text-base">
            {section?.id ? "Editar seção" : "Nova seção"}
          </DialogTitle>
          <DialogDescription className="text-xs">
            Dê um nome à seção e escolha os produtos que serão exibidos.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-4">
          {/* Nome */}
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-gray-500">Nome da seção</Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex: Mais Vendidos, Novidades, Ofertas..."
              className="h-10 rounded-xl border-gray-200 bg-gray-50"
              autoFocus
            />
          </div>

          {/* Produtos selecionados */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-medium text-gray-500">
                Produtos ({selected.length})
              </Label>
              <Button
                variant="outline"
                size="sm"
                onClick={onOpenSearch}
                className="h-7 gap-1 rounded-full border-gray-200 px-3 text-xs"
              >
                <Search className="h-3 w-3" /> Buscar produtos
              </Button>
            </div>

            {selected.length === 0 ? (
              <div className="rounded-xl border-2 border-dashed border-gray-100 bg-gray-50 p-6 text-center">
                <ShoppingBag className="mx-auto h-6 w-6 text-gray-300" />
                <p className="mt-2 text-xs text-gray-400">
                  Nenhum produto selecionado
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={onOpenSearch}
                  className="mt-3 h-8 rounded-full text-xs"
                >
                  <Plus className="mr-1 h-3.5 w-3.5" /> Adicionar produtos
                </Button>
              </div>
            ) : (
              <div className="max-h-64 space-y-2 overflow-y-auto">
                {selected.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center gap-3 rounded-xl border border-gray-100 bg-gray-50/60 p-3"
                  >
                    <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-gray-100">
                      {p.image_url ? (
                        <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                      ) : (
                        <div className="grid h-full w-full place-items-center">
                          <ShoppingBag className="h-4 w-4 text-gray-300" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-gray-700">{p.name}</p>
                      {p.sku && <p className="truncate text-[10px] text-gray-400">Ref: {p.sku}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => remove(p.id)}
                      className="shrink-0 rounded-full p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-400"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="shrink-0 border-t border-border px-5 py-4">
          <Button variant="outline" onClick={() => handleClose(false)} className="rounded-full border-gray-200">
            Cancelar
          </Button>
          <Button onClick={handleSave} className="rounded-full bg-black hover:bg-gray-800 text-white">
            <Check className="mr-1.5 h-4 w-4" /> Salvar seção
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Aba: Seções ──────────────────────────────────────────────────────────────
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
  const [sectionFormOpen, setSectionFormOpen] = useState(false);
  const [editingSection, setEditingSection] = useState<Partial<Section> | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  // Carrega mapa de todos os produtos para preview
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

  const handleOpenCreate = () => {
    setEditingSection(null);
    setSectionFormOpen(true);
  };

  const handleOpenEdit = (section: Section) => {
    setEditingSection(section);
    setSectionFormOpen(true);
  };

  const handleAddProductsToSection = (sectionId: string) => {
    setEditingSection(sections.find((s) => s.id === sectionId) ?? null);
    setSearchOpen(true);
  };

  const handleSaveSection = (data: { title: string; product_ids: string[] }) => {
    if (editingSection?.id) {
      const updated: Section = {
        ...(sections.find((s) => s.id === editingSection.id) ?? editingSection as Section),
        ...data,
      };
      onUpdate(updated);
    } else {
      onAdd({ title: data.title, product_ids: data.product_ids });
    }
  };

  const handleSearchConfirm = (ids: string[]) => {
    if (editingSection?.id) {
      const section = sections.find((s) => s.id === editingSection.id);
      if (section) {
        const existing = new Set(section.product_ids);
        ids.forEach((id) => existing.add(id));
        onUpdate({ ...section, product_ids: Array.from(existing) });
      }
    } else {
      onAdd({ title: "", product_ids: ids });
    }
    setSearchOpen(false);
    setEditingSection(null);
  };

  const handleDelete = () => {
    if (deleteTarget) {
      onDelete(deleteTarget);
      setDeleteTarget(null);
    }
  };

  // Current product IDs for the section being edited
  const currentSectionIds = editingSection?.id
    ? (sections.find((s) => s.id === editingSection.id)?.product_ids ?? [])
    : [];

  return (
    <>
      {/* Header da aba */}
      <div className="mb-5 flex items-center justify-between">
        <div>
          <p className="text-sm text-gray-500">
            Organize os produtos da sua vitrine em seções visuais.
          </p>
        </div>
        <Button
          onClick={handleOpenCreate}
          className="h-9 gap-1.5 rounded-full bg-black px-4 text-white hover:bg-gray-800"
        >
          <Plus className="h-4 w-4" /> Nova seção
        </Button>
      </div>

      {/* Grid de seções */}
      {sections.length === 0 ? (
        <div className="flex flex-col items-center gap-4 rounded-2xl border-2 border-dashed border-gray-200 p-14 text-center">
          <div className="grid h-16 w-16 place-items-center rounded-full bg-gray-50">
            <Layers className="h-8 w-8 text-gray-300" />
          </div>
          <div>
            <p className="font-semibold text-gray-700">Nenhuma seção criada</p>
            <p className="mt-1 text-sm text-gray-400">
              Crie seções para organizar sua vitrine em categorias.
            </p>
          </div>
          <Button onClick={handleOpenCreate} className="mt-1 rounded-full bg-black text-white hover:bg-gray-800">
            <Plus className="mr-1.5 h-4 w-4" /> Criar primeira seção
          </Button>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {sections.map((s) => (
            <SectionCard
              key={s.id}
              section={s}
              products={allProducts}
              onEdit={() => handleOpenEdit(s)}
              onDelete={() => setDeleteTarget(s.id)}
              onAddProducts={() => handleAddProductsToSection(s.id)}
            />
          ))}
          {/* Card para criar nova seção */}
          <button
            type="button"
            onClick={handleOpenCreate}
            className="flex min-h-[140px] items-center justify-center rounded-2xl border-2 border-dashed border-gray-200 text-gray-400 transition hover:border-gray-300 hover:bg-gray-50 hover:text-gray-500"
          >
            <div className="flex flex-col items-center gap-2">
              <Plus className="h-6 w-6" />
              <span className="text-sm font-medium">Nova seção</span>
            </div>
          </button>
        </div>
      )}

      {/* Modal de criar/editar seção */}
      <SectionFormModal
        open={sectionFormOpen}
        onOpenChange={setSectionFormOpen}
        onSave={handleSaveSection}
        section={editingSection}
        products={allProducts}
        onOpenSearch={() => setSearchOpen(true)}
      />

      {/* Modal de busca de produtos */}
      <ProductSearchModal
        open={searchOpen}
        onOpenChange={(o) => {
          setSearchOpen(o);
          if (!o) setEditingSection(null);
        }}
        onConfirm={handleSearchConfirm}
        title={editingSection?.id ? "Adicionar produtos" : "Buscar produtos"}
        description={
          editingSection?.id
            ? "Selecione produtos para adicionar à seção."
            : "Selecione os produtos para adicionar."
        }
        initialSelected={currentSectionIds}
      />

      {/* Dialog de confirmação de exclusão */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir seção?</AlertDialogTitle>
            <AlertDialogDescription>
              A seção será removida da vitrine. Os produtos não são afetados.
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

export function StorefrontCustomizePage() {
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
              <div className="mb-6">
                <h2 className="text-lg font-semibold text-gray-900">Seções da vitrine</h2>
                <p className="mt-1 text-sm text-gray-400">
                  Organize os produtos exibidos na sua loja virtual.
                </p>
              </div>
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
