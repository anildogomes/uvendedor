import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Globe,
  ImageIcon,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
  ExternalLink,
  Store,
  ChevronRight,
  Crop,
  Eye,
  Info,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { usePermission, PERMISSIONS } from "@/hooks/use-permission";
import { AccessDenied } from "@/components/access-denied";
import { SectionManager } from "@/components/section-manager";
import { ImageCropDialog } from "@/components/image-crop-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  canManageStoreAccess,
  readStoreAccessMode,
  type StoreAccessMode,
  type StoreAccessModeSource,
} from "@/lib/store-access-mode";
import {
  readStoreType,
  type StoreType,
  type StoreTypeSource,
} from "@/lib/store-type";
import {
  PRICE_VISIBILITY_DESCRIPTION,
  PRICE_VISIBILITY_LABEL,
  PRICE_VISIBILITY_MODES,
  PRICE_VISIBILITY_PRIVATE_WARNING,
  readPriceVisibilityMode,
  savePriceVisibilityMode,
  type PriceVisibilityMode,
} from "@/lib/store-price-visibility-mode";

type CompanyForm = {
  id: string;
  name: string;
  store_display_name: string;
  whatsapp_number: string;
  primary_color: string;
  accent_color: string;
  show_prices: boolean;
  store_default_stock_filter: "all" | "available";
  store_enabled: boolean;
  store_maintenance_message: string;
  store_show_stock: boolean;
  store_search_filter: "brand" | "category";
  store_access_mode: StoreAccessMode;
  store_type: StoreType;
  visibilidade_precos: PriceVisibilityMode;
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
  const { allowed: canManageAccess } = usePermission(PERMISSIONS.MANAGE_ACCESS_REQUESTS);
  const allowed = isOwner || canCustomize;
  // Quem decide o modo de acesso da loja: o dono da distribuidora ou um
  // usuário explicitamente autorizado (mesma regra validada no banco pela
  // RPC `b2b_set_store_access_mode`). Nenhuma permissão é concedida
  // automaticamente.
  const canDecideAccess = canManageStoreAccess({
    isOwner,
    canCustomizeStorefront: canCustomize,
    canManageAccessRequests: canManageAccess,
  });
  // Acessar a página inteira exige `customize_storefront`; quem tem apenas
  // `manage_access_requests` entra somente para decidir o modo de acesso.
  const canViewPage = allowed || canDecideAccess;

  const [form, setForm] = useState<CompanyForm | null>(null);
  const [companyDbId, setCompanyDbId] = useState<string>("");
  const [accessMode, setAccessMode] = useState<StoreAccessMode>("public");
  // `false` quando a migration `20261208130000_store_access_mode.sql` ainda não
  // foi aplicada no banco (a coluna/RPC não existem). O app continua
  // funcionando em modo efetivo "public" e avisa o usuário.
  const [accessModeAvailable, setAccessModeAvailable] = useState(true);
  const [accessModeSource, setAccessModeSource] = useState<StoreAccessModeSource>("fallback");
  const [accessModeDetail, setAccessModeDetail] = useState<string | null>(null);
  // Tipo da loja virtual (pública x privada). Mesma migration do modo de
  // acesso: `false` quando a migration ainda não foi aplicada no banco.
  const [storeTypeAvailable, setStoreTypeAvailable] = useState(true);
  const [storeTypeSource, setStoreTypeSource] = useState<StoreTypeSource>("fallback");
  const [storeTypeDetail, setStoreTypeDetail] = useState<string | null>(null);
  // Visibilidade dos preços (`companies.visibilidade_precos`).
  // `available: false` quando a migration
  // `20261209120000_loja_acessos_visibilidade_precos.sql` ainda não foi aplicada.
  const [priceVisibilityAvailable, setPriceVisibilityAvailable] = useState(true);
  const [priceVisibilityLoaded, setPriceVisibilityLoaded] = useState<PriceVisibilityMode>("publica");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingOgImage, setUploadingOgImage] = useState(false);
  const fileOgRef = useRef<HTMLInputElement>(null);

  // Crop dialog state
  const [cropOpen, setCropOpen] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: raw, error } = await supabase
        .from("companies")
        .select(
          "id, name, store_display_name, whatsapp_number, primary_color, accent_color, show_prices, store_default_stock_filter, store_enabled, store_maintenance_message, store_show_stock, store_search_filter, logo_url, og_title, og_description, og_image_url" as any,
        )
        .eq("slug", slug)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        toast.error("Erro ao carregar configurações", { description: error.message });
        setLoading(false);
        return;
      }
      if (!raw) {
        setLoading(false);
        return;
      }
      const data = raw as any;
      setCompanyDbId(data.id);
      setForm({
        id: data.id,
        name: data.name,
        store_display_name: data.store_display_name ?? "",
        whatsapp_number: data.whatsapp_number ?? "",
        primary_color: data.primary_color ?? "#EE4D2D",
        accent_color: data.accent_color ?? "#111827",
        show_prices: data.show_prices !== false,
        store_default_stock_filter: data.store_default_stock_filter === "available" ? "available" : "all",
        store_enabled: data.store_enabled !== false,
        store_maintenance_message: data.store_maintenance_message ?? "",
        store_show_stock: data.store_show_stock !== false,
        store_search_filter: data.store_search_filter === "category" ? "category" : "brand",
        store_access_mode: "public",
        store_type: "public",
        visibilidade_precos: "publica",
        logo_url: data.logo_url ?? null,
        og_title: data.og_title ?? "",
        og_description: data.og_description ?? "",
        og_image_url: data.og_image_url ?? null,
      });
      // Modo de acesso lido de forma tolerante (ver `readStoreAccessMode`):
      // se a migration ainda não foi aplicada, mantém "public" e sinaliza.
      const access = await readStoreAccessMode(supabase, data.id);
      if (cancelled) return;
      setAccessMode(access.mode);
      setAccessModeAvailable(access.available);
      setAccessModeSource(access.source);
      setAccessModeDetail(access.detail ?? null);
      setForm((f) => (f ? { ...f, store_access_mode: access.mode } : f));
      // Tipo da loja virtual (pública x privada) — mesma leitura tolerante.
      const type = await readStoreType(supabase, data.id);
      if (cancelled) return;
      setStoreTypeAvailable(type.available);
      setStoreTypeSource(type.source);
      setStoreTypeDetail(type.detail ?? null);
      setForm((f) => (f ? { ...f, store_type: type.type } : f));
      // Visibilidade dos preços — leitura tolerante (ver `readPriceVisibilityMode`).
      const visibility = await readPriceVisibilityMode(supabase, data.id);
      if (cancelled) return;
      setPriceVisibilityAvailable(visibility.available);
      setPriceVisibilityLoaded(visibility.mode);
      setForm((f) => (f ? { ...f, visibilidade_precos: visibility.mode } : f));
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [slug]);

  const handleOgFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Selecione uma imagem (JPEG, PNG ou WebP).");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Imagem muito grande. Máximo de 10 MB.");
      return;
    }
    setCropFile(file);
    setCropOpen(true);
  };

  const handleOgCropConfirm = async (blob: Blob) => {
    if (!form) return;
    setCropOpen(false);
    setCropFile(null);
    setUploadingOgImage(true);
    try {
      const ext = "jpg";
      const path = `${form.id}/og-image-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from(OG_BUCKET).upload(path, blob, { upsert: true });
      if (upErr) throw upErr;
      const { data: pub } = supabase.storage.from(OG_BUCKET).getPublicUrl(path);
      if (!pub?.publicUrl) throw new Error("Não foi possível obter a URL pública.");
      setForm((f) => (f ? { ...f, og_image_url: pub.publicUrl } : f));
      toast.success("Imagem de compartilhamento salva!");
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
          store_enabled: form.store_enabled,
          store_maintenance_message: form.store_maintenance_message.trim() || null,
          store_show_stock: form.store_show_stock,
          store_search_filter: form.store_search_filter,
          logo_url: form.logo_url,
          og_title: form.og_title.trim() || null,
          og_description: form.og_description.trim() || null,
          og_image_url: form.og_image_url,
          og_updated_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        } as any)
        .eq("id", form.id);
      if (error) throw error;

      // Visibilidade dos preços: gravada pelo BACKEND (RPC), que valida no
      // banco se quem chama é o gestor/owner da empresa.
      const visibilityChanged = form.visibilidade_precos !== priceVisibilityLoaded;
      if (visibilityChanged) {
        try {
          const saved = await savePriceVisibilityMode(supabase, form.id, form.visibilidade_precos);
          setPriceVisibilityLoaded(saved);
          setForm((f) => (f ? { ...f, visibilidade_precos: saved } : f));
        } catch (vErr) {
          toast.error("Erro ao salvar a visibilidade dos preços", {
            description:
              vErr instanceof Error ? vErr.message : String(vErr),
          });
          return;
        }
      }

      toast.success("Configurações salvas!", {
        description: visibilityChanged
          ? `Visibilidade dos preços: ${PRICE_VISIBILITY_LABEL[form.visibilidade_precos]}.`
          : undefined,
      });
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

  if (!canViewPage) return <AccessDenied />;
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
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className="flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-sm"
              style={{ backgroundColor: primaryColor }}
            >
              <Store className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Loja Virtual</h1>
              <p className="text-sm text-muted-foreground">Personalize como sua loja aparece ao compartilhar.</p>
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-6">
        {/* SEÇÃO: IDENTIDADE */}
        {allowed && (
        <section className="rounded-2xl border border-border/60 bg-background p-5">
          <div className="mb-4 flex items-center gap-2">
            <Store className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold">Identidade da loja</h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="store-name">Nome da loja</Label>
              <Input
                id="store-name"
                value={form.store_display_name}
                onChange={(e) => setForm({ ...form, store_display_name: e.target.value })}
                placeholder={form.name}
              />
              <p className="text-xs text-muted-foreground">Nome exibido na loja pública.</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="whatsapp">WhatsApp</Label>
              <Input
                id="whatsapp"
                value={form.whatsapp_number}
                onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value })}
                placeholder="(11) 99999-9999"
              />
              <p className="text-xs text-muted-foreground">Número para contato direto.</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="primary-color">Cor principal</Label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={form.primary_color}
                  onChange={(e) => setForm({ ...form, primary_color: e.target.value })}
                  className="h-9 w-9 cursor-pointer rounded border border-input bg-transparent p-0"
                />
                <Input
                  id="primary-color"
                  value={form.primary_color}
                  onChange={(e) => setForm({ ...form, primary_color: e.target.value })}
                  className="font-mono text-sm"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="accent-color">Cor de destaque</Label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={form.accent_color}
                  onChange={(e) => setForm({ ...form, accent_color: e.target.value })}
                  className="h-9 w-9 cursor-pointer rounded border border-input bg-transparent p-0"
                />
                <Input
                  id="accent-color"
                  value={form.accent_color}
                  onChange={(e) => setForm({ ...form, accent_color: e.target.value })}
                  className="font-mono text-sm"
                />
              </div>
            </div>
          </div>
        </section>
        )}

        {/* SEÇÃO: FUNCIONAMENTO DA LOJA */}
        {allowed && (
        <section className="rounded-2xl border border-border/60 bg-background p-5">
          <div className="mb-4 flex items-center gap-2">
            <Store className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold">Funcionamento da loja</h2>
          </div>
          <div className="divide-y divide-border/60">
            <div className="py-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <Label htmlFor="store-enabled">Loja virtual ativa</Label>
                  <p className="text-xs text-muted-foreground">Desativada, os visitantes veem uma mensagem de manutenção.</p>
                </div>
                <Switch id="store-enabled" checked={form.store_enabled} onCheckedChange={(v) => setForm({ ...form, store_enabled: v })} />
              </div>
              {!form.store_enabled && (
                <div className="mt-3 space-y-1.5">
                  <Label htmlFor="maint-msg">Mensagem de manutenção</Label>
                  <Textarea
                    id="maint-msg"
                    rows={2}
                    maxLength={200}
                    value={form.store_maintenance_message}
                    placeholder="Estamos em manutenção/atualização. Voltamos em breve!"
                    onChange={(e) => setForm({ ...form, store_maintenance_message: e.target.value })}
                  />
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <div>
                <Label htmlFor="show-prices">Mostrar preços na loja virtual</Label>
                <p className="text-xs text-muted-foreground">
                  Desativado, todos os produtos passam a exibir o botão <strong>“Ver preço”</strong>.
                  O valor só é liberado para lojistas com conta na sua distribuidora e acesso
                  aprovado — visitantes e lojistas sem aprovação veem “sob consulta”.
                </p>
              </div>
              <Switch id="show-prices" checked={form.show_prices} onCheckedChange={(v) => setForm({ ...form, show_prices: v })} />
            </div>
            <div className="flex items-center justify-between gap-4 py-3">
              <div>
                <Label htmlFor="show-stock">Mostrar quantidade em estoque</Label>
                <p className="text-xs text-muted-foreground">Exibe "N un." ou "Esgotado" nos produtos.</p>
              </div>
              <Switch id="show-stock" checked={form.store_show_stock} onCheckedChange={(v) => setForm({ ...form, store_show_stock: v })} />
            </div>
            <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <Label>Seletor da busca</Label>
                <p className="text-xs text-muted-foreground">Filtro exibido ao lado da barra de pesquisa.</p>
              </div>
              <div className="flex rounded-lg border border-border bg-muted p-0.5">
                {(["brand", "category"] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setForm({ ...form, store_search_filter: opt })}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${form.store_search_filter === opt ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
                  >
                    {opt === "brand" ? "Marcas" : "Categorias"}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
        )}

        {/* SEÇÃO: VISIBILIDADE DOS PREÇOS */}
        {canViewPage && (
        <section className="rounded-2xl border border-border/60 bg-background p-5">
          <div className="mb-1 flex items-center gap-2">
            <Eye className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold">Visibilidade dos preços</h2>
          </div>
          <p className="mb-4 text-xs text-muted-foreground">
            Escolha quem pode ver os preços dos produtos na sua loja virtual.
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Visibilidade dos preços">
            {PRICE_VISIBILITY_MODES.map((mode) => {
              const selected = form.visibilidade_precos === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={!canDecideAccess}
                  onClick={() => setForm({ ...form, visibilidade_precos: mode })}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${
                    selected
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-primary/40"
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                      selected ? "border-primary" : "border-border"
                    }`}
                  >
                    {selected && <span className="h-2 w-2 rounded-full bg-primary" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{PRICE_VISIBILITY_LABEL[mode]}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {PRICE_VISIBILITY_DESCRIPTION[mode]}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {form.visibilidade_precos === "privada" && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{PRICE_VISIBILITY_PRIVATE_WARNING}</span>
            </div>
          )}

          {!priceVisibilityAvailable && (
            <p className="mt-3 text-xs text-muted-foreground">
              A visibilidade de preços ainda não está disponível neste banco (migration
              20261209120000_loja_acessos_visibilidade_precos.sql não aplicada).
            </p>
          )}

          {!canDecideAccess && (
            <p className="mt-3 text-xs text-muted-foreground">
              Somente o gestor da empresa pode alterar a visibilidade dos preços.
            </p>
          )}
        </section>
        )}

        {/* SEÇÃO: PERSONALIZAÇÃO DE COMPARTILHAMENTO */}
        {allowed && (
        <section className="rounded-2xl border border-border/60 bg-background p-5">
          <div className="mb-4 flex items-center gap-2">
            <Globe className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold">Personalização do compartilhamento</h2>
          </div>
          <p className="mb-6 text-xs text-muted-foreground">
            Configure como sua loja será exibida quando o link for compartilhado no WhatsApp,
            Facebook, Telegram e outras plataformas.
          </p>

          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            {/* Form */}
            <div className="space-y-5">
              <div className="space-y-1.5">
                <Label htmlFor="og-title">Título de compartilhamento</Label>
                <Input
                  id="og-title"
                  value={form.og_title}
                  placeholder={storeName}
                  maxLength={60}
                  onChange={(e) => setForm({ ...form, og_title: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">Máximo 60 caracteres.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="og-description">Descrição de compartilhamento</Label>
                <Textarea
                  id="og-description"
                  value={form.og_description}
                  placeholder={`Catálogo de ${storeName}. Solicite seu orçamento diretamente pelo WhatsApp.`}
                  maxLength={155}
                  rows={3}
                  onChange={(e) => setForm({ ...form, og_description: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">Máximo 155 caracteres.</p>
              </div>
              <div className="space-y-2">
                <Label>Imagem de compartilhamento</Label>
                <div className="rounded-xl border-2 border-dashed border-[#E5E7EB] bg-[#FAFAFA] p-4 text-center transition-colors hover:border-primary/50">
                  {form.og_image_url ? (
                    <div className="space-y-3">
                      <img src={form.og_image_url} alt="OG Preview" className="mx-auto max-h-36 rounded-lg object-contain" />
                      <div className="flex justify-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={uploadingOgImage}
                          onClick={() => fileOgRef.current?.click()}
                          className="gap-1.5"
                        >
                          {uploadingOgImage ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Crop className="h-3.5 w-3.5" />
                          )}
                          {uploadingOgImage ? "Ajustando..." : "Ajustar imagem"}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setForm({ ...form, og_image_url: null })}
                          className="gap-1.5 text-destructive"
                        >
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
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={uploadingOgImage}
                          onClick={() => fileOgRef.current?.click()}
                          className="gap-1.5"
                        >
                          {uploadingOgImage ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Upload className="h-3.5 w-3.5" />
                          )}
                          {uploadingOgImage ? "Enviando..." : "Enviar imagem"}
                        </Button>
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          JPEG, PNG ou WebP — máx. 10 MB<br />Recomendado: 1200 × 630 px
                        </p>
                      </div>
                    </div>
                  )}
                  <input
                    ref={fileOgRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={handleOgFilePick}
                  />
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={restoreDefaults}
                className="gap-1.5 text-muted-foreground"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Restaurar configuração padrão
              </Button>
            </div>

            {/* Preview */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Pré-visualização</p>
              <p className="text-xs text-muted-foreground">
                Assim sua loja aparecerá quando o link for compartilhado. Cada plataforma pode exibir de forma ligeiramente diferente.
              </p>
              <WhatsAppCardPreview
                ogTitle={previewTitle}
                ogDescription={previewDesc}
                ogImage={previewImage}
                storeName={storeName}
                slug={slug}
                primary={form.primary_color}
              />
            </div>
          </div>
        </section>
        )}

        {/* SEÇÃO: SEÇÕES DA VITRINE */}
        {allowed && companyDbId && (
          <section className="rounded-2xl border border-border/60 bg-background p-5">
            <SectionManager companyId={companyDbId} slug={slug} />
          </section>
        )}
      </div>

      {allowed && (
      <div className="mt-6 flex justify-end">
        <Button onClick={onSave} disabled={saving} className="gap-1.5">
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Salvar alterações
        </Button>
      </div>
      )}

      {/* Crop dialog */}
      <ImageCropDialog
        open={cropOpen}
        onOpenChange={setCropOpen}
        file={cropFile}
        onConfirm={handleOgCropConfirm}
        busy={uploadingOgImage}
      />
    </div>
  );
}
