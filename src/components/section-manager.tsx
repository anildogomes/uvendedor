import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Trash2, X, Loader2, Search, Grid3x3, List, GripVertical, ChevronDown, ChevronUp, Edit3, Check, AlignLeft } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";

const MAX_SECTIONS = 8;
const MAX_PRODUCTS_PER_SECTION = 8;

type StorefrontSection = {
  id: string;
  title: string;
  product_ids: string[];
  position: number;
};

type StoreProduct = {
  id: string;
  name: string;
  brand: string | null;
  price: number;
  image_url: string | null;
  sku: string | null;
  stock: number | null;
};

type SectionManagerProps = {
  companyId: string;
  slug: string;
};

export function SectionManager({ companyId, slug }: SectionManagerProps) {
  const [sections, setSections] = useState<StorefrontSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);

  const loadSections = useCallback(async () => {
    const { data, error } = await supabase
      .from("storefront_sections")
      .select("id, title, product_ids, position")
      .eq("company_id", companyId)
      .order("position");
    if (error) {
      console.error("[SectionManager] Erro ao carregar seções:", error);
      toast.error("Erro ao carregar seções.");
      return;
    }
    setSections((data ?? []) as StorefrontSection[]);
    setLoading(false);
  }, [companyId]);

  useEffect(() => {
    void loadSections();
  }, [loadSections]);

  const saveAll = async () => {
    setSaving(true);
    try {
      const currentIds = sections.map((s) => s.id).filter(Boolean);
      const { error: deleteError } = await supabase
        .from("storefront_sections")
        .delete()
        .eq("company_id", companyId)
        .not("id", "in", `(${currentIds.map((id) => `"${id}"`).join(",") || '""'})`);
      if (deleteError) throw deleteError;

      for (let i = 0; i < sections.length; i++) {
        const section = sections[i];
        const payload = {
          company_id: companyId,
          title: section.title || `Seção ${i + 1}`,
          product_ids: section.product_ids ?? [],
          position: i,
          updated_at: new Date().toISOString(),
        };
        if (section.id) {
          const { error } = await supabase
            .from("storefront_sections")
            .update(payload)
            .eq("id", section.id);
          if (error) throw error;
        } else {
          const { data, error } = await supabase
            .from("storefront_sections")
            .insert(payload)
            .select("id")
            .single();
          if (error) throw error;
          if (data) {
            setSections((prev) =>
              prev.map((s, idx) => (idx === i ? { ...s, id: data.id } : s)),
            );
          }
        }
      }
      setHasChanges(false);
      toast.success("Seções salvas com sucesso!");
    } catch (e) {
      console.error("[SectionManager] Erro ao salvar:", e);
      toast.error("Erro ao salvar seções.");
    } finally {
      setSaving(false);
    }
  };

  const addSection = () => {
    if (sections.length >= MAX_SECTIONS) {
      toast.error(`Máximo de ${MAX_SECTIONS} seções permitidas.`);
      return;
    }
    setSections((prev) => [
      ...prev,
      { id: "", title: `Seção ${prev.length + 1}`, product_ids: [], position: prev.length },
    ]);
    setHasChanges(true);
  };

  const removeSection = (index: number) => {
    setSections((prev) => prev.filter((_, i) => i !== index));
    setHasChanges(true);
  };

  const updateSectionTitle = (index: number, title: string) => {
    setSections((prev) =>
      prev.map((s, i) => (i === index ? { ...s, title } : s)),
    );
    setHasChanges(true);
  };

  const updateSectionProducts = (index: number, productIds: string[]) => {
    setSections((prev) =>
      prev.map((s, i) => (i === index ? { ...s, product_ids: productIds } : s)),
    );
    setHasChanges(true);
  };

  const moveSection = (index: number, direction: -1 | 1) => {
    const newSections = [...sections];
    const target = index + direction;
    if (target < 0 || target >= newSections.length) return;
    [newSections[index], newSections[target]] = [newSections[target], newSections[index]];
    newSections.forEach((s, i) => { s.position = i; });
    setSections(newSections);
    setHasChanges(true);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold">Seções da vitrine</h3>
          <p className="text-xs text-muted-foreground">
            Crie até {MAX_SECTIONS} seções com até {MAX_PRODUCTS_PER_SECTION} produtos cada.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="secondary">{sections.length}/{MAX_SECTIONS}</Badge>
          {sections.length < MAX_SECTIONS && (
            <Button size="sm" onClick={addSection} className="gap-1.5">
              <Plus className="h-3.5 w-3.5" /> Nova seção
            </Button>
          )}
        </div>
      </div>

      {sections.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-secondary/30 px-6 py-12 text-center">
          <p className="text-sm text-muted-foreground">Nenhuma seção criada ainda.</p>
          <Button size="sm" onClick={addSection} className="mt-3 gap-1.5">
            <Plus className="h-3.5 w-3.5" /> Criar primeira seção
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {sections.map((section, index) => (
            <SectionCard
              key={`${section.id}-${index}`}
              section={section}
              index={index}
              total={sections.length}
              companyId={companyId}
              onTitleChange={(title) => updateSectionTitle(index, title)}
              onProductsChange={(ids) => updateSectionProducts(index, ids)}
              onRemove={() => removeSection(index)}
              onMove={(dir) => moveSection(index, dir)}
            />
          ))}
        </div>
      )}

      {hasChanges && (
        <div className="flex justify-end border-t border-border pt-4">
          <Button onClick={() => void saveAll()} disabled={saving} className="gap-1.5">
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Salvar seções
          </Button>
        </div>
      )}
    </div>
  );
}

