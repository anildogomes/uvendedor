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
  EyeIcon,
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
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";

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
  const [companyDbId, setCompanyDbId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingOgImage, setUploadingOgImage] = useState(false);
  const fileOgRef = useRef<HTMLInputElement>(null);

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
        <div className="mt-3 flex items-center justify-between">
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
          <a
            href={`/store/${slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-xs text-primary hover:underline"
          >
            <EyeIcon className="h-3.5 w-3.5" /> Ver loja <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      <div className="space-y-6">
        {/* SEÇÃO: IDENTIDADE */}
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

            <div className="flex items-center justify-between rounded-xl border border-border/60 bg-secondary/30 p-3 sm:col-span-2">
              <div>
                <p className="text-sm font-medium">Exibir preços</p>
                <p className="text-xs text-muted-foreground">Mostrar valores dos produtos na loja.</p>
              </div>
              <Switch
                checked={form.show_prices}
                onCheckedChange={(v) => setForm({ ...form, show_prices: v })}
              />
            </div>

            <div className="flex items-center justify-between rounded-xl border border-border/60 bg-secondary/30 p-3 sm:col-span-2">
              <div>
                <p className="text-sm font-medium">Filtro padrão de estoque</p>
                <p className="text-xs text-muted-foreground">Itens fora de estoque ficam ocultos ou visíveis.</p>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant={form.store_default_stock_filter === "all" ? "default" : "outline"}
                  onClick={() => setForm({ ...form, store_default_stock_filter: "all" })}
                >
                  Todos
                </Button>
                <Button
                  size="sm"
                  variant={form.store_default_stock_filter === "available" ? "default" : "outline"}
                  onClick={() => setForm({ ...form, store_default_stock_filter: "available" })}
                >
                  Só disponíveis
                </Button>
              </div>
            </div>
          </div>
        </section>

        {/* SEÇÃO: PERSONALIZAÇÃO DE COMPARTILHAMENTO */}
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
                          {uploadingOgImage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                          Trocar imagem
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
                          {uploadingOgImage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                          Enviar imagem
                        </Button>
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          JPEG, PNG ou WebP — máx. 5 MB<br />Recomendado: 1200 × 630 px
                        </p>
                      </div>
                    </div>
                  )}
                  <input
                    ref={fileOgRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void uploadOgImage(f);
                      e.target.value = "";
                    }}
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

        {/* SEÇÃO: SEÇÕES DA VITRINE */}
        {companyDbId && (
          <section className="rounded-2xl border border-border/60 bg-background p-5">
            <SectionManager companyId={companyDbId} slug={slug} />
          </section>
        )}
      </div>

      <div className="mt-6 flex justify-end">
        <Button onClick={onSave} disabled={saving} className="gap-1.5">
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Salvar alterações
        </Button>
      </div>
    </div>
  );
}

function EyeIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}
