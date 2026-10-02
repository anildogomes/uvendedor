import { useEffect, useRef, useState } from "react";
import { Link, redirect } from "@tanstack/react-router";
import {
  ArrowLeft,
  Globe,
  ImageIcon,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
  ExternalLink,
  ShoppingBag,
  Package,
  Layers,
  Eye,
  Store,
  Settings,
  LayoutGrid,
  TrendingUp,
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { usePermission, PERMISSIONS } from "@/hooks/use-permission";
import { AccessDenied } from "@/components/access-denied";
import { SectionManager } from "@/components/section-manager";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

type CompanyForm = {
  id: string;
  name: string;
  store_display_name: string;
  whatsapp_number: string;
  primary_color: string;
  accent_color: string;
  show_prices: boolean;
  store_default_stock_filter: "all" | "available";
  logo_url: string | null;
  og_title: string;
  og_description: string;
  og_image_url: string | null;
};

const OG_BUCKET = "brand-logos";

function WhatsAppCardPreview({
  ogTitle,
  ogDescription,
  ogImage,
  storeName,
  slug,
  primary,
}: {
  ogTitle: string;
  ogDescription: string;
  ogImage: string | null;
  storeName: string;
  slug: string;
  primary: string;
}) {
  const previewImage = ogImage || undefined;
  const previewTitle = ogTitle || storeName;
  const previewDesc = ogDescription || `Catálogo de ${storeName}. Solicite seu orçamento diretamente pelo WhatsApp.`;

  return (
    <div className="rounded-2xl border border-[#E5E7EB] bg-white overflow-hidden shadow-sm">
      <div
        className="relative h-44 w-full bg-gradient-to-br from-gray-100 to-gray-200 flex items-center justify-center"
        style={previewImage ? {} : { background: `linear-gradient(135deg, ${primary}18 0%, ${primary}08 100%)` }}
      >
        {previewImage ? (
          <img
            src={previewImage}
            alt="Preview"
            className="h-full w-full object-cover"
            onError={(e) => { e.currentTarget.style.display = "none"; }}
          />
        ) : (
          <div className="flex flex-col items-center gap-2 text-center">
            <div
              className="flex h-14 w-14 items-center justify-center rounded-2xl text-white font-bold text-lg"
              style={{ backgroundColor: primary }}
            >
              {storeName.charAt(0).toUpperCase()}
            </div>
            <p className="text-xs text-gray-500">{storeName}</p>
          </div>
        )}
      </div>
      <div className="p-3">
        <p className="text-sm font-semibold text-gray-900 leading-tight line-clamp-1">{previewTitle}</p>
        <p className="mt-0.5 text-xs text-gray-500 leading-snug line-clamp-2">{previewDesc}</p>
        <p className="mt-1 text-[10px] text-gray-400 truncate">uvendedor.com/{slug}</p>
      </div>
    </div>
  );
}

export function StorefrontCustomizePage({ slug }: { slug: string }) {
  const { isOwner, currentCompanyId, loading: authLoading } = useAuth();
  const { allowed: canCustomize, loading: permLoading } = usePermission(PERMISSIONS.CUSTOMIZE_STOREFRONT);
  const allowed = isOwner || canCustomize;

  const [form, setForm] = useState<CompanyForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingOgImage, setUploadingOgImage] = useState(false);
  const fileOgRef = useRef<HTMLInputElement>(null);

  // Stats
  const [stats, setStats] = useState<{ sections: number; products: number } | null>(null);
  const [storeInfo, setStoreInfo] = useState<{ name: string; logo_url: string | null } | null>(null);

  useEffect(() => {
    if (!currentCompanyId) return;
    supabase
      .from("storefront_sections")
      .select("id", { count: "exact", head: true })
      .eq("company_id", currentCompanyId)
      .then(({ count }) => {
        setStats((s) => ({ ...s!, sections: count ?? 0 }));
      });
    supabase
      .from("products")
      .select("id", { count: "exact", head: true })
      .eq("company_id", currentCompanyId)
      .eq("hidden", false)
      .then(({ count }) => {
        setStats((s) => ({ ...s!, products: count ?? 0 }));
      });
    supabase
      .from("companies")
      .select("name, logo_url, primary_color")
      .eq("id", currentCompanyId)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setStoreInfo(data);
      });
  }, [currentCompanyId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("companies")
        .select(
          "id, name, store_display_name, whatsapp_number, primary_color, accent_color, show_prices, store_default_stock_filter, logo_url, og_title, og_description, og_image_url",
        )
        .eq("slug", slug)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        toast.error("Erro ao carregar configurações", { description: error.message });
        setLoading(false);
        return;
      }
      if (!data) {
        setLoading(false);
        return;
      }
      setForm({
        id: data.id,
        name: data.name,
        store_display_name: data.store_display_name ?? "",
        whatsapp_number: data.whatsapp_number ?? "",
        primary_color: data.primary_color ?? "#EE4D2D",
        accent_color: data.accent_color ?? "#111827",
        show_prices: data.show_prices !== false,
        store_default_stock_filter: data.store_default_stock_filter === "available" ? "available" : "all",
        logo_url: data.logo_url ?? null,
        og_title: data.og_title ?? "",
        og_description: data.og_description ?? "",
        og_image_url: data.og_image_url ?? null,
      });
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [slug]);

  const uploadOgImage = async (file: File) => {
    if (!form) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Imagem muito grande", { description: "Máximo de 5 MB." });
      return;
    }
    setUploadingOgImage(true);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() || "png";
      const path = `${form.id}/og-image-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from(OG_BUCKET).upload(path, file, { upsert: true });
      if (upErr) throw upErr;
      const { data: pub } = supabase.storage.from(OG_BUCKET).getPublicUrl(path);
      if (!pub?.publicUrl) throw new Error("Não foi possível obter a URL pública.");
      setForm((f) => (f ? { ...f, og_image_url: pub.publicUrl } : f));
      toast.success("Imagem de compartilhamento enviada!");
    } catch (e) {
      toast.error("Falha no upload", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setUploadingOgImage(false);
    }
  };

  const onSave = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const { error } = await supabase
        .from("companies")
        .update({
          store_display_name: form.store_display_name.trim() || null,
          whatsapp_number: form.whatsapp_number.trim() || null,
          primary_color: form.primary_color || null,
          accent_color: form.accent_color || null,
          show_prices: form.show_prices,
          store_default_stock_filter: form.store_default_stock_filter,
          logo_url: form.logo_url,
          og_title: form.og_title.trim() || null,
          og_description: form.og_description.trim() || null,
          og_image_url: form.og_image_url,
          og_updated_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", form.id);
      if (error) throw error;
      toast.success("Configurações salvas!");
    } catch (e) {
      toast.error("Erro ao salvar", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  };

  const restoreDefaults = () => {
    if (!form) return;
    setForm((f) => f ? { ...f, og_title: "", og_description: "", og_image_url: null } : f);
    toast.info("Configurações restauradas para o padrão.");
  };

  if (authLoading || permLoading || loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  if (!allowed) return <AccessDenied />;
  if (!form) {
    return <div className="flex min-h-[50vh] items-center justify-center text-muted-foreground">Loja não encontrada.</div>;
  }

  const storeName = form.store_display_name || form.name;
  const previewTitle = form.og_title || storeName;
  const previewDesc = form.og_description || `Catálogo de ${storeName}. Solicite seu orçamento diretamente pelo WhatsApp.`;
  const previewImage = form.og_image_url || form.logo_url;
  const primaryColor = form.primary_color || "#EE4D2D";

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
      {/* Header */}
      <div className="mb-8">
        <div className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Link to="/app/$slug/contacts" params={{ slug }} className="hover:text-foreground transition-colors">
            Cadastros
          </Link>
          <ChevronRight className="h-3 w-3" />
          <span className="text-foreground">Loja Virtual</span>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <div
            className="flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-sm"
            style={{ backgroundColor: primaryColor }}
          >
            <Store className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Loja Virtual</h1>
            <p className="text-sm text-muted-foreground">Personalize e acompanhe sua loja pública.</p>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="mb-8 grid grid-cols-3 gap-3">
        <div className="rounded-2xl border bg-gradient-to-br from-primary/5 to-primary/10 p-4">
          <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-primary/15">
            <Package className="h-4 w-4 text-primary" />
          </div>
          <p className="text-2xl font-bold">{stats?.products ?? "—"}</p>
          <p className="text-xs text-muted-foreground">Produtos</p>
        </div>
        <div className="rounded-2xl border bg-gradient-to-br from-emerald-50 to-emerald-100/50 p-4 dark:from-emerald-950/30 dark:to-emerald-900/20">
          <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15">
            <Layers className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold">{stats?.sections ?? "—"}</p>
          <p className="text-xs text-muted-foreground">Seções</p>
        </div>
        <div className="rounded-2xl border bg-gradient-to-br from-amber-50 to-amber-100/50 p-4 dark:from-amber-950/30 dark:to-amber-900/20">
          <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15">
            <TrendingUp className="h-4 w-4 text-amber-600" />
          </div>
          <p className="text-sm font-bold tracking-tight">/{slug}</p>
          <p className="text-xs text-muted-foreground">URL</p>
        </div>
      </div>

      {/* Preview + Actions */}
      <div className="mb-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Preview */}
        <div className="rounded-2xl border bg-gradient-to-br from-slate-50 to-slate-100 p-6 dark:from-slate-900 dark:to-slate-800">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-muted-foreground">Prévia da loja</h2>
            <a href={`/store/${slug}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-xs text-primary hover:underline">
              <Eye className="h-3 w-3" /> Ver loja <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <div className="mx-auto max-w-sm rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900">
            <div className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              {storeInfo?.logo_url ? (
                <div className="h-8 w-8 overflow-hidden rounded-lg">
                  <img src={storeInfo.logo_url} alt="Logo" className="h-full w-full object-cover" />
                </div>
              ) : (
                <div className="flex h-8 w-8 items-center justify-center rounded-lg" style={{ backgroundColor: primaryColor }}>
                  <Store className="h-4 w-4 text-white" />
                </div>
              )}
              <div>
                <p className="text-sm font-semibold">{storeInfo?.name || "Sua Loja"}</p>
                <p className="text-[10px] text-muted-foreground">/store/{slug}</p>
              </div>
            </div>
            <div className="space-y-2">
              <div className="h-16 rounded-lg bg-gradient-to-r from-slate-100 to-slate-50 dark:from-slate-800 dark:to-slate-700" />
              <div className="flex gap-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-20 flex-1 rounded-lg bg-gradient-to-b from-slate-100 to-slate-50 dark:from-slate-800 dark:to-slate-700" />
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-col gap-3">
          <a
            href={`/store/${slug}`} target="_blank" rel="noopener noreferrer"
            className="group relative flex items-center gap-4 rounded-2xl border bg-background p-5 text-left transition-all hover:border-primary/30 hover:shadow-md"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-primary/20 bg-primary/10">
              <ShoppingBag className="h-5 w-5 text-primary" />
            </div>
            <div className="flex-1">
              <p className="font-semibold">Ver loja</p>
              <p className="text-xs text-muted-foreground">Acesse e compartilhe com clientes.</p>
            </div>
            <ExternalLink className="h-4 w-4 text-muted-foreground" />
          </a>

          <Link
            to="/app/$slug/storefront/" params={{ slug }}
            search={{ tab: "identity" }}
            className="group flex items-center gap-4 rounded-2xl border bg-background p-5 text-left transition-all hover:border-primary/30 hover:shadow-md"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
              <Store className="h-5 w-5 text-slate-600 dark:text-slate-400" />
            </div>
            <div className="flex-1">
              <p className="font-semibold">Identidade</p>
              <p className="text-xs text-muted-foreground">Nome, logo e WhatsApp.</p>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </Link>

          <Link
            to="/app/$slug/storefront/" params={{ slug }}
            search={{ tab: "behavior" }}
            className="group flex items-center gap-4 rounded-2xl border bg-background p-5 text-left transition-all hover:border-primary/30 hover:shadow-md"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-purple-200 bg-purple-50 dark:border-purple-800 dark:bg-purple-950/30">
              <LayoutGrid className="h-5 w-5 text-purple-600 dark:text-purple-400" />
            </div>
            <div className="flex-1">
              <p className="font-semibold">Comportamento</p>
              <p className="text-xs text-muted-foreground">Preços e estoque.</p>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </Link>

          <Link
            to="/app/$slug/storefront/" params={{ slug }}
            search={{ tab: "sharing" }}
            className="group flex items-center gap-4 rounded-2xl border bg-background p-5 text-left transition-all hover:border-primary/30 hover:shadow-md"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 dark:border-blue-800 dark:bg-blue-950/30">
              <Globe className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            </div>
            <div className="flex-1">
              <p className="font-semibold">Compartilhar</p>
              <p className="text-xs text-muted-foreground">OG tags e imagem de compartilhamento.</p>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </Link>

          <Link
            to="/app/$slug/storefront/" params={{ slug }}
            search={{ tab: "sections" }}
            className="group flex items-center gap-4 rounded-2xl border bg-background p-5 text-left transition-all hover:border-primary/30 hover:shadow-md"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/30">
              <Layers className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="flex-1">
              <p className="font-semibold">Seções</p>
              <p className="text-xs text-muted-foreground">Organizar vitrine.</p>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </Link>
        </div>
      </div>

      {/* Tabs */}
      <Tabs defaultValue="identity" className="w-full">
        <TabsList className="mb-6 grid w-full grid-cols-4">
          <TabsTrigger value="identity">Identidade</TabsTrigger>
          <TabsTrigger value="behavior">Comportamento</TabsTrigger>
          <TabsTrigger value="sharing">Compartilhar</TabsTrigger>
          <TabsTrigger value="sections">Seções</TabsTrigger>
        </TabsList>

        <TabsContent value="identity" className="space-y-6">
          <section className="rounded-2xl border border-border/60 bg-background p-5">
            <h2 className="mb-4 text-sm font-semibold">Identidade</h2>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="display-name">Nome exibido na loja</Label>
                <Input id="display-name" value={form.store_display_name} placeholder={form.name}
                  onChange={(e) => setForm({ ...form, store_display_name: e.target.value })} />
                <p className="text-xs text-muted-foreground">Se vazio, usamos o nome da empresa ({form.name}).</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="whatsapp">WhatsApp da loja</Label>
                <Input id="whatsapp" value={form.whatsapp_number} placeholder="Ex.: 5585999999999" inputMode="tel"
                  onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value })} />
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-border/60 bg-background p-5">
            <h2 className="mb-4 text-sm font-semibold">Logo da loja</h2>
            <div className="flex items-center gap-3">
              {form.logo_url ? (
                <img src={form.logo_url} alt="Logo" className="h-14 w-14 rounded-xl border border-border/60 object-contain bg-white" />
              ) : (
                <div className="grid h-14 w-14 place-items-center rounded-xl border border-dashed border-border text-xs text-muted-foreground">Sem logo</div>
              )}
              <Button type="button" variant="outline" size="sm" disabled={uploadingOgImage} className="gap-1.5">
                {uploadingOgImage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                Enviar logo
              </Button>
              {form.logo_url && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setForm({ ...form, logo_url: null })} className="gap-1.5 text-destructive">
                  <Trash2 className="h-3.5 w-3.5" /> Remover
                </Button>
              )}
            </div>
          </section>

          <section className="rounded-2xl border border-border/60 bg-background p-5">
            <h2 className="mb-4 text-sm font-semibold">Cores</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="primary-color">Cor primária</Label>
                <div className="flex items-center gap-2">
                  <input id="primary-color" type="color" value={form.primary_color}
                    onChange={(e) => setForm({ ...form, primary_color: e.target.value })}
                    className="h-10 w-12 cursor-pointer rounded-lg border border-border/60 bg-background p-1" />
                  <Input value={form.primary_color}
                    onChange={(e) => setForm({ ...form, primary_color: e.target.value })}
                    className="font-mono text-xs" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="accent-color">Cor de destaque</Label>
                <div className="flex items-center gap-2">
                  <input id="accent-color" type="color" value={form.accent_color}
                    onChange={(e) => setForm({ ...form, accent_color: e.target.value })}
                    className="h-10 w-12 cursor-pointer rounded-lg border border-border/60 bg-background p-1" />
                  <Input value={form.accent_color}
                    onChange={(e) => setForm({ ...form, accent_color: e.target.value })}
                    className="font-mono text-xs" />
                </div>
              </div>
            </div>
          </section>

          <div className="flex justify-end gap-2">
            <a href={`/store/${slug}`} target="_blank" rel="noopener noreferrer">
              <Button variant="outline">Ver loja</Button>
            </a>
            <Button onClick={onSave} disabled={saving} className="gap-1.5">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Salvar alterações
            </Button>
          </div>
        </TabsContent>

        <TabsContent value="behavior" className="space-y-6">
          <section className="rounded-2xl border border-border/60 bg-background p-5">
            <h2 className="mb-4 text-sm font-semibold">Comportamento da loja</h2>
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium">Mostrar preços</p>
                  <p className="text-xs text-muted-foreground">Exibe os preços dos produtos na loja pública.</p>
                </div>
                <Switch checked={form.show_prices} onCheckedChange={(v) => setForm({ ...form, show_prices: v })} />
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium">Produtos na pesquisa</p>
                <p className="text-xs text-muted-foreground">Define o filtro padrão de estoque na loja.</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button type="button"
                    onClick={() => setForm({ ...form, store_default_stock_filter: "all" })}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      form.store_default_stock_filter === "all" ? "border-primary bg-primary/5" : "border-border/60 hover:border-primary/30"
                    }`}
                  >
                    <p className="text-sm font-medium">Mostrar todos</p>
                    <p className="text-xs text-muted-foreground">Disponíveis e esgotados aparecem na busca.</p>
                  </button>
                  <button type="button"
                    onClick={() => setForm({ ...form, store_default_stock_filter: "available" })}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      form.store_default_stock_filter === "available" ? "border-primary bg-primary/5" : "border-border/60 hover:border-primary/30"
                    }`}
                  >
                    <p className="text-sm font-medium">Apenas disponíveis</p>
                    <p className="text-xs text-muted-foreground">Esconde produtos esgotados por padrão.</p>
                  </button>
                </div>
              </div>
            </div>
          </section>

          <div className="flex justify-end gap-2">
            <a href={`/store/${slug}`} target="_blank" rel="noopener noreferrer">
              <Button variant="outline">Ver loja</Button>
            </a>
            <Button onClick={onSave} disabled={saving} className="gap-1.5">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Salvar alterações
            </Button>
          </div>
        </TabsContent>

        <TabsContent value="sharing" className="space-y-6">
          <section className="rounded-2xl border border-border/60 bg-background p-5">
            <div className="mb-4 flex items-center gap-2">
              <Globe className="h-4 w-4 text-muted-foreground" />
              <h2 className="text-sm font-semibold">Personalização do compartilhamento</h2>
            </div>
            <p className="mb-5 text-xs text-muted-foreground">
              Configure como sua loja será exibida quando o link for compartilhado no WhatsApp,
              Facebook, Telegram e outras plataformas. Se preferir, deixe em branco para usar
              as informações padrão da loja.
            </p>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="og-title">Título de compartilhamento</Label>
                  <Input id="og-title" value={form.og_title} placeholder={storeName} maxLength={60}
                    onChange={(e) => setForm({ ...form, og_title: e.target.value })} />
                  <p className="text-xs text-muted-foreground">Máximo 60 caracteres.</p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="og-description">Descrição de compartilhamento</Label>
                  <Textarea id="og-description" value={form.og_description}
                    placeholder={`Catálogo de ${storeName}. Solicite seu orçamento diretamente pelo WhatsApp.`}
                    maxLength={155} rows={3}
                    onChange={(e) => setForm({ ...form, og_description: e.target.value })} />
                  <p className="text-xs text-muted-foreground">Máximo 155 caracteres.</p>
                </div>
                <div className="space-y-2">
                  <Label>Imagem de compartilhamento</Label>
                  <div className="rounded-xl border-2 border-dashed border-[#E5E7EB] bg-[#FAFAFA] p-4 text-center transition-colors hover:border-primary/50">
                    {form.og_image_url ? (
                      <div className="space-y-3">
                        <img src={form.og_image_url} alt="OG Preview" className="mx-auto max-h-36 rounded-lg object-contain" />
                        <div className="flex justify-center gap-2">
                          <Button type="button" variant="outline" size="sm" disabled={uploadingOgImage}
                            onClick={() => fileOgRef.current?.click()} className="gap-1.5">
                            {uploadingOgImage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                            Trocar imagem
                          </Button>
                          <Button type="button" variant="ghost" size="sm"
                            onClick={() => setForm({ ...form, og_image_url: null })} className="gap-1.5 text-destructive">
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                          <ImageIcon className="h-5 w-5 text-muted-foreground" />
                        </div>
                        <div>
                          <Button type="button" variant="outline" size="sm" disabled={uploadingOgImage}
                            onClick={() => fileOgRef.current?.click()} className="gap-1.5">
                            {uploadingOgImage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                            Enviar imagem
                          </Button>
                          <p className="mt-1.5 text-xs text-muted-foreground">JPEG, PNG ou WebP — máx. 5 MB<br />Recomendado: 1200 × 630 px</p>
                        </div>
                      </div>
                    )}
                    <input ref={fileOgRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                      onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadOgImage(f); e.target.value = ""; }} />
                  </div>
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={restoreDefaults} className="gap-1.5 text-muted-foreground">
                  <RefreshCw className="h-3.5 w-3.5" /> Restaurar configuração padrão
                </Button>
              </div>
              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Pré-visualização</p>
                <p className="text-xs text-muted-foreground">Assim sua loja aparecerá quando o link for compartilhado. Cada plataforma pode exibir de forma ligeiramente diferente.</p>
                <WhatsAppCardPreview
                  ogTitle={previewTitle} ogDescription={previewDesc} ogImage={previewImage}
                  storeName={storeName} slug={slug} primary={form.primary_color} />
              </div>
            </div>
          </section>

          <div className="flex justify-end gap-2">
            <a href={`/store/${slug}`} target="_blank" rel="noopener noreferrer">
              <Button variant="outline">Ver loja</Button>
            </a>
            <Button onClick={onSave} disabled={saving} className="gap-1.5">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Salvar alterações
            </Button>
          </div>
        </TabsContent>

        <TabsContent value="sections">
          <section className="rounded-2xl border border-border/60 bg-background p-5">
            <SectionManager companyId={form.id} slug={slug} />
          </section>
        </TabsContent>
      </Tabs>
    </div>
  );
}