type SectionCardProps = {
  section: StorefrontSection;
  index: number;
  total: number;
  companyId: string;
  onTitleChange: (title: string) => void;
  onProductsChange: (ids: string[]) => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
};

function SectionCard({
  section,
  index,
  total,
  companyId,
  onTitleChange,
  onProductsChange,
  onRemove,
  onMove,
}: SectionCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [sectionProducts, setSectionProducts] = useState<StoreProduct[]>([]);

  const loadProducts = useCallback(async () => {
    if (!section.product_ids?.length) {
      setSectionProducts([]);
      return;
    }
    const { data } = await supabase
      .from("visible_products")
      .select("id, name, brand, price, image_url, sku, stock")
      .in("id", section.product_ids);
    const products = (data ?? []) as StoreProduct[];
    const ordered = section.product_ids
      .map((id) => products.find((p) => p.id === id))
      .filter((p): p is StoreProduct => !!p);
    setSectionProducts(ordered);
  }, [section.product_ids]);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  const handleAddProducts = (selectedIds: string[]) => {
    const current = section.product_ids ?? [];
    const remaining = MAX_PRODUCTS_PER_SECTION - current.length;
    const toAdd = selectedIds.filter((id) => !current.includes(id)).slice(0, remaining);
    onProductsChange([...current, ...toAdd]);
    if (toAdd.length < selectedIds.length) {
      toast.warning(`Limite de ${MAX_PRODUCTS_PER_SECTION} produtos por seção atingido.`);
    }
  };

  const moveProduct = (productId: string, direction: -1 | 1) => {
    const current = section.product_ids ?? [];
    const idx = current.indexOf(productId);
    if (idx === -1) return;
    const target = idx + direction;
    if (target < 0 || target >= current.length) return;
    const next = [...current];
    [next[idx], next[target]] = [next[target], next[idx]];
    onProductsChange(next);
  };

  const handleRemoveProduct = (productId: string) => {
    const next = (section.product_ids ?? []).filter((id) => id !== productId);
    onProductsChange(next);
    toast.success("Produto removido da seção.");
  };

  return (
    <div className="rounded-2xl border border-border/60 bg-background overflow-hidden">
      {/* Header */}
      <div className="px-3 py-3 sm:px-4">
        <div className="flex items-center gap-2">
          {/* Title + count */}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold leading-tight">{section.title || `Seção ${index + 1}`}</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {(section.product_ids?.length ?? 0)}/{MAX_PRODUCTS_PER_SECTION} produtos
            </p>
          </div>

          {/* Thumbnail strip — horizontal scroll on mobile */}
          {sectionProducts.length > 0 && (
            <div className="relative shrink-0">
              <div className="flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden max-w-[100px] sm:max-w-none">
                {sectionProducts.slice(0, 4).map((p) => (
                  <div
                    key={p.id}
                    className="h-8 w-8 shrink-0 rounded-full border-2 border-background bg-muted overflow-hidden"
                    title={p.name}
                  >
                    {p.image_url ? (
                      <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[8px] text-muted-foreground font-medium">
                        {p.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                  </div>
                ))}
                {sectionProducts.length > 4 && (
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-background bg-muted text-xs font-medium text-muted-foreground">
                    +{sectionProducts.length - 4}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Toggle / actions */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setExpanded(!expanded)}
            className="h-9 shrink-0 gap-1.5 text-xs px-2 sm:px-3"
          >
            {expanded ? (
              <>
                <Check className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Concluir</span>
              </>
            ) : (
              <>
                <Edit3 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Editar</span>
              </>
            )}
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={onRemove}
            className="h-9 w-9 shrink-0 p-0 text-destructive hover:bg-destructive/10"
            title="Remover seção"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Expanded content */}
      {expanded && (
        <div className="border-t border-border/60 px-3 py-4 sm:px-4 bg-secondary/10">
          {/* Reorder section buttons */}
          <div className="flex items-center gap-2 mb-4">
            <span className="text-xs font-medium text-muted-foreground">Ordem das seções:</span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onMove(-1)}
              disabled={index === 0}
              className="h-8 gap-1 text-xs"
            >
              <ChevronUp className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Subir</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onMove(1)}
              disabled={index === total - 1}
              className="h-8 gap-1 text-xs"
            >
              <span className="hidden sm:inline">Descer</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </Button>
          </div>

          {/* Title input */}
          <div className="mb-4">
            <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Nome da seção</label>
            <Input
              value={section.title}
              onChange={(e) => onTitleChange(e.target.value)}
              placeholder="Nome da seção"
              className="text-sm"
            />
          </div>

          {/* Product list */}
          {sectionProducts.length > 0 ? (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 mb-4">
                {sectionProducts.map((p, prodIdx) => {
                  const isFirst = prodIdx === 0;
                  const isLast = prodIdx === sectionProducts.length - 1;
                  return (
                    <div
                      key={p.id}
                      className="relative rounded-xl border border-border/60 bg-background p-2.5"
                    >
                      {/* Product info */}
                      <div className="aspect-square rounded-lg bg-muted mb-2 overflow-hidden">
                        {p.image_url ? (
                          <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-muted-foreground text-xs">
                            Sem imagem
                          </div>
                        )}
                      </div>
                      <p className="text-xs font-medium line-clamp-2 leading-tight">{p.name}</p>
                      {p.brand && <p className="text-[10px] text-muted-foreground mt-0.5">{p.brand}</p>}

                      {/* Action buttons — always visible, not just on hover */}
                      <div className="mt-2 flex items-center justify-between gap-1">
                        {/* Move buttons */}
                        <div className="flex gap-0.5">
                          <button
                            type="button"
                            onClick={() => moveProduct(p.id, -1)}
                            disabled={isFirst}
                            className="grid h-6 w-6 shrink-0 place-items-center rounded-lg border border-border bg-background text-muted-foreground hover:border-primary hover:text-primary disabled:opacity-30 transition"
                            title="Mover para cima"
                          >
                            <ChevronUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveProduct(p.id, 1)}
                            disabled={isLast}
                            className="grid h-6 w-6 shrink-0 place-items-center rounded-lg border border-border bg-background text-muted-foreground hover:border-primary hover:text-primary disabled:opacity-30 transition"
                            title="Mover para baixo"
                          >
                            <ChevronDown className="h-3 w-3" />
                          </button>
                        </div>
                        {/* Delete button */}
                        <button
                          type="button"
                          onClick={() => handleRemoveProduct(p.id)}
                          className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-destructive/10 text-destructive hover:bg-destructive hover:text-destructive-foreground transition"
                          title="Remover da seção"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground mb-4 text-center py-4">
              Nenhum produto adicionado.
            </p>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={() => setProductModalOpen(true)}
            disabled={(section.product_ids?.length ?? 0) >= MAX_PRODUCTS_PER_SECTION}
            className="gap-1.5 w-full h-9"
          >
            <Plus className="h-3.5 w-3.5" />
            {(section.product_ids?.length ?? 0) >= MAX_PRODUCTS_PER_SECTION
              ? "Limite atingido"
              : "Adicionar produtos"}
          </Button>
        </div>
      )}

      {/* Product search modal */}
      <ProductSearchModal
        open={productModalOpen}
        onOpenChange={setProductModalOpen}
        companyId={companyId}
        currentProductIds={section.product_ids ?? []}
        maxSelect={MAX_PRODUCTS_PER_SECTION - (section.product_ids?.length ?? 0)}
        onConfirm={handleAddProducts}
      />
    </div>
  );
}

type ProductSearchModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string;
  currentProductIds: string[];
  maxSelect: number;
  onConfirm: (selectedIds: string[]) => void;
};

function ProductSearchModal({
  open,
  onOpenChange,
  companyId,
  currentProductIds,
  maxSelect,
  onConfirm,
}: ProductSearchModalProps) {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  useEffect(() => {
    if (!open) {
      setQuery("");
      setDebounced("");
      setProducts([]);
      setSelected(new Set());
    }
  }, [open]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!debounced) {
      setProducts([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const tokens = debounced.split(/\s+/).filter(Boolean);
    (async () => {
      let req = supabase
        .from("visible_products")
        .select("id, name, brand, price, image_url, sku, stock")
        .eq("company_id", companyId)
        .eq("hidden" as any, false);
      for (const tok of tokens) {
        const safe = tok.replace(/[,()]/g, " ");
        req = req.or(
          `name.ilike.%${safe}%,sku.ilike.%${safe}%,brand.ilike.%${safe}%`,
        );
      }
      const { data } = await req.order("name").limit(50);
      if (cancelled) return;
      setProducts((data ?? []) as StoreProduct[]);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [debounced, companyId]);

  const toggleProduct = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else if (next.size < maxSelect) {
        next.add(id);
      } else {
        toast.warning(`Máximo de ${maxSelect} produtos selecionáveis.`);
      }
      return next;
    });
  };

  const handleConfirm = () => {
    onConfirm(Array.from(selected));
    onOpenChange(false);
  };

  const availableToSelect = (id: string) =>
    !currentProductIds.includes(id) && selected.size < maxSelect;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[80vh] flex flex-col p-0">
        <div className="border-b border-border/60 px-5 py-4">
          <DialogTitle>Adicionar produtos</DialogTitle>
          <p className="text-xs text-muted-foreground mt-1">
            Selecione até {maxSelect} produto{maxSelect !== 1 ? "s" : ""}.
            Produtos já na seção estão marcados.
          </p>
        </div>

        {/* Search */}
        <div className="px-5 py-3 border-b border-border/60">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nome, SKU ou marca..."
              className="pl-9 rounded-xl"
              autoFocus
            />
          </div>
        </div>

        {/* View toggle */}
        <div className="px-5 py-2 flex items-center justify-between border-b border-border/60">
          <p className="text-xs text-muted-foreground">
            {selected.size} selecionado{selected.size !== 1 ? "s" : ""}
          </p>
          <div className="flex items-center gap-1 bg-secondary rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              className={`p-1.5 rounded-md transition-colors ${viewMode === "grid" ? "bg-background shadow-sm" : "hover:bg-background/50"}`}
              title="Grade"
            >
              <Grid3x3 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`p-1.5 rounded-md transition-colors ${viewMode === "list" ? "bg-background shadow-sm" : "hover:bg-background/50"}`}
              title="Lista"
            >
              <List className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Product list */}
        <div className="flex-1 overflow-y-auto px-5 py-3">
          {loading ? (
            <div className="flex items-center justify-center py-8 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin mr-2" />
              Buscando...
            </div>
          ) : products.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground text-sm">
              {debounced ? "Nenhum produto encontrado." : "Digite para buscar produtos."}
            </div>
          ) : viewMode === "grid" ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {products.map((p) => {
                const isInSection = currentProductIds.includes(p.id);
                const isSelected = selected.has(p.id);
                const canSelect = availableToSelect(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => !isInSection && toggleProduct(p.id)}
                    disabled={isInSection}
                    className={`relative rounded-xl border p-2.5 text-left transition-all ${
                      isSelected
                        ? "border-primary bg-primary/5 ring-2 ring-primary ring-offset-1"
                        : isInSection
                        ? "border-border/30 bg-muted/30 opacity-50 cursor-not-allowed"
                        : canSelect
                        ? "border-border/60 bg-background hover:border-primary/50 hover:bg-primary/5 cursor-pointer"
                        : "border-border/60 bg-background cursor-pointer"
                    }`}
                  >
                    {isSelected && (
                      <div className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-primary text-primary-foreground shadow-sm">
                        <span className="text-[10px] font-bold">✓</span>
                      </div>
                    )}
                    {isInSection && (
                      <Badge variant="secondary" className="absolute -right-1 -top-1 text-[10px] h-5 px-1.5">
                        Já
                      </Badge>
                    )}
                    <div className="aspect-square rounded-lg bg-muted mb-2 overflow-hidden">
                      {p.image_url ? (
                        <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-muted-foreground text-xs">
                          Sem imagem
                        </div>
                      )}
                    </div>
                    <p className="text-xs font-medium line-clamp-2 leading-tight">{p.name}</p>
                    {p.brand && <p className="text-[10px] text-muted-foreground mt-0.5">{p.brand}</p>}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-1">
              {products.map((p) => {
                const isInSection = currentProductIds.includes(p.id);
                const isSelected = selected.has(p.id);
                const canSelect = availableToSelect(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => !isInSection && toggleProduct(p.id)}
                    disabled={isInSection}
                    className={`flex items-center gap-3 w-full rounded-xl border p-2.5 text-left transition-all ${
                      isSelected
                        ? "border-primary bg-primary/5"
                        : isInSection
                        ? "border-border/30 bg-muted/30 opacity-50 cursor-not-allowed"
                        : "border-border/60 bg-background hover:bg-primary/5 cursor-pointer"
                    }`}
                  >
                    <div className="h-12 w-12 rounded-lg bg-muted overflow-hidden shrink-0">
                      {p.image_url ? (
                        <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                      ) : null}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{p.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {p.brand && `${p.brand} · `}
                        {p.sku && `SKU: ${p.sku}`}
                      </p>
                    </div>
                    {isSelected && (
                      <div className="grid h-6 w-6 place-items-center rounded-full bg-primary text-primary-foreground">
                        <span className="text-xs font-bold">✓</span>
                      </div>
                    )}
                    {isInSection && (
                      <Badge variant="secondary">Já na seção</Badge>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-border/60 px-5 py-4">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={handleConfirm} disabled={selected.size === 0}>
            Adicionar {selected.size} produto{selected.size !== 1 ? "s" : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
