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
import { cn, cx } from "/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useProductsRealtime } from "@/hooks/use-products-realtime";
import { sharedProductSearch } from "/lib/product-search.functions";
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
import { ProductCard } from "@/components/product-card";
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

// ─── Busca de produtos ────────────────────────────────────────────────────────
function ProductSearchDialog({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onConfirm: (productIds: string[]) => void;
}) {
  const { currentCompanyId } = useAuth();
  const productsTick = useProductsRealtime(currentCompanyId);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ProductSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [showOutOfStock, setShowOutOfStock] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const [priceListId, setPriceListId] = useState<string>("");
  const [priceLists, setPriceLists] = useState<{
    id: string;
    name: string;
    is_default: boolean;
    adjustment_type: string;
    adjustment_percent: number;
  }[]>([]);

  useEffect(() => {
    if (!currentCompanyId) return;
    supabase
      .from("price_lists")
      .select("id, name, is_default, adjustment_type, adjustment_percent")
      .eq("company_id", currentCompanyId)
      .order("is_default", { ascending: false })
      .then(({ data }) => {
        const list = ((data as typeof priceLists) ?? []).map((p) => ({
          ...p,
          adjustment_percent: Number(p.adjustment_percent),
        }));
        setPriceLists(list);
        const def = list.find((p) => p.is_default) ?? list[0];
        if (def) setPriceListId(def.id);
      });
  }, [currentCompanyId]);

  const selectedList = priceLists.find((p) => p.id === priceListId) ?? null;
  const priceMultiplier = selectedList?.adjustment_percent
    ? selectedList.adjustment_type === "DECREASE"
      ? 1 - Number(selectedList.adjustment_percent) / 100
      : 1 + Number(selectedList.adjustment_percent) / 100
    : 1;
  const priceFor = (base: number) => Math.max(0, base * priceMultiplier);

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
          price: priceFor(Number(p.price)),
          brand: p.brand,
          category: p.category,
          stock: p.stock,
          image_url: p.image_url,
        }))
      );
      setSearching(false);
    }, 250);
    return () => clearTimeout(t);
  }, [query, currentCompanyId, showOutOfStock, productsTick, priceMultiplier]);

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
    }
    onOpenChange(o);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 p-0">
        <DialogHeader className="shrink-0 space-y-0 border-b border-border px-4 pb-3 pt-4">
          <DialogTitle className="text-base">Buscar produtos</DialogTitle>
          <DialogDescription className="text-xs">
            Selecione os produtos para adicionar à seção.
          </DialogDescription>
        </DialogHeader>

        <div className="shrink-0 space-y-2 border-b border-border bg-muted/30 px-4 py-3">
          <div className="flex items-center gap-2">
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
          {priceLists.length > 1 && (
            <select
              value={priceListId}
              onChange={(e) => setPriceListId(e.target.value)}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {priceLists.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.is_default ? " (padrão)" : ""}
                  {p.adjustment_percent
                    ? ` · ${p.adjustment_type === "DECREASE" ? "−" : "+"}${p.adjustment_percent}%`
                    : ""}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-3">
          {query.trim().length < 2 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Digite ao menos 2 caracteres para buscar.
            </p>
          ) : results.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {searching ? "Buscando..." : "Nenhum produto encontrado"}
              {!showOutOfStock && !searching ? " em estoque." : "."}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {results.map((p) => (
                <ProductCard
                  key={p.id}
                  product={p}
                  mode="quote"
                  notifyCompanyId={currentCompanyId ?? undefined}
                  onAdd={() => {
                    toggle(p.id);
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {selected.size > 0 && (
          <div className="shrink-0 border-t border-border bg-muted/40 px-4 py-3">
            <div className="mb-2 text-xs text-muted-foreground">
              <strong className="text-foreground">{selected.size}</strong> produto
              {selected.size > 1 ? "s" : ""} selecionado{selected.size > 1 ? "s" : ""}
            </div>
            <Button
              onClick={handleConfirm}
              className="w-full bg-emerald-600 hover:bg-emerald-700"
            >
              <Check className="mr-1.5 h-4 w-4" /> Confirmar seleção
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
  products: Record<
    string,
    {
      id: string;
      name: string;
      sku: string | null;
      price: number | string;
      brand?: string | null;
      category?: string | null;
      stock?: number | null;
      image_url?: string | null;
    }
  >;
  onEdit: () => void;
  onDelete: () => void;
  onAddProducts: () => void;
}) {
  const items = section.product_ids.map((id) => products[id]).filter(Boolean);

  return (
    <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
      <div className="flex items-center justify-between px-5 py-4">
        <div>
          <h3 className="font-semibold text-[15px]">{section.title}</h3>
          <p className="text-xs text-gray-400 mt-0.5">
            {items.length} produto{items.length !== 1 ? "s" : ""}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            onClick={onAddProducts}
            className="h-8 gap-1 text-xs rounded-full px-3"
          >
            <Plus className="h-3.5 w-3.5" />
            Produtos
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={onEdit}
            className="h-8 gap-1 text-xs rounded-full px-3"
          >
            <Pencil className="h-3.5 w-3.5" />
            Editar
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={onDelete}
            className="h-8 w-8 p-0 text-red-400 hover:text-red-500 hover:bg-red-50 rounded-full"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-5 pb-6 pt-2 text-center">
          <p className="text-sm text-gray-400">Nenhum produto nesta seção</p>
          <Button size="sm" variant="outline" onClick={onAddProducts} className="rounded-full">
            <Plus className="mr-1.5 h-4 w-4" /> Adicionar
          </Button>
        </div>
      ) : (
        <div className="flex gap-3 overflow-x-auto px-5 pb-4 pt-1 scrollbar-hide">
          {items.slice(0, 8).map((p) => (
            <div key={p.id} className="w-24 shrink-0">
              <div className="aspect-square w-full overflow-hidden rounded-2xl bg-gray-50">
                {p.image_url ? (
                  <img
                    src={p.image_url}
                    alt={p.name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="grid h-full w-full place-items-center">
                    <ShoppingBag className="h-6 w-6 text-gray-300" />
                  </div>
                )}
              </div>
              <p className="mt-2 line-clamp-2 text-[11px] font-medium leading-snug text-gray-700">
                {p.name}
              </p>
            </div>
          ))}
          {items.length > 8 && (
            <div className="flex w-24 shrink-0 items-center justify-center">
              <span className="text-xs text-gray-400">+{items.length - 8}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Editor de seção ──────────────────────────────────────────────────────────
function SectionEditor({
  section,
  products,
  onSave,
  onCancel,
  onOpenSearch,
}: {
  section: Partial<Section>;
  products: {
    id: string;
    name: string;
    sku: string | null;
    price: number | string;
    brand?: string | null;
    category?: string | null;
    stock?: number | null;
    image_url?: string | null;
  }[];
  onSave: (data: { title: string; product_ids: string[] }) => void;
  onCancel: () => void;
  onOpenSearch: () => void;
}) {
  const [title, setTitle] = useState(section.title ?? "");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    new Set(section.product_ids ?? [])
  );

  const selected = products.filter((p) => selectedIds.has(p.id));

  const remove = (id: string) => {
    setSelectedIds((prev) => {
      const n = new Set(prev);
      n.delete(id);
      return n;
    });
  };

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5">
      <div className="mb-5">
        <Label className="mb-2 block text-sm font-medium text-gray-700">Nome da seção</Label>
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Ex: Mais Vendidos, Novidades..."
          className="rounded-xl bg-gray-50 border-gray-200"
        />
      </div>

      <div>
        <div className="mb-3 flex items-center justify-between">
          <Label className="text-sm font-medium text-gray-700">
            Produtos ({selected.length})
          </Label>
          <Button
            variant="outline"
            size="sm"
            onClick={onOpenSearch}
            className="h-8 gap-1 text-xs rounded-full px-3 border-gray-200"
          >
            <Search className="h-3 w-3" /> Buscar
          </Button>
        </div>
        {selected.length === 0 ? (
          <p className="rounded-xl border border-dashed border-gray-200 bg-gray-50 p-5 text-center text-xs text-gray-400">
            Nenhum produto. Clique em <strong>Buscar</strong> para adicionar.
          </p>
        ) : (
          <div className="space-y-2">
            {selected.map((p) => (
              <div
                key={p.id}
                className="flex items-center gap-3 rounded-xl border border-gray-100 bg-gray-50/50 p-3"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gray-100">
                  {p.image_url ? (
                    <img
                      src={p.image_url}
                      alt={p.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <ShoppingBag className="h-4 w-4 text-gray-300" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-gray-700">{p.name}</p>
                  {p.sku && (
                    <p className="truncate text-[10px] text-gray-400">
                      Ref: {p.sku}
                    </p>
                  )}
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

      <div className="mt-6 flex gap-2">
        <Button
          onClick={() => {
            if (!title.trim()) {
              toast.error("Informe o nome da seção.");
              return;
            }
            onSave({ title: title.trim(), product_ids: Array.from(selectedIds) });
          }}
          className="flex-1 rounded-full bg-black hover:bg-gray-800 text-white"
        >
          <Check className="mr-1.5 h-4 w-4" /> Salvar
        </Button>
        <Button variant="outline" onClick={onCancel} className="rounded-full border-gray-200">
          Cancelar
        </Button>
      </div>
    </div>
  );
}

// ─── Aba: Vitrine ─────────────────────────────────────────────────────────────
function StorefrontVitrineTab({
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

  const [allProducts, setAllProducts] = useState<
    Record<
      string,
      {
        id: string;
        name: string;
        sku: string | null;
        price: number | string;
        brand?: string | null;
        category?: string | null;
        stock?: number | null;
        image_url?: string | null;
      }
    >
  >({});
  const [searchOpen, setSearchOpen] = useState(false);
  const [editing, setEditing] = useState<Partial<Section> | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [addingProductsTo, setAddingProductsTo] = useState<string | null>(null);

  useEffect(() => {
    if (!currentCompanyId) return;
    supabase
      .from("products")
      .select("id, name, sku, price, brand, category, stock, image_url")
      .eq("company_id", currentCompanyId)
      .eq("hidden", false)
      .order("name")
      .then(({ data }) => {
        const map: Record<string, (typeof allProducts)[string]> = {};
        (data ?? []).forEach((p) => {
          map[p.id] = p;
        });
        setAllProducts(map);
      });
  }, [currentCompanyId]);

  const handleSave = async (data: { title: string; product_ids: string[] }) => {
    if (editing?.id) {
      const updated = {
        ...(sections.find((s) => s.id === editing.id) ?? editing),
        ...data,
      };
      onUpdate(updated as Section);
      setEditing(null);
    } else {
      onAdd({ title: data.title, product_ids: data.product_ids });
      setEditing(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    onDelete(deleteTarget);
    setDeleteTarget(null);
  };

  const handleSearchConfirm = (ids: string[]) => {
    if (addingProductsTo) {
      const section = sections.find((s) => s.id === addingProductsTo);
      if (section) {
        const existing = new Set(section.product_ids);
        ids.forEach((id) => existing.add(id));
        onUpdate({ ...section, product_ids: Array.from(existing) });
      }
      setAddingProductsTo(null);
    } else {
      setEditing((prev) => {
        if (!prev) return { title: "", product_ids: ids, position: sections.length };
        const existing = new Set(prev.product_ids ?? []);
        ids.forEach((id) => existing.add(id));
        return { ...prev, product_ids: Array.from(existing) };
      });
    }
  };

  return (
    <>
      <div className="space-y-3">
        {sections.length === 0 && !editing ? (
          <div className="flex flex-col items-center gap-4 rounded-2xl border-2 border-dashed border-gray-200 p-12 text-center">
            <div className="grid h-14 w-14 place-items-center rounded-2xl bg-gray-50">
              <ShoppingBag className="h-7 w-7 text-gray-300" />
            </div>
            <div>
              <p className="font-semibold text-gray-700">Nenhuma seção criada</p>
              <p className="mt-1 text-sm text-gray-400">
                Seções organizam sua vitrine em categorias visuais.
              </p>
            </div>
            <Button
              onClick={() => setEditing({ title: "", product_ids: [], position: sections.length })}
              className="rounded-full bg-black hover:bg-gray-800 text-white"
            >
              <Plus className="mr-1.5 h-4 w-4" /> Nova seção
            </Button>
          </div>
        ) : (
          <>
            {sections.map((s) => (
              <SectionCard
                key={s.id}
                section={s}
                products={allProducts}
                onEdit={() => setEditing(s)}
                onDelete={() => setDeleteTarget(s.id)}
                onAddProducts={() => setAddingProductsTo(s.id)}
              />
            ))}
            <Button
              variant="outline"
              onClick={() => setEditing({ title: "", product_ids: [], position: sections.length })}
              className="w-full rounded-2xl border-2 border-dashed border-gray-200 bg-transparent text-gray-500 hover:bg-gray-50"
            >
              <Plus className="mr-1.5 h-4 w-4" /> Nova seção
            </Button>
          </>
        )}
      </div>

      {editing && (
        <div className="mt-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-gray-700">
              {editing.id ? "Editar seção" : "Nova seção"}
            </h3>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setEditing(null)}
              className="h-7 text-xs rounded-full"
            >
              <X className="mr-1 h-3 w-3" /> Fechar
            </Button>
          </div>
          <SectionEditor
            section={editing}
            products={Object.values(allProducts)}
            onSave={handleSave}
            onCancel={() => setEditing(null)}
            onOpenSearch={() => setSearchOpen(true)}
          />
        </div>
      )}

      <ProductSearchDialog
        open={searchOpen || !!addingProductsTo}
        onOpenChange={(o) => {
          setSearchOpen(o);
          if (!o) setAddingProductsTo(null);
        }}
        onConfirm={handleSearchConfirm}
      />

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir seção?</AlertDialogTitle>
            <AlertDialogDescription>
              Os produtos não serão removidos, apenas a organização da vitrine.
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
            className="rounded-xl bg-gray-50 border-gray-200 h-11"
          />
          <p className="text-xs text-gray-400">Exibido no topo da sua loja virtual.</p>
        </div>

        <div className="space-y-2">
          <Label className="text-sm font-medium text-gray-700">Logo (URL da imagem)</Label>
          <Input
            value={logoUrl}
            onChange={(e) => setLogoUrl(e.target.value)}
            placeholder="https://..."
            className="rounded-xl bg-gray-50 border-gray-200 h-11"
          />
          <p className="text-xs text-gray-400">Cole a URL de uma imagem hospedada.</p>
          {logoUrl && (
            <div className="mt-3 flex items-center gap-3">
              <div className="h-16 w-16 overflow-hidden rounded-2xl border border-gray-100 bg-gray-50">
                <img
                  src={logoUrl}
                  alt="Logo preview"
                  className="h-full w-full object-contain"
                />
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
            className="rounded-xl bg-gray-50 border-gray-200 h-11"
          />
          <p className="text-xs text-gray-400">Curta frase de boas-vindas para seus clientes.</p>
        </div>
      </div>

      <Button
        onClick={save}
        disabled={saving}
        className="rounded-full bg-black hover:bg-gray-800 text-white px-8"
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
              className="font-mono rounded-xl bg-gray-50 border-gray-200"
            />
          </div>
          <div
            className="h-16 w-full rounded-2xl shadow-sm"
            style={{ backgroundColor: primary }}
          />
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
              className="font-mono rounded-xl bg-gray-50 border-gray-200"
            />
          </div>
          <div
            className="h-16 w-full rounded-2xl shadow-sm"
            style={{ backgroundColor: accent }}
          />
        </div>
      </div>

      <Button
        onClick={save}
        disabled={saving}
        className="rounded-full bg-black hover:bg-gray-800 text-white px-8"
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
  const [showPrices, setShowPrices] = useState(
    store.show_prices !== "false"
  );
  const [stockFilter, setStockFilter] = useState(
    store.store_default_stock_filter ?? "available"
  );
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
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white border border-gray-100">
              <BarChart3 className="h-5 w-5 text-gray-500" />
            </div>
            <div>
              <Label className="text-sm font-medium text-gray-700 cursor-pointer">Exibir preços</Label>
              <p className="text-xs text-gray-400 mt-0.5">
                Mostrar valores dos produtos na loja virtual.
              </p>
            </div>
          </div>
          <Switch checked={showPrices} onCheckedChange={setShowPrices} />
        </div>

        <div className="space-y-2 rounded-2xl border border-gray-100 bg-gray-50/50 p-5">
          <Label className="text-sm font-medium text-gray-700">Produtos exibidos</Label>
          <p className="text-xs text-gray-400 mb-3">Produtos que aparecem na vitrine.</p>
          <Select value={stockFilter} onValueChange={setStockFilter}>
            <SelectTrigger className="rounded-xl bg-white border-gray-200">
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
        className="rounded-full bg-black hover:bg-gray-800 text-white px-8"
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
type TabId = "vitrine" | "identity" | "colors" | "prices";

const TABS: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "vitrine", label: "Vitrine", icon: Layers },
  { id: "identity", label: "Identidade", icon: Globe },
  { id: "colors", label: "Cores", icon: Palette },
  { id: "prices", label: "Preços", icon: BarChart3 },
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
      <div className="bg-white border-b border-gray-100">
        <div className="mx-auto max-w-4xl px-4 pt-8 pb-6">
          <div className="flex items-center gap-4">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-black">
              <Store className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold text-gray-900 tracking-tight">Personalização</h1>
              <p className="text-sm text-gray-400 mt-0.5">
                Configure sua loja virtual
              </p>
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
                    ? "text-gray-900 border-b-2 border-black -mb-px bg-gray-50"
                    : "text-gray-400 hover:text-gray-600 hover:bg-gray-50"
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
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 sm:p-8">
          {activeTab === "vitrine" && (
            <div className="space-y-4">
              <div className="mb-6">
                <h2 className="text-lg font-semibold text-gray-900">Vitrine</h2>
                <p className="mt-1 text-sm text-gray-400">
                  Organize os produtos exibidos na sua loja virtual.
                </p>
              </div>
              <StorefrontVitrineTab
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
                <p className="mt-1 text-sm text-gray-400">
                  Nome, logo e descrição da sua loja.
                </p>
              </div>
              <IdentityTab store={store} />
            </div>
          )}
          {activeTab === "colors" && (
            <div className="space-y-4">
              <div className="mb-6">
                <h2 className="text-lg font-semibold text-gray-900">Cores</h2>
                <p className="mt-1 text-sm text-gray-400">
                  Personalize as cores da sua loja.
                </p>
              </div>
              <ColorsTab store={store} />
            </div>
          )}
          {activeTab === "prices" && (
            <div className="space-y-4">
              <div className="mb-6">
                <h2 className="text-lg font-semibold text-gray-900">Preços e estoque</h2>
                <p className="mt-1 text-sm text-gray-400">
                  Controle a exibição de preços e produtos.
                </p>
              </div>
              <PricesTab store={store} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
