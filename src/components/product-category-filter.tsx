import { useMemo } from "react";
import { ChevronRight, Folder, Layers3, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ProductCategory } from "@/lib/product-categories";

interface ProductCategoryFilterProps {
  categories: ProductCategory[];
  assignments: Array<{ product_id: string; category_id: string }>;
  loading?: boolean;
  selectedLineId: string | null;
  selectedCategoryId: string | null;
  viewMode: "all" | "category";
  onLineChange: (lineId: string | null) => void;
  onCategoryChange: (categoryId: string | null) => void;
  onViewModeChange: (mode: "all" | "category") => void;
}

function descendantsOf(lineId: string, categories: ProductCategory[]) {
  const ids = new Set([lineId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const category of categories) {
      if (category.parent_id && ids.has(category.parent_id) && !ids.has(category.id)) {
        ids.add(category.id);
        changed = true;
      }
    }
  }
  return ids;
}

export function ProductCategoryFilter({
  categories,
  assignments,
  loading = false,
  selectedLineId,
  selectedCategoryId,
  viewMode,
  onLineChange,
  onCategoryChange,
  onViewModeChange,
}: ProductCategoryFilterProps) {
  const { lines, childrenByParent, categoryProductIds, lineProductIds } = useMemo(() => {
    const active = categories.filter((category) => category.is_active);
    const children = new Map<string, ProductCategory[]>();
    const lineIds = new Set(active.filter((category) => category.parent_id === null).map((category) => category.id));

    for (const category of active.filter((entry) => entry.parent_id !== null)) {
      const parentId = category.parent_id!;
      children.set(parentId, [...(children.get(parentId) ?? []), category]);
    }

    const productsByCategory = new Map<string, Set<string>>();
    for (const assignment of assignments) {
      const ids = productsByCategory.get(assignment.category_id) ?? new Set<string>();
      ids.add(assignment.product_id);
      productsByCategory.set(assignment.category_id, ids);
    }

    // Contagem inclusiva: uma categoria também conta os produtos das suas subcategorias.
    const inclusiveByCategory = new Map<string, Set<string>>();
    for (const category of active) {
      const ids = new Set<string>();
      for (const categoryId of descendantsOf(category.id, active)) {
        for (const productId of productsByCategory.get(categoryId) ?? []) ids.add(productId);
      }
      inclusiveByCategory.set(category.id, ids);
    }

    const productsByLine = new Map<string, Set<string>>();
    for (const line of active.filter((category) => category.parent_id === null)) {
      const ids = new Set<string>();
      for (const categoryId of descendantsOf(line.id, active)) {
        for (const productId of productsByCategory.get(categoryId) ?? []) ids.add(productId);
      }
      productsByLine.set(line.id, ids);
    }

    return {
      lines: active
        .filter((category) => category.parent_id === null)
        .filter((line) => (productsByLine.get(line.id)?.size ?? 0) > 0)
        .sort((a, b) => a.name.localeCompare(b.name)),
      childrenByParent: children,
      categoryProductIds: inclusiveByCategory,
      lineProductIds: productsByLine,
    };
  }, [assignments, categories]);

  const selectedLine = lines.find((line) => line.id === selectedLineId) ?? null;
  const selectedCategory = categories.find((category) => category.id === selectedCategoryId) ?? null;

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-4 text-sm text-[#64748B]">
        <Loader2 className="h-4 w-4 animate-spin" /> Carregando linhas e categorias...
      </div>
    );
  }

  if (!selectedLine) {
    return (
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Linhas disponíveis</p>
          {selectedCategoryId && <Button type="button" variant="ghost" size="sm" onClick={() => onCategoryChange(null)}>Limpar</Button>}
        </div>
        {lines.length === 0 ? (
          <p className="rounded-lg bg-[#F8FAFC] px-4 py-5 text-center text-sm text-[#64748B]">
            Nenhuma linha com produtos disponível. Cadastre linhas e associe produtos às categorias.
          </p>
        ) : (
          <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {lines.map((line) => (
              <button
                key={line.id}
                type="button"
                onClick={() => onLineChange(line.id)}
                className="flex min-w-0 items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2.5 text-left text-sm font-medium text-[#334155] transition hover:border-[#0A84FF]/40 hover:bg-[#0A84FF]/5 hover:text-[#0064D8]"
              >
                <Layers3 className="h-4 w-4 shrink-0 text-[#0064D8]" />
                <span className="min-w-0 flex-1 truncate">{line.name}</span>
                <span className="shrink-0 text-xs text-[#94A3B8]">{lineProductIds.get(line.id)?.size ?? 0}</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" />
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  const children = (childrenByParent.get(selectedLine.id) ?? [])
    .filter((category) => (categoryProductIds.get(category.id)?.size ?? 0) > 0)
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => onLineChange(null)} className="shrink-0 gap-1 px-1 text-xs">
            <ChevronRight className="h-4 w-4 rotate-180" /> Linhas
          </Button>
          <span className="text-xs text-[#94A3B8]">/</span>
          <span className="min-w-0 truncate text-sm font-semibold text-[#0F172A]">{selectedLine.name}</span>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => { onLineChange(null); onCategoryChange(null); onViewModeChange("all"); }} className="gap-1 text-xs text-[#64748B]">
          <RotateCcw className="h-3.5 w-3.5" /> Limpar
        </Button>
      </div>

      <div className="flex w-full rounded-full border border-[#E2E8F0] bg-[#F8FAFC] p-1">
        <button type="button" onClick={() => onViewModeChange("all")} className={`flex-1 rounded-full px-3 py-2 text-xs font-semibold transition ${viewMode === "all" ? "bg-[#0F172A] text-white shadow-sm" : "text-[#64748B] hover:text-[#1E293B]"}`}>VISUALIZAR TODOS</button>
        <button type="button" onClick={() => onViewModeChange("category")} className={`flex-1 rounded-full px-3 py-2 text-xs font-semibold transition ${viewMode === "category" ? "bg-[#0F172A] text-white shadow-sm" : "text-[#64748B] hover:text-[#1E293B]"}`}>VISUALIZAR POR CATEGORIA</button>
      </div>

      {viewMode === "category" && (
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Categorias da linha</p>
            {selectedCategory && <Button type="button" variant="ghost" size="sm" onClick={() => onCategoryChange(null)}>Voltar às categorias</Button>}
          </div>
          {children.length === 0 ? (
            <p className="rounded-lg bg-[#F8FAFC] px-4 py-5 text-center text-sm text-[#64748B]">Esta linha não possui categorias com produtos vinculados.</p>
          ) : (
            <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
              {children.map((category) => (
                <button key={category.id} type="button" onClick={() => onCategoryChange(category.id)} className={`flex min-w-0 items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-sm transition ${selectedCategoryId === category.id ? "border-[#0A84FF] bg-[#0A84FF]/10 font-semibold text-[#0064D8]" : "border-[#E2E8F0] bg-white text-[#334155] hover:border-[#0A84FF]/40 hover:bg-[#0A84FF]/5"}`}>
                  <Folder className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{category.name}</span>
                  <span className="shrink-0 text-xs text-[#94A3B8]">{categoryProductIds.get(category.id)?.size ?? 0}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
