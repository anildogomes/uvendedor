import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  GripVertical,
  Image as ImageIcon,
  Link2,
  Loader2,
  Palette,
  Plus,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Store,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useAuth } from "@/hooks/use-auth";
import { usePermission, PERMISSIONS } from "@/hooks/use-permission";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const MAX_LOGO_DIMENSION = 512;
const DEFAULT_PRIMARY = "#0F172A";
const DEFAULT_ACCENT = "#2563EB";
const MAX_SECTIONS = 8;

type Product = {
  id: string;
  name: string;
  sku: string | null;
  price: number;
  image_url: string | null;
  brand: string | null;
  description: string | null;
};

type StoreSection = {
  id: string;
  title: string;
  product_ids: string[];
  position: number;
  dirty?: boolean;
  isNew?: boolean;
};

type StoreForm = {
  name: string;
  slug: string;
  store_display_name: string;
  logo_url: string;
  primary_color: string;
  accent_color: string;
  show_prices: boolean;
  store_default_stock_filter: "all" | "available";
};

type SlugStatus = "idle" | "checking" | "ok" | "taken" | "invalid";

const initialForm: StoreForm = {
  name: "",
  slug: "",
  store_display_name: "",
  logo_url: "",
  primary_color: DEFAULT_PRIMARY,
  accent_color: DEFAULT_ACCENT,
  show_prices: true,
  store_default_stock_filter: "all",
};

function resizeImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Não foi possível ler a imagem."));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("Selecione uma imagem válida."));
      image.onload = () => {
        const scale = Math.min(1, MAX_LOGO_DIMENSION / Math.max(image.width, image.height));
        const width = Math.max(1, Math.round(image.width * scale));
        const height = Math.max(1, Math.round(image.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) return reject(new Error("Não foi possível processar a imagem."));
        context.drawImage(image, 0, 0, width, height);
        const mime = file.type === "image/png" ? "image/png" : "image/jpeg";
        resolve(canvas.toDataURL(mime, 0.9));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function StorefrontCustomizePage({ slug }: { slug: string }) {
  const navigate = useNavigate();
  const { currentCompanyId, isOwner } = useAuth();
  const { allowed: canCustomize, ready: permissionReady } = usePermission(
    PERMISSIONS.CUSTOMIZE_STOREFRONT,
  );
  const logoInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [processingLogo, setProcessingLogo] = useState(false);
  const [copied, setCopied] = useState(false);
  const [form, setForm] = useState<StoreForm>(initialForm);
  const [products, setProducts] = useState<Product[]>([]);
  const [sections, setSections] = useState<StoreSection[]>([]);
  const [slugStatus, setSlugStatus] = useState<SlugStatus>("idle");

  useEffect(() => {
    if (!currentCompanyId) return;
    let cancelled = false;

    (async () => {
      const [{ data: company }, { data: sectionRows }] = await Promise.all([
        supabase
          .from("companies")
          .select(
            "name, slug, logo_url, primary_color, accent_color, store_display_name, show_prices, store_default_stock_filter",
          )
          .eq("id", currentCompanyId)
          .maybeSingle(),
        supabase
          .from("storefront_sections")
          .select("id, title, product_ids, position")
          .eq("company_id", currentCompanyId)
          .order("position"),
      ]);

      if (cancelled) return;
      if (company) {
        setForm({
          name: company.name ?? "",
          slug: company.slug ?? "",
          store_display_name: company.store_display_name ?? "",
          logo_url: company.logo_url ?? "",
          primary_color: company.primary_color ?? DEFAULT_PRIMARY,
          accent_color: company.accent_color ?? DEFAULT_ACCENT,
          show_prices: company.show_prices ?? true,
          store_default_stock_filter:
            company.store_default_stock_filter === "available" ? "available" : "all",
        });
      }

      const loadedSections = (sectionRows ?? []).map((section) => ({
        id: section.id,
        title: section.title,
        product_ids: section.product_ids ?? [],
        position: section.position,
      }));
      setSections(loadedSections);

      const productIds = Array.from(
        new Set(loadedSections.flatMap((section) => section.product_ids)),
      );
      const fetchedProducts: Product[] = [];
      for (let index = 0; index < productIds.length; index += 200) {
        const { data: productRows } = await supabase
          .from("products")
          .select("id, name, sku, price, image_url, brand, description")
          .eq("company_id", currentCompanyId)
          .in("id", productIds.slice(index, index + 200));
        if (productRows) fetchedProducts.push(...(productRows as Product[]));
      }
      if (!cancelled) {
        setProducts(fetchedProducts);
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [currentCompanyId]);

  useEffect(() => {
    if (!form.slug) {
      setSlugStatus("idle");
      return;
    }
    if (!/^[a-z0-9-]{3,40}$/.test(form.slug)) {
      setSlugStatus("invalid");
      return;
    }

    setSlugStatus("checking");
    const timer = window.setTimeout(async () => {
      const { data } = await supabase
        .from("companies")
        .select("id")
        .eq("slug", form.slug)
        .neq("id", currentCompanyId ?? "")
        .maybeSingle();
      setSlugStatus(data ? "taken" : "ok");
    }, 400);
    return () => window.clearTimeout(timer);
  }, [form.slug, currentCompanyId]);

  const storeUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/store/${form.slug || slug}`
      : "";
  const displayName = form.store_display_name || form.name || "Sua loja";
  const productMap = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products],
  );

  const patchForm = (patch: Partial<StoreForm>) =>
    setForm((current) => ({ ...current, ...patch }));

  const handleLogo = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Selecione um arquivo de imagem.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("A imagem deve ter no máximo 5 MB.");
      return;
    }

    setProcessingLogo(true);
    try {
      patchForm({ logo_url: await resizeImage(file) });
      toast.success("Logo adicionada à prévia. Salve para publicar.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao processar a logo.");
    } finally {
      setProcessingLogo(false);
    }
  };

  const copyStoreUrl = async () => {
    try {
      await navigator.clipboard.writeText(storeUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Não foi possível copiar o endereço.");
    }
  };

  const addSection = () => {
    if (sections.length >= MAX_SECTIONS) {
      toast.error(`Você pode criar até ${MAX_SECTIONS} seções.`);
      return;
    }
    setSections((current) => [
      ...current,
      {
        id: `new-${Date.now()}`,
        title: "Nova coleção",
        product_ids: [],
        position: current.length,
        dirty: true,
        isNew: true,
      },
    ]);
  };

  const updateSection = (id: string, patch: Partial<StoreSection>) => {
    setSections((current) =>
      current.map((section) =>
        section.id === id ? { ...section, ...patch, dirty: true } : section,
      ),
    );
  };

  const removeSection = async (id: string) => {
    const section = sections.find((item) => item.id === id);
    if (!section) return;
    if (!section.isNew) {
      const { error } = await supabase
        .from("storefront_sections")
        .delete()
        .eq("id", id)
        .eq("company_id", currentCompanyId ?? "");
      if (error) {
        toast.error(error.message);
        return;
      }
    }
    setSections((current) =>
      current
        .filter((item) => item.id !== id)
        .map((item, index) => ({ ...item, position: index })),
    );
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const reorderSections = (event: DragEndEvent) => {
    if (!event.over || event.active.id === event.over.id) return;
    setSections((current) => {
      const oldIndex = current.findIndex((item) => item.id === event.active.id);
      const newIndex = current.findIndex((item) => item.id === event.over?.id);
      if (oldIndex < 0 || newIndex < 0) return current;
      return arrayMove(current, oldIndex, newIndex).map((item, index) => ({
        ...item,
        position: index,
        dirty: true,
      }));
    });
  };

  const saveAll = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!currentCompanyId) return;
    if (slugStatus === "taken") return toast.error("Esse endereço já está em uso.");
    if (slugStatus === "invalid") {
      return toast.error("Use de 3 a 40 caracteres com letras, números e hífen.");
    }

    setSaving(true);
    const { error: companyError } = await supabase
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
      })
      .eq("id", currentCompanyId);

    if (companyError) {
      setSaving(false);
      toast.error(companyError.message);
      return;
    }

    const savedSections = [...sections];
    for (const section of savedSections) {
      if (!section.dirty) continue;
      if (section.isNew) {
        const { data, error } = await supabase
          .from("storefront_sections")
          .insert({
            company_id: currentCompanyId,
            title: section.title,
            product_ids: section.product_ids,
            position: section.position,
          })
          .select("id")
          .single();
        if (error) {
          setSaving(false);
          toast.error(error.message);
          return;
        }
        section.id = data.id;
        section.isNew = false;
      } else {
        const { error } = await supabase
          .from("storefront_sections")
          .update({
            title: section.title,
            product_ids: section.product_ids,
            position: section.position,
          })
          .eq("id", section.id);
        if (error) {
          setSaving(false);
          toast.error(error.message);
          return;
        }
      }
      section.dirty = false;
    }

    setSections(savedSections);
    setSaving(false);
    toast.success("Personalização publicada com sucesso.");
    if (form.slug && form.slug !== slug) {
      navigate({ to: "/app/$slug/storefront/customize", params: { slug: form.slug }, replace: true });
    }
  };

  if (!isOwner && !permissionReady) {
    return <PageState message="Carregando permissões..." />;
  }
  if (!isOwner && !canCustomize) {
    return <PageState message="Você não tem permissão para personalizar a loja." />;
  }
  if (loading) return <PageState message="Preparando sua vitrine..." />;

  return (
    <form onSubmit={saveAll} className="min-h-full bg-[#F5F5F7] pb-28">
      <div className="mx-auto w-full max-w-[1440px] px-4 py-5 sm:px-6 lg:px-10 lg:py-8">
        <div className="mb-7 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span>Loja virtual</span>
            <ChevronRight className="h-3.5 w-3.5" />
            <span className="font-medium text-foreground">Personalização</span>
          </div>
          <a
            href={storeUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 items-center gap-2 rounded-full border bg-white px-4 text-sm font-medium shadow-sm transition hover:bg-zinc-50"
          >
            Ver loja <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        <header className="mb-8 max-w-3xl">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-zinc-600 shadow-sm ring-1 ring-black/5">
            <Sparkles className="h-3.5 w-3.5" /> Personalização da vitrine
          </div>
          <h1 className="text-3xl font-semibold tracking-[-0.035em] text-zinc-950 sm:text-4xl">
            Sua loja, do seu jeito.
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-zinc-500 sm:text-base">
            Ajuste a identidade da loja e escolha os produtos que recebem mais destaque. A prévia atualiza enquanto você edita.
          </p>
        </header>

        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_390px]">
          <div className="space-y-6">
            <Panel icon={<Store />} eyebrow="Presença da loja" title="Identidade e endereço">
              <div className="grid gap-5 md:grid-cols-2">
                <Field label="Nome exibido" hint="Nome que os clientes verão no topo da loja.">
                  <Input
                    value={form.store_display_name}
                    onChange={(event) => patchForm({ store_display_name: event.target.value })}
                    placeholder={form.name || "Minha loja"}
                    className="h-11 rounded-xl border-zinc-200 bg-zinc-50/50"
                  />
                </Field>
                <Field label="Endereço público" hint="Usado para abrir a loja virtual.">
                  <div className="flex h-11 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50/50 focus-within:border-zinc-400">
                    <span className="flex items-center border-r px-3 text-xs text-zinc-400">/store/</span>
                    <input
                      value={form.slug}
                      onChange={(event) =>
                        patchForm({
                          slug: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""),
                        })
                      }
                      className="min-w-0 flex-1 bg-transparent px-3 text-sm outline-none"
                      placeholder="minha-loja"
                    />
                  </div>
                  <SlugFeedback status={slugStatus} />
                </Field>
              </div>

              <div className="mt-5 rounded-2xl bg-zinc-50 p-3 sm:flex sm:items-center sm:gap-3">
                <Link2 className="mb-2 h-4 w-4 shrink-0 text-zinc-400 sm:mb-0" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs text-zinc-400">Link da loja</p>
                  <p className="truncate text-sm font-medium text-zinc-700">{storeUrl}</p>
                </div>
                <Button type="button" variant="ghost" onClick={copyStoreUrl} className="mt-2 rounded-xl sm:mt-0">
                  {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                  {copied ? "Copiado" : "Copiar"}
                </Button>
              </div>

              <LogoEditor
                logoUrl={form.logo_url}
                processing={processingLogo}
                inputRef={logoInputRef}
                onSelect={handleLogo}
                onRemove={() => patchForm({ logo_url: "" })}
              />
            </Panel>

            <Panel icon={<Palette />} eyebrow="Aparência" title="Cores e experiência">
              <div className="grid gap-5 md:grid-cols-2">
                <Field label="Cor principal" hint="Usada nos títulos e áreas de destaque.">
                  <ColorControl value={form.primary_color} onChange={(value) => patchForm({ primary_color: value })} />
                </Field>
                <Field label="Cor de destaque" hint="Usada em botões, preços e Chamadas.">
                  <ColorControl value={form.accent_color} onChange={(value) => patchForm({ accent_color: value })} />
                </Field>
              </div>

              <div className="mt-5 divide-y rounded-2xl border border-zinc-200">
                <div className="flex items-center justify-between gap-5 p-4">
                  <div>
                    <p className="text-sm font-medium text-zinc-900">Exibir preços</p>
                    <p className="mt-0.5 text-xs leading-5 text-zinc-500">Oculta ou mostra os valores na vitrine.</p>
                  </div>
                  <Switch checked={form.show_prices} onCheckedChange={(checked) => patchForm({ show_prices: checked })} />
                </div>
                <div className="p-4">
                  <p className="text-sm font-medium text-zinc-900">Filtro inicial de estoque</p>
                  <p className="mt-0.5 text-xs leading-5 text-zinc-500">Define quais produtos aparecem primeiro na loja.</p>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <ChoiceButton
                      active={form.store_default_stock_filter === "all"}
                      title="Todos os produtos"
                      description="Mostra disponíveis e esgotados"
                      onClick={() => patchForm({ store_default_stock_filter: "all" })}
                    />
                    <ChoiceButton
                      active={form.store_default_stock_filter === "available"}
                      title="Somente disponíveis"
                      description="Prioriza itens com estoque"
                      onClick={() => patchForm({ store_default_stock_filter: "available" })}
                    />
                  </div>
                </div>
              </div>
            </Panel>

            <Panel icon={<SlidersHorizontal />} eyebrow="Destaques" title="Seções da vitrine" count={sections.length}>
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <p className="max-w-xl text-sm leading-6 text-zinc-500">
                  Crie coleções e arraste para escolher a ordem em que elas aparecem na loja.
                </p>
                <Button type="button" onClick={addSection} disabled={sections.length >= MAX_SECTIONS} className="rounded-full bg-zinc-950 px-4 text-white hover:bg-zinc-800">
                  <Plus className="h-4 w-4" /> Nova seção
                </Button>
              </div>

              {sections.length === 0 ? (
                <button type="button" onClick={addSection} className="flex w-full flex-col items-center rounded-3xl border border-dashed border-zinc-300 px-6 py-12 text-center transition hover:border-zinc-400 hover:bg-zinc-50">
                  <span className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-zinc-100"><Plus className="h-5 w-5" /></span>
                  <span className="font-medium text-zinc-900">Crie sua primeira seção</span>
                  <span className="mt-1 text-sm text-zinc-500">Reúna produtos relacionados e destaque o que importa.</span>
                </button>
              ) : (
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={reorderSections}>
                  <SortableContext items={sections.map((section) => section.id)} strategy={verticalListSortingStrategy}>
                    <div className="space-y-3">
                      {sections.map((section, index) => (
                        <SectionEditor
                          key={section.id}
                          section={section}
                          index={index}
                          products={products}
                          productMap={productMap}
                          companyId={currentCompanyId}
                          onChange={(patch) => updateSection(section.id, patch)}
                          onRemove={() => removeSection(section.id)}
                          onDiscover={(items) =>
                            setProducts((current) => {
                              const next = new Map(current.map((product) => [product.id, product]));
                              for (const item of items) if (!next.has(item.id)) next.set(item.id, item);
                              return Array.from(next.values());
                            })
                          }
                        />
                      ))}
                    </div>
                  </SortableContext>
                </DndContext>
              )}
            </Panel>
          </div>

          <aside className="sticky top-6 space-y-3">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2 text-sm font-medium text-zinc-800"><Eye className="h-4 w-4" /> Prévia</div>
              <span className="text-xs text-zinc-400">Atualização automática</span>
            </div>
            <div className="overflow-hidden rounded-[2rem] border border-zinc-200 bg-white p-2 shadow-[0_24px_70px_rgba(0,0,0,0.12)]">
              <div className="overflow-hidden rounded-[1.55rem] border border-zinc-100 bg-white">
                <div className="flex items-center justify-between px-4 py-4 text-white" style={{ backgroundColor: form.primary_color }}>
                  <div className="flex min-w-0 items-center gap-2.5">
                    {form.logo_url ? (
                      <img src={form.logo_url} alt="" className="h-9 w-9 rounded-xl bg-white object-contain p-1" />
                    ) : (
                      <span className="grid h-9 w-9 place-items-center rounded-xl bg-white/15"><ImageIcon className="h-4 w-4" /></span>
                    )}
                    <span className="truncate text-sm font-semibold">{displayName}</span>
                  </div>
                  <span className="rounded-full px-2.5 py-1 text-[10px] font-medium" style={{ backgroundColor: form.accent_color }}>WhatsApp</span>
                </div>
                <div className="p-4">
                  <div className="mb-5 rounded-xl bg-zinc-100 px-3 py-2.5 text-xs text-zinc-400">Buscar produtos...</div>
                  <div className="space-y-6">
                    {sections.length === 0 ? (
                      <div className="rounded-2xl border border-dashed py-10 text-center text-xs text-zinc-400">Adicione uma seção para iniciar a prévia.</div>
                    ) : sections.map((section) => {
                      const items = section.product_ids.map((id) => productMap.get(id)).filter(Boolean) as Product[];
                      return (
                        <div key={section.id}>
                          <h3 className="mb-2 text-xs font-semibold" style={{ color: form.primary_color }}>{section.title || "Sem título"}</h3>
                          {items.length === 0 ? (
                            <div className="grid grid-cols-3 gap-2">
                              {[0, 1, 2].map((item) => <div key={item} className="aspect-square rounded-xl bg-zinc-50" />)}
                            </div>
                          ) : (
                            <div className="grid grid-cols-3 gap-2">
                              {items.slice(0, 6).map((product) => (
                                <div key={product.id} className="overflow-hidden rounded-xl border border-zinc-100">
                                  <div className="aspect-square bg-zinc-50">
                                    {product.image_url && <img src={product.image_url} alt="" className="h-full w-full object-cover" />}
                                  </div>
                                  <div className="p-2">
                                    <p className="truncate text-[10px] font-medium text-zinc-700">{product.name}</p>
                                    {form.show_prices && <p className="mt-1 text-[10px] font-semibold" style={{ color: form.accent_color }}>R$ {Number(product.price).toFixed(2)}</p>}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
            <p className="px-3 text-center text-[11px] leading-5 text-zinc-400">A prévia representa a versão que será publicada ao salvar.</p>
          </aside>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-black/5 bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-10">
          <div className="hidden text-xs text-zinc-500 sm:block">As alterações entram no ar somente depois que você salvar.</div>
          <Button type="submit" disabled={saving} className="ml-auto h-11 min-w-40 rounded-full bg-zinc-950 px-6 text-white shadow-lg hover:bg-zinc-800">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {saving ? "Publicando..." : "Publicar alterações"}
          </Button>
        </div>
      </div>
    </form>
  );
}

function PageState({ message }: { message: string }) {
  return <div className="grid min-h-[60vh] place-items-center text-sm text-muted-foreground">{message}</div>;
}

function Panel({ icon, eyebrow, title, count, children }: { icon: React.ReactNode; eyebrow: string; title: string; count?: number; children: React.ReactNode }) {
  return (
    <section className="rounded-[2rem] border border-zinc-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] sm:p-7">
      <div className="mb-6 flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-zinc-100 text-zinc-700">{icon}</span>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">{eyebrow}</p>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-zinc-950">{title}</h2>
            {count !== undefined && <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-500">{count}/{MAX_SECTIONS}</span>}
          </div>
        </div>
      </div>
      {children}
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-zinc-800">{label}</span>
      <span className="ml-2 text-xs text-zinc-400">{hint}</span>
      <div className="mt-2">{children}</div>
    </label>
  );
}

function LogoEditor({ logoUrl, processing, inputRef, onSelect, onRemove }: { logoUrl: string; processing: boolean; inputRef: React.RefObject<HTMLInputElement | null>; onSelect: (event: React.ChangeEvent<HTMLInputElement>) => void; onRemove: () => void }) {
  return (
    <div className="mt-5 flex flex-wrap items-center gap-4 rounded-2xl border border-zinc-200 p-4">
      <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-2xl bg-zinc-50 ring-1 ring-zinc-100">
        {logoUrl ? <img src={logoUrl} alt="Logo da loja" className="h-full w-full object-contain p-2" /> : <ImageIcon className="h-6 w-6 text-zinc-300" />}
      </div>
      <div className="min-w-[220px] flex-1">
        <p className="text-sm font-medium text-zinc-900">Logo da loja</p>
        <p className="mt-0.5 text-xs leading-5 text-zinc-500">PNG, JPG ou WebP com até 5 MB.</p>
      </div>
      <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onSelect} />
      <Button type="button" variant="outline" onClick={() => inputRef.current?.click()} disabled={processing} className="rounded-xl">
        {processing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
        {logoUrl ? "Trocar logo" : "Enviar logo"}
      </Button>
      {logoUrl && (
        <Button type="button" variant="ghost" onClick={onRemove} className="h-9 w-9 rounded-xl text-zinc-400 hover:text-red-600" aria-label="Remover logo"><X className="h-4 w-4" /></Button>
      )}
    </div>
  );
}

function ColorControl({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="flex h-11 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50/50 focus-within:border-zinc-400">
      <label className="relative flex w-14 shrink-0 cursor-pointer items-center justify-center border-r bg-white">
        <span className="h-6 w-6 rounded-full shadow-sm ring-1 ring-black/10" style={{ backgroundColor: value || "#000000" }} />
        <input type="color" value={value || "#000000"} onChange={(event) => onChange(event.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />
      </label>
      <input value={value} onChange={(event) => onChange(event.target.value)} className="min-w-0 flex-1 bg-transparent px-3 font-mono text-xs uppercase outline-none" />
    </div>
  );
}

function ChoiceButton({ active, title, description, onClick }: { active: boolean; title: string; description: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn("rounded-xl border p-3 text-left transition", active ? "border-zinc-900 bg-zinc-950 text-white" : "border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50")}>
      <div className="flex items-center gap-2 text-xs font-medium">{active && <Check className="h-3.5 w-3.5" />}{title}</div>
      <p className={cn("mt-1 text-[11px]", active ? "text-white/60" : "text-zinc-400")}>{description}</p>
    </button>
  );
}

function SlugFeedback({ status }: { status: SlugStatus }) {
  if (status === "idle") return null;
  const content = {
    checking: ["Verificando endereço...", "text-zinc-400"],
    ok: ["Endereço disponível", "text-emerald-600"],
    taken: ["Endereço já está em uso", "text-red-600"],
    invalid: ["Use de 3 a 40 caracteres válidos", "text-red-600"],
  }[status];
  return <p className={cn("mt-1.5 text-[11px]", content[1])}>{content[0]}</p>;
}

function SectionEditor({ section, index, products, productMap, companyId, onChange, onRemove, onDiscover }: { section: StoreSection; index: number; products: Product[]; productMap: Map<string, Product>; companyId: string | null; onChange: (patch: Partial<StoreSection>) => void; onRemove: () => void; onDiscover: (products: Product[]) => void }) {
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [available, setAvailable] = useState<Product[]>([]);
  const [searching, setSearching] = useState(false);
  const selectedIds = useMemo(() => new Set(section.product_ids), [section.product_ids]);
  const selected = useMemo(() => section.product_ids.map((id) => productMap.get(id)).filter(Boolean) as Product[], [section.product_ids, productMap]);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: section.id });

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!companyId || !debounced) { setAvailable([]); return; }
    let cancelled = false;
    setSearching(true);
    const safe = debounced.replace(/[,()%]/g, " ");
    (async () => {
      const { data } = await supabase
        .from("products")
        .select("id, name, sku, price, image_url, brand, description")
        .eq("company_id", companyId)
        .eq("hidden", false)
        .or(`name.ilike.%${safe}%,sku.ilike.%${safe}%,brand.ilike.%${safe}%,description.ilike.%${safe}%`)
        .order("name")
        .limit(40);
      if (cancelled) return;
      setAvailable(((data as Product[]) ?? []).filter((product) => !selectedIds.has(product.id)));
      setSearching(false);
    })();
    return () => { cancelled = true; };
  }, [companyId, debounced, selectedIds]);

  const toggleProduct = (product: Product) => {
    const selectedAlready = selectedIds.has(product.id);
    if (!selectedAlready) onDiscover([product]);
    onChange({ product_ids: selectedAlready ? section.product_ids.filter((id) => id !== product.id) : [...section.product_ids, product.id] });
  };

  return (
    <article ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.65 : 1 }} className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <button type="button" {...attributes} {...listeners} className="cursor-grab touch-none rounded-lg p-2 text-zinc-300 transition hover:bg-zinc-50 hover:text-zinc-600 active:cursor-grabbing" aria-label={`Reordenar ${section.title}`}><GripVertical className="h-4 w-4" /></button>
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-zinc-100 text-[11px] font-medium text-zinc-500">{index + 1}</span>
        <Input value={section.title} onChange={(event) => onChange({ title: event.target.value })} className="h-10 flex-1 border-0 bg-transparent px-1 text-sm font-medium shadow-none focus-visible:ring-0" />
        <Button type="button" variant="ghost" onClick={onRemove} className="h-9 w-9 rounded-xl text-zinc-400 hover:bg-red-50 hover:text-red-600" aria-label="Excluir seção"><Trash2 className="h-4 w-4" /></Button>
      </div>

      <div className="mt-4 grid gap-4 border-t border-zinc-100 pt-4 md:grid-cols-2">
        <div>
          <Label className="mb-2 text-xs text-zinc-500">Produtos selecionados <span className="text-zinc-400">({selected.length})</span></Label>
          {selected.length === 0 ? (
            <div className="grid h-32 place-items-center rounded-xl border border-dashed text-center text-xs text-zinc-400">Escolha produtos ao lado</div>
          ) : (
            <div className="max-h-52 space-y-1 overflow-auto rounded-xl bg-zinc-50 p-2">
              {selected.map((product) => (
                <div key={product.id} className="flex items-center gap-2 rounded-lg bg-white px-2 py-2 text-xs shadow-sm ring-1 ring-zinc-100">
                  <span className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-md bg-zinc-100 text-[9px] font-medium text-zinc-400">{product.image_url ? <img src={product.image_url} alt="" className="h-full w-full object-cover" /> : product.name.slice(0, 1).toUpperCase()}</span>
                  <span className="min-w-0 flex-1 truncate font-medium text-zinc-700">{product.name}</span>
                  <button type="button" onClick={() => toggleProduct(product)} className="rounded p-1 text-zinc-300 hover:text-red-500" aria-label={`Remover ${product.name}`}><X className="h-3.5 w-3.5" /></button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div>
          <Label className="mb-2 text-xs text-zinc-500">Adicionar produto</Label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar produto" className="h-10 rounded-xl pl-9" />
          </div>
          <div className="mt-2 max-h-40 overflow-auto rounded-xl border border-zinc-100 p-1">
            {!debounced ? <p className="px-3 py-4 text-center text-xs text-zinc-400">Digite para encontrar produtos</p> : searching ? <p className="px-3 py-4 text-center text-xs text-zinc-400">Buscando...</p> : available.length === 0 ? <p className="px-3 py-4 text-center text-xs text-zinc-400">Nenhum produto encontrado</p> : available.map((product) => (
              <button key={product.id} type="button" onClick={() => toggleProduct(product)} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition hover:bg-zinc-50">
                <Plus className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                <span className="min-w-0 flex-1 truncate font-medium text-zinc-700">{product.name}</span>
                {product.sku && <span className="text-[10px] text-zinc-400">{product.sku}</span>}
              </button>
            ))}
          </div>
        </div>
      </div>
    </article>
  );
}
