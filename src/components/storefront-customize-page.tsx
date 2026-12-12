import { useEffect, useRef, useState } from "react";
import { useLocation } from "@tanstack/react-router";
import {
  Globe,
  ImageIcon,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
  ExternalLink,
  Store,
  ClipboardList,
  History,
  Crop,
  Eye,
  Power,
  Save,
  Share2,
  LayoutGrid,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { usePermission, PERMISSIONS } from "@/hooks/use-permission";
import { AccessDenied } from "@/components/access-denied";
import { SectionManager } from "@/components/section-manager";
import { DistribuidorLojistasTable } from "@/components/distribuidor-lojistas-table";
import { AccessRequestsLegacyTable } from "@/components/access-requests-legacy-table";
import { ImageCropDialog } from "@/components/image-crop-dialog";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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

/**
 * Cartão de configuração: título, descrição e conteúdo — base visual
 * compartilhada por todas as seções da tela.
 */
function SectionCard({
  icon: Icon,
  title,
  description,
  children,
  action,
}: {
  icon: typeof Store;
  title: string;
  description?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="flex items-start gap-3 border-b bg-muted/30 px-5 py-4">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <Icon className="h-4.5 w-4.5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold leading-tight">{title}</h2>
          {description && (
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
          )}
        </div>
        {action}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

/** Linha de configuração com título, descrição e controle à direita. */
function SettingRow({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        {description && (
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function StorefrontCustomizePage({ slug, initialTab }: { slug: string; initialTab?: string }) {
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

  // Aba inicial: vem do hash da URL (ex.: /storefront#lojistas) para que
  // links antigos de "solicitações" caiam direto na aba de lojistas.
  const location = useLocation();
  const hashTab = location.hash.replace(/^#/, "");
  const [tab, setTab] = useState(hashTab || initialTab || "loja");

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
  // Rascunho inicial: usado para avisar sobre alterações não salvas e para
  // permitir descartar as mudanças.
  const [snapshot, setSnapshot] = useState<string | null>(null);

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
        store_show_stock: data.store_show_stock === true,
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

      setSnapshot(JSON.stringify(form));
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

  // Após o carregamento inicial, guarda o estado salvo para detectar
  // alterações pendentes e permitir descartá-las.
  useEffect(() => {
    if (!loading && form && snapshot === null) {
      setSnapshot(JSON.stringify(form));
    }
  }, [loading, form, snapshot]);

  const dirty = !!form && !!snapshot && JSON.stringify(form) !== snapshot;

  const discardChanges = () => {
    if (!snapshot) return;
    try {
      setForm(JSON.parse(snapshot) as CompanyForm);
      toast.info("Alterações descartadas.");
    } catch {
      toast.error("Não foi possível descartar as alterações.");
    }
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
    <div className="mx-auto w-full max-w-4xl px-4 pb-28 pt-5 sm:px-6">
      {/* Cabeçalho enxuto */}
      <div className="mb-4 flex items-center gap-3">
        <div
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
          style={{ backgroundColor: primaryColor }}
        >
          <Store className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-lg font-bold tracking-tight">{storeName}</h1>
            <Badge variant={form.store_enabled ? "default" : "secondary"} className="gap-1">
              <Power className="h-3 w-3" />
              {form.store_enabled ? "Loja ativa" : "Loja desativada"}
            </Badge>
          </div>
          <p className="truncate text-xs text-muted-foreground">
            Personalizar loja · uvendedor.com/{slug}
          </p>
        </div>
        <Button asChild variant="outline" size="sm" className="hidden shrink-0 gap-1.5 sm:inline-flex">
          <a href={`/store/${slug}`} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-4 w-4" /> Ver loja
          </a>
        </Button>
      </div>

      {/* Navegação por abas: uma tela curta e focada por vez */}
      <Tabs value={tab} onValueChange={setTab} className="w-full">
        <TabsList className="mb-5 grid h-auto w-full grid-cols-2 gap-1 bg-muted/60 p-1 sm:grid-cols-3">
          <TabsTrigger value="loja" className="gap-1.5 py-2">
            <Store className="h-4 w-4" /> Loja
          </TabsTrigger>
          <TabsTrigger value="precos" className="gap-1.5 py-2">
            <Eye className="h-4 w-4" /> Preços
          </TabsTrigger>
          {canDecideAccess && companyDbId && (
            <TabsTrigger value="lojistas" className="gap-1.5 py-2">
              <ClipboardList className="h-4 w-4" /> Lojistas
            </TabsTrigger>
          )}
          {allowed && (
            <TabsTrigger value="compartilhamento" className="gap-1.5 py-2">
              <Share2 className="h-4 w-4" /> Compartilhar
            </TabsTrigger>
          )}
          {allowed && companyDbId && (
            <TabsTrigger value="vitrine" className="gap-1.5 py-2">
              <LayoutGrid className="h-4 w-4" /> Vitrine
            </TabsTrigger>
          )}
        </TabsList>

        <div className="space-y-5">
        {/* ===== ABA: LOJA ===== */}
        <TabsContent value="loja" className="mt-0 space-y-5">
        {/* SEÇÃO: IDENTIDADE */}
        {allowed && (
        <SectionCard
          icon={Store}
          title="Identidade da loja"
          description="Como sua loja se apresenta para o cliente: nome, contato e cores."
        >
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
        </SectionCard>
        )}

        {/* SEÇÃO: FUNCIONAMENTO DA LOJA */}
        {allowed && (
        <SectionCard
          icon={Power}
          title="Funcionamento da loja"
          description="Ative a vitrine e controle o que o visitante vê no catálogo."
        >
          <div className="divide-y divide-border/60">
            <div className="py-3.5">
              <SettingRow
                title="Loja virtual ativa"
                description="Desativada, os visitantes veem uma mensagem de manutenção."
              >
                <Switch id="store-enabled" checked={form.store_enabled} onCheckedChange={(v) => setForm({ ...form, store_enabled: v })} />
              </SettingRow>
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
            <SettingRow
              title="Mostrar quantidade em estoque"
              description='Exibe "N un." ou "Esgotado" nos produtos.'
            >
              <Switch id="show-stock" checked={form.store_show_stock} onCheckedChange={(v) => setForm({ ...form, store_show_stock: v })} />
            </SettingRow>
          </div>
        </SectionCard>
        )}
        </TabsContent>

        {/* ===== ABA: PREÇOS ===== */}
        <TabsContent value="precos" className="mt-0 space-y-5">
        {canViewPage && (
        <SectionCard
          icon={Eye}
          title="Visibilidade dos preços"
          description="Escolha quem pode ver os preços dos produtos na sua loja virtual."
        >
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
                  className={`flex w-full items-start gap-3 rounded-xl border p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${
                    selected
                      ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                      : "border-border hover:border-primary/40 hover:bg-muted/40"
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
                    <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                      {PRICE_VISIBILITY_DESCRIPTION[mode]}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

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
        </SectionCard>
        )}
        </TabsContent>

        {/* ===== ABA: LOJISTAS ===== */}
        <TabsContent value="lojistas" className="mt-0 space-y-5">
        {canDecideAccess && companyDbId && (
        <>
        <SectionCard
          icon={ClipboardList}
          title="Lojistas / Solicitações de acesso"
          description="Lojistas que solicitaram acesso à sua loja virtual. A aprovação libera os preços para aquele lojista — apenas nesta distribuidora."
        >
          <DistribuidorLojistasTable companyId={companyDbId} />
        </SectionCard>

        <SectionCard
          icon={History}
          title="Pedidos de acesso e histórico"
          description="Fila legada de pedidos de acesso, com histórico de decisões e justificativa das aprovações, recusas e bloqueios."
        >
          <AccessRequestsLegacyTable companyId={companyDbId} />
        </SectionCard>
        </>
        )}
        </TabsContent>

        {/* ===== ABA: COMPARTILHAMENTO ===== */}
        <TabsContent value="compartilhamento" className="mt-0 grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
        {allowed && (
        <SectionCard
          icon={Share2}
          title="Compartilhamento"
          description="Como sua loja aparece quando o link é compartilhado no WhatsApp, Facebook, Telegram e outras plataformas."
        >
          <div className="space-y-4">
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
        </SectionCard>
        )}

        {/* PRÉ-VISUALIZAÇÃO (coluna 2 da aba Compartilhar) */}
        <div className="space-y-4">
          <div className="rounded-2xl border bg-card p-5 shadow-sm">
            <div className="mb-3 flex items-center gap-2">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary">
                <Globe className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-semibold leading-tight">Pré-visualização</h2>
                <p className="text-xs text-muted-foreground">Como aparece ao compartilhar</p>
              </div>
            </div>
            <WhatsAppCardPreview
              ogTitle={previewTitle}
              ogDescription={previewDesc}
              ogImage={previewImage}
              storeName={storeName}
              slug={slug}
              primary={form.primary_color}
            />
            <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
              Cada plataforma pode exibir de forma ligeiramente diferente.
            </p>
          </div>
        </div>
        </TabsContent>

        {/* ===== ABA: VITRINE ===== */}
        <TabsContent value="vitrine" className="mt-0">
        {allowed && companyDbId && (
          <SectionCard
            icon={LayoutGrid}
            title="Seções da vitrine"
            description="Organize os blocos que aparecem na página inicial da loja."
          >
            <SectionManager companyId={companyDbId} slug={slug} />
          </SectionCard>
        )}
        </TabsContent>
        </div>
        </Tabs>

        {/* BARRA FIXA DE SALVAMENTO */}
        {allowed && (
          <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
            <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
              <p className="min-w-0 truncate text-xs text-muted-foreground">
                {dirty ? "Alterações não salvas" : "Tudo salvo"}
              </p>
              <div className="flex shrink-0 items-center gap-2">
                <Button asChild variant="ghost" size="sm" className="hidden gap-1.5 sm:inline-flex">
                  <a href={`/store/${slug}`} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-4 w-4" /> Ver loja
                  </a>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={discardChanges}
                  disabled={!dirty || saving}
                  className="gap-1.5"
                >
                  <RefreshCw className="h-4 w-4" /> Descartar
                </Button>
                <Button size="sm" onClick={onSave} disabled={saving} className="gap-1.5">
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  Salvar
                </Button>
              </div>
            </div>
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
