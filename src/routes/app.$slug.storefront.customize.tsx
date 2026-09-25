import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Save, Upload, X, ExternalLink, Copy, Check, Plus, Trash2, ChevronUp, ChevronDown, Search, GripVertical, ImageIcon } from "lucide-react";
import { DndContext, closestCenter, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useAuth } from "@/hooks/use-auth";
import { usePermission, PERMISSIONS } from "@/hooks/use-permission";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/app/$slug/storefront/customize")({
  head: () => ({ meta: [{ title: "Personalizar loja — Uvendedor" }] }),
  component: CustomizePage,
});

const MAX_LOGO_DIM = 512;
const DEFAULT_PRIMARY = "#0F172A";
const DEFAULT_ACCENT = "#2563EB";
const MAX_SECTIONS = 8;

type Product = { id: string; name: string; sku: string | null; price: number; image_url: string | null; brand: string | null; description: string | null };
type Section = { id: string; title: string; product_ids: string[]; position: number; _dirty?: boolean; _new?: boolean };

function fileToResizedDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Imagem inválida"));
      img.onload = () => {
        const scale = Math.min(1, MAX_LOGO_DIM / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Canvas indisponível"));
        ctx.drawImage(img, 0, 0, w, h);
        const mime = file.type === "image/png" ? "image/png" : "image/jpeg";
        resolve(canvas.toDataURL(mime, 0.9));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

function CustomizePage() {
  const { slug } = Route.useParams();
  const navigate = useNavigate();
  const { currentCompanyId, isOwner } = useAuth();
  const { allowed: canCustomize, ready: permReady } = usePermission(PERMISSIONS.CUSTOMIZE_STOREFRONT);
  const fileRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [form, setForm] = useState({
    name: "",
    slug: "",
    store_display_name: "",
    logo_url: "",
    primary_color: DEFAULT_PRIMARY,
    accent_color: DEFAULT_ACCENT,
    show_prices: true,
    store_default_stock_filter: "all" as "all" | "available",
  });
  const [slugStatus, setSlugStatus] = useState<"idle" | "checking" | "ok" | "taken" | "invalid">("idle");
  const [products, setProducts] = useState<Product[]>([]);
  const [sections, setSections] = useState<Section[]>([]);

  useEffect(() => {
    if (!currentCompanyId) return;
    (async () => {
      const [{ data: companyRow }, { data: sectionRows }] = await Promise.all([
        supabase.from("companies").select("name, slug, logo_url, primary_color, accent_color, store_display_name, show_prices, store_default_stock_filter" as any).eq("id", currentCompanyId).maybeSingle(),
        supabase.from("storefront_sections" as any).select("id, title, product_ids, position").eq("company_id", currentCompanyId).order("position"),
      ]);
      const data: any = companyRow;
      if (data) {
        setForm({
          name: data.name ?? "",
          slug: data.slug ?? "",
          store_display_name: data.store_display_name ?? "",
          logo_url: data.logo_url ?? "",
          primary_color: data.primary_color ?? DEFAULT_PRIMARY,
          accent_color: data.accent_color ?? DEFAULT_ACCENT,
          show_prices: data.show_prices ?? true,
          store_default_stock_filter: data.store_default_stock_filter === "available" ? "available" : "all",
        });
      }
      const sectionsList = ((sectionRows ?? []) as any[]).map((r) => ({ id: r.id, title: r.title, product_ids: r.product_ids ?? [], position: r.position }));
      setSections(sectionsList);

      // Carrega apenas os produtos referenciados nas seções (catálogo pode ser muito grande)
      const ids = Array.from(new Set(sectionsList.flatMap((s) => s.product_ids)));
      const fetched: Product[] = [];
      for (let i = 0; i < ids.length; i += 200) {
        const slice = ids.slice(i, i + 200);
        const { data: rows } = await supabase
          .from("products")
          .select("id, name, sku, price, image_url, brand, description")
          .eq("company_id", currentCompanyId)
          .in("id", slice);
        if (rows) fetched.push(...(rows as Product[]));
      }
      setProducts(fetched);
      setLoading(false);
    })();
  }, [currentCompanyId]);

  // Slug validation (debounced)
  useEffect(() => {
    if (!form.slug) return setSlugStatus("idle");
    if (!/^[a-z0-9-]{3,40}$/.test(form.slug)) return setSlugStatus("invalid");
    setSlugStatus("checking");
    const h = setTimeout(async () => {
      const { data } = await supabase
        .from("companies")
        .select("id")
        .eq("slug", form.slug)
        .neq("id", currentCompanyId ?? "")
        .maybeSingle();
      setSlugStatus(data ? "taken" : "ok");
    }, 400);
    return () => clearTimeout(h);
  }, [form.slug, currentCompanyId]);

  const storeUrl = typeof window !== "undefined" ? `${window.location.origin}/store/${form.slug || slug}` : "";
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const onPickLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast.error("Selecione uma imagem");
    setUploading(true);
    try {
      const dataUrl = await fileToResizedDataUrl(file);
      setForm((f) => ({ ...f, logo_url: dataUrl }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao processar imagem");
    } finally {
      setUploading(false);
    }
  };

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(storeUrl);
      setCopied(true);
      toast.success("Link copiado");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Não foi possível copiar");
    }
  };

  const addSection = () => {
    if (sections.length >= MAX_SECTIONS) return toast.error(`Limite de ${MAX_SECTIONS} seções`);
    setSections((s) => [...s, { id: `new-${Date.now()}`, title: "Nova seção", product_ids: [], position: s.length, _dirty: true, _new: true }]);
  };
  const updateSection = (id: string, patch: Partial<Section>) =>
    setSections((s) => s.map((sec) => (sec.id === id ? { ...sec, ...patch, _dirty: true } : sec)));
  const removeSection = async (id: string) => {
    const sec = sections.find((s) => s.id === id);
    if (!sec) return;
    if (!sec._new) {
      const { error } = await supabase.from("storefront_sections" as any).delete().eq("id", id);
      if (error) return toast.error(error.message);
    }
    setSections((s) => s.filter((x) => x.id !== id).map((x, i) => ({ ...x, position: i, _dirty: true })));
    toast.success("Seção removida");
  };
  const moveSection = (idx: number, dir: -1 | 1) => {
    setSections((s) => {
      const next = [...s];
      const j = idx + dir;
      if (j < 0 || j >= next.length) return s;
      [next[idx], next[j]] = [next[j], next[idx]];
      return next.map((x, i) => ({ ...x, position: i, _dirty: true }));
    });
  };
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    setSections((s) => {
      const oldIdx = s.findIndex((x) => x.id === active.id);
      const newIdx = s.findIndex((x) => x.id === over.id);
      if (oldIdx < 0 || newIdx < 0) return s;
      return arrayMove(s, oldIdx, newIdx).map((x, i) => ({ ...x, position: i, _dirty: true }));
    });
  };

  const saveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentCompanyId) return;
    if (slugStatus === "taken") return toast.error("Esse slug já está em uso");
    if (slugStatus === "invalid") return toast.error("Slug inválido (use letras, números e hífen, 3-40 caracteres)");

    setBusy(true);
    const { error: companyErr } = await supabase
      .from("companies")
      .update({
        name: form.name,
        slug: form.slug,
        logo_url: form.logo_url || null,
        store_display_name: form.store_display_name || null,
        primary_color: form.primary_color || null,
        accent_color: form.accent_color || null,
        show_prices: form.show_prices,
        store_default_stock_filter: form.store_default_stock_filter,
      } as any)
      .eq("id", currentCompanyId);
    if (companyErr) {
      setBusy(false);
      return toast.error(companyErr.message);
    }

    // Sections: upsert dirty ones
    for (const sec of sections) {
      if (!sec._dirty) continue;
      if (sec._new) {
        const { data, error } = await supabase
          .from("storefront_sections" as any)
          .insert({ company_id: currentCompanyId, title: sec.title, product_ids: sec.product_ids, position: sec.position })
          .select("id")
          .single();
        if (error) { setBusy(false); return toast.error(error.message); }
        sec.id = (data as any).id;
        sec._new = false;
      } else {
        const { error } = await supabase
          .from("storefront_sections" as any)
          .update({ title: sec.title, product_ids: sec.product_ids, position: sec.position })
          .eq("id", sec.id);
        if (error) { setBusy(false); return toast.error(error.message); }
      }
      sec._dirty = false;
    }
    setSections([...sections]);
    setBusy(false);
    toast.success("Personalização salva");
    if (form.slug && form.slug !== slug) {
      navigate({ to: "/app/$slug/storefront/customize", params: { slug: form.slug }, replace: true });
    }
  };

  if (!isOwner && !permReady) {
    return <div className="px-6 py-10 text-muted-foreground">Carregando...</div>;
  }
  if (!isOwner && !canCustomize) {
    return <div className="px-6 py-10 text-muted-foreground">Você não tem permissão para personalizar a loja.</div>;
  }
  if (loading) return <div className="px-6 py-10 text-muted-foreground">Carregando...</div>;

  const displayName = form.store_display_name || form.name || "Sua loja";

  return (
    <form onSubmit={saveAll} className="mx-auto w-full max-w-6xl space-y-6 p-4 md:p-8">
      <div className="flex items-center justify-between gap-3">
        <Link to="/app/$slug/storefront" params={{ slug }} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Voltar
        </Link>
        <a href={storeUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
          <ExternalLink className="h-4 w-4" /> Abrir loja
        </a>
      </div>

      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Personalização da loja</h1>
        <p className="text-sm text-muted-foreground">Edite identidade visual e organize a vitrine em seções de destaque.</p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        {/* Identity panel */}
        <div className="space-y-5 rounded-2xl border bg-card p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Identidade</h2>
          <Field label="Nome exibido na loja" hint="Se vazio, usa o nome fantasia da empresa.">
            <Input value={form.store_display_name} onChange={(e) => setForm((f) => ({ ...f, store_display_name: e.target.value }))} placeholder={form.name} />
          </Field>

          <Field label="URL pública da loja" hint="uvendedor.app/store/{slug}">
            <div className="flex overflow-hidden rounded-md border border-input">
              <span className="flex items-center bg-muted px-3 text-sm text-muted-foreground">/store/</span>
              <input
                value={form.slug}
                onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") }))}
                className="flex-1 bg-background px-3 py-2 text-sm outline-none"
                placeholder="minha-loja"
              />
            </div>
            <SlugFeedback status={slugStatus} />
          </Field>

          <Field label="Link final da loja">
            <div className="flex gap-2">
              <input readOnly value={storeUrl} className="flex-1 rounded-md border bg-background px-3 py-2 text-sm" onFocus={(e) => e.currentTarget.select()} />
              <Button type="button" variant="outline" onClick={onCopy} className="gap-2">
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? "Copiado" : "Copiar"}
              </Button>
            </div>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Cor primária">
              <ColorPicker value={form.primary_color} onChange={(v) => setForm((f) => ({ ...f, primary_color: v }))} />
            </Field>
            <Field label="Cor de destaque">
              <ColorPicker value={form.accent_color} onChange={(v) => setForm((f) => ({ ...f, accent_color: v }))} />
            </Field>
          </div>

          <Field label="Exibir preços na loja">
            <label className="flex cursor-pointer items-center gap-3 rounded-md border border-input bg-background px-3 py-2 text-sm">
              <input
                type="checkbox"
                checked={form.show_prices}
                onChange={(e) => setForm((f) => ({ ...f, show_prices: e.target.checked }))}
                className="h-4 w-4 accent-primary"
              />
              <span className="flex-1">
                {form.show_prices ? "Preços visíveis para os clientes" : "Preços ocultos — clientes não verão valores"}
              </span>
            </label>
          </Field>

          <Field label="Filtro padrão de estoque na loja" hint="Define o que o cliente vê ao abrir a busca. Ele pode alternar depois.">
            <div className="grid grid-cols-2 gap-2">
              <label className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm ${form.store_default_stock_filter === "all" ? "border-primary bg-primary/5" : "border-input bg-background"}`}>
                <input
                  type="radio"
                  name="store_default_stock_filter"
                  checked={form.store_default_stock_filter === "all"}
                  onChange={() => setForm((f) => ({ ...f, store_default_stock_filter: "all" }))}
                  className="h-4 w-4 accent-primary"
                />
                Todos os produtos
              </label>
              <label className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm ${form.store_default_stock_filter === "available" ? "border-primary bg-primary/5" : "border-input bg-background"}`}>
                <input
                  type="radio"
                  name="store_default_stock_filter"
                  checked={form.store_default_stock_filter === "available"}
                  onChange={() => setForm((f) => ({ ...f, store_default_stock_filter: "available" }))}
                  className="h-4 w-4 accent-primary"
                />
                Apenas disponíveis
              </label>
            </div>
          </Field>

          <Field label="Logo">
            <div className="flex items-center gap-4">
              <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-xl border border-dashed border-input bg-muted/30">
                {form.logo_url ? (
                  <img src={form.logo_url} alt="Logo" className="h-full w-full object-contain" />
                ) : (
                  <span className="text-xs text-muted-foreground">Sem logo</span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onPickLogo} />
                <Button type="button" variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading} className="gap-2">
                  <Upload className="h-4 w-4" /> {uploading ? "Processando..." : form.logo_url ? "Trocar" : "Enviar"}
                </Button>
                {form.logo_url && (
                  <Button type="button" variant="ghost" onClick={() => setForm((f) => ({ ...f, logo_url: "" }))} className="gap-2 text-destructive">
                    <X className="h-4 w-4" /> Remover
                  </Button>
                )}
              </div>
            </div>
          </Field>
        </div>

        {/* Live preview */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-muted-foreground">Preview ao vivo</h2>
            <span className="text-[11px] text-muted-foreground">atualiza conforme você edita</span>
          </div>
          <div className="overflow-hidden rounded-2xl border bg-background shadow-sm">
            <div className="flex items-center justify-between gap-4 border-b px-5 py-4" style={{ backgroundColor: form.primary_color, color: "#fff" }}>
              <div className="flex min-w-0 items-center gap-3">
                {form.logo_url && <img src={form.logo_url} alt="" className="h-10 w-10 shrink-0 rounded object-cover bg-white/10" />}
                <span className="truncate text-lg font-bold">{displayName}</span>
              </div>
              <span className="shrink-0 rounded-full px-3 py-1 text-xs font-medium" style={{ backgroundColor: form.accent_color, color: "#fff" }}>
                WhatsApp
              </span>
            </div>
            <div className="space-y-5 p-5">
              <div className="rounded-full border bg-muted/30 px-4 py-2 text-sm text-muted-foreground">Buscar produtos...</div>
              {sections.length === 0 ? (
                <p className="text-xs text-muted-foreground">Adicione seções abaixo para exibir produtos em destaque.</p>
              ) : (
                sections.map((sec) => {
                  const items = sec.product_ids.map((id) => productById.get(id)).filter(Boolean) as Product[];
                  return (
                    <div key={sec.id} className="space-y-2">
                      <h3 className="text-sm font-semibold" style={{ color: form.primary_color }}>{sec.title || "Sem título"}</h3>
                      {items.length === 0 ? (
                        <p className="text-[11px] text-muted-foreground">Sem produtos.</p>
                      ) : (
                        <div className="grid grid-cols-3 gap-2">
                          {items.slice(0, 6).map((p) => (
                            <div key={p.id} className="rounded border p-2 text-[11px]">
                              <div className="mb-1 h-12 overflow-hidden rounded bg-muted/40">
                                {p.image_url && <img src={p.image_url} alt="" className="h-full w-full object-cover" />}
                              </div>
                              <div className="truncate font-medium">{p.name}</div>
                              {form.show_prices && (
                                <div className="font-semibold" style={{ color: form.accent_color }}>R$ {Number(p.price).toFixed(2)}</div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Sections manager */}
      <div className="space-y-4 rounded-2xl border bg-card p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Seções da vitrine</h2>
            <p className="text-xs text-muted-foreground">Crie até {MAX_SECTIONS} seções de destaque com produtos escolhidos manualmente.</p>
          </div>
          <Button type="button" variant="outline" onClick={addSection} disabled={sections.length >= MAX_SECTIONS} className="gap-2">
            <Plus className="h-4 w-4" /> Nova seção
          </Button>
        </div>

        {sections.length === 0 ? (
          <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            Nenhuma seção ainda. Clique em "Nova seção" para começar.
          </div>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={sections.map((s) => s.id)} strategy={verticalListSortingStrategy}>
              <div className="space-y-3">
                {sections.map((sec, idx) => (
                  <SectionEditor
                    key={sec.id}
                    section={sec}
                    products={products}
                    companyId={currentCompanyId}
                    isFirst={idx === 0}
                    isLast={idx === sections.length - 1}
                    onChange={(patch) => updateSection(sec.id, patch)}
                    onRemove={() => removeSection(sec.id)}
                    onMoveUp={() => moveSection(idx, -1)}
                    onMoveDown={() => moveSection(idx, 1)}
                    onDiscoverProducts={(items) => setProducts((prev) => {
                      const map = new Map(prev.map((p) => [p.id, p]));
                      for (const it of items) if (!map.has(it.id)) map.set(it.id, it);
                      return Array.from(map.values());
                    })}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        )}
      </div>

      <div className="sticky bottom-4 z-10 flex justify-end">
        <Button type="submit" disabled={busy} className="gap-2 shadow-lg">
          <Save className="h-4 w-4" /> {busy ? "Salvando..." : "Salvar personalização"}
        </Button>
      </div>
    </form>
  );
}

function SectionEditor({
  section, products, companyId, isFirst, isLast, onChange, onRemove, onMoveUp, onMoveDown, onDiscoverProducts,
}: {
  section: Section; products: Product[]; companyId: string | null; isFirst: boolean; isLast: boolean;
  onChange: (patch: Partial<Section>) => void;
  onRemove: () => void; onMoveUp: () => void; onMoveDown: () => void;
  onDiscoverProducts: (items: Product[]) => void;
}) {
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [available, setAvailable] = useState<Product[]>([]);
  const [searching, setSearching] = useState(false);
  const selectedSet = useMemo(() => new Set(section.product_ids), [section.product_ids]);
  const selected = useMemo(
    () => section.product_ids.map((id) => products.find((p) => p.id === id)).filter(Boolean) as Product[],
    [section.product_ids, products],
  );

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!companyId || !debounced) { setAvailable([]); return; }
    let cancelled = false;
    setSearching(true);
    const tokens = debounced.split(/\s+/).filter(Boolean);
    (async () => {
      let req = supabase
        .from("products")
        .select("id, name, sku, price, image_url, brand, description")
        .eq("company_id", companyId)
        .eq("hidden" as any, false);
      for (const tok of tokens) {
        const safe = tok.replace(/[,()]/g, " ");
        req = req.or(`name.ilike.%${safe}%,sku.ilike.%${safe}%,brand.ilike.%${safe}%,description.ilike.%${safe}%`);
      }
      const { data } = await req.order("name").limit(100);
      if (cancelled) return;
      setAvailable(((data as Product[]) ?? []).filter((p) => !selectedSet.has(p.id)));
      setSearching(false);
    })();
    return () => { cancelled = true; };
  }, [debounced, companyId, selectedSet]);

  const toggle = (id: string) => {
    const inSel = selectedSet.has(id);
    if (!inSel) {
      const p = available.find((x) => x.id === id);
      if (p) onDiscoverProducts([p]);
    }
    onChange({ product_ids: inSel ? section.product_ids.filter((x) => x !== id) : [...section.product_ids, id] });
  };
  const moveProduct = (idx: number, dir: -1 | 1) => {
    const next = [...section.product_ids];
    const j = idx + dir;
    if (j < 0 || j >= next.length) return;
    [next[idx], next[j]] = [next[j], next[idx]];
    onChange({ product_ids: next });
  };

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: section.id });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} className="rounded-lg border bg-background p-4">
      <div className="mb-3 flex items-center gap-2">
        <button type="button" {...attributes} {...listeners} className="cursor-grab touch-none rounded p-1 text-muted-foreground hover:bg-muted active:cursor-grabbing" title="Arrastar para reordenar" aria-label="Arrastar seção">
          <GripVertical className="h-4 w-4" />
        </button>
        <Input value={section.title} onChange={(e) => onChange({ title: e.target.value })} placeholder="Título da seção" className="flex-1" />
        <Button type="button" size="icon" variant="ghost" onClick={onMoveUp} disabled={isFirst} title="Mover para cima"><ChevronUp className="h-4 w-4" /></Button>
        <Button type="button" size="icon" variant="ghost" onClick={onMoveDown} disabled={isLast} title="Mover para baixo"><ChevronDown className="h-4 w-4" /></Button>
        <Button type="button" size="icon" variant="ghost" onClick={onRemove} className="text-destructive" title="Remover seção"><Trash2 className="h-4 w-4" /></Button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <Label className="mb-1.5 block text-xs">Selecionados ({selected.length})</Label>
          {selected.length === 0 ? (
            <p className="rounded border border-dashed p-3 text-xs text-muted-foreground">Nenhum produto. Escolha na lista ao lado.</p>
          ) : (
            <ul className="max-h-64 space-y-1 overflow-auto rounded border p-2">
              {selected.map((p, i) => (
                <li key={p.id} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted/50">
                  <span className="w-5 shrink-0 text-center text-[11px] text-muted-foreground">{i + 1}</span>
                  <span className="flex-1 truncate">{p.name}</span>
                  <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => moveProduct(i, -1)} disabled={i === 0}><ChevronUp className="h-3.5 w-3.5" /></button>
                  <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => moveProduct(i, 1)} disabled={i === selected.length - 1}><ChevronDown className="h-3.5 w-3.5" /></button>
                  <button type="button" className="text-destructive" onClick={() => toggle(p.id)}><X className="h-3.5 w-3.5" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <Label className="mb-1.5 block text-xs">Adicionar produtos</Label>
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nome, SKU, marca ou descrição" className="pl-8" />
          </div>
          {!search.trim() ? (
            <p className="rounded border border-dashed p-3 text-xs text-muted-foreground">Digite para buscar produtos.</p>
          ) : searching ? (
            <p className="rounded border border-dashed p-3 text-xs text-muted-foreground">Buscando...</p>
          ) : available.length === 0 ? (
            <p className="rounded border border-dashed p-3 text-xs text-muted-foreground">Nenhum produto encontrado.</p>
          ) : (
            <ul className="max-h-64 space-y-1 overflow-auto rounded border p-2">
              {available.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => toggle(p.id)} className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-muted/50">
                    <Plus className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="flex-1 truncate">{p.name}</span>
                    {p.sku && <span className="text-[11px] text-muted-foreground">{p.sku}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function PlaceholderLogo({ size = 48 }: { size?: number }) {
  return (
    <div
      className="flex items-center justify-center rounded border border-dashed border-muted-foreground/20 bg-muted/20"
      style={{ width: size, height: size }}
    >
      <ImageIcon className="text-muted-foreground/30" style={{ width: size * 0.4, height: size * 0.4 }} />
    </div>
  );
}

function ColorPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center gap-2">
      <input
        type="color"
        value={value || "#000000"}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-12 cursor-pointer rounded border border-input bg-background"
      />
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder="#0F172A" className="font-mono" />
    </div>
  );
}

function SlugFeedback({ status }: { status: "idle" | "checking" | "ok" | "taken" | "invalid" }) {
  if (status === "idle") return null;
  const map = {
    checking: { text: "Verificando...", className: "text-muted-foreground" },
    ok: { text: "Disponível ✓", className: "text-emerald-600" },
    taken: { text: "Slug já está em uso", className: "text-destructive" },
    invalid: { text: "Use 3-40 caracteres: letras, números, hífen", className: "text-destructive" },
  } as const;
  return <p className={`text-xs ${map[status].className}`}>{map[status].text}</p>;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
