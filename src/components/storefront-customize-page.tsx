import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Loader2, Upload, Trash2 } from "lucide-react";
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
};

const LOGO_BUCKET = "brand-logos";

export function StorefrontCustomizePage({ slug }: { slug: string }) {
  const { isOwner, loading: authLoading } = useAuth();
  const { allowed: canCustomize, loading: permLoading } = usePermission(PERMISSIONS.CUSTOMIZE_STOREFRONT);
  const allowed = isOwner || canCustomize;

  const [form, setForm] = useState<CompanyForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("companies")
        .select("id, name, store_display_name, whatsapp_number, primary_color, accent_color, show_prices, store_default_stock_filter, logo_url")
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
      });
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const onUploadLogo = async (file: File) => {
    if (!form) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Imagem muito grande", { description: "Máximo de 5 MB." });
      return;
    }
    setUploading(true);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() || "png";
      const path = `${form.id}/store-logo-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from(LOGO_BUCKET).upload(path, file, { upsert: true });
      if (upErr) throw upErr;
      const { data: pub } = supabase.storage.from(LOGO_BUCKET).getPublicUrl(path);
      if (!pub?.publicUrl) throw new Error("Não foi possível obter a URL pública.");
      setForm((f) => (f ? { ...f, logo_url: pub.publicUrl } : f));
      toast.success("Logo enviada — salve para aplicar.");
    } catch (e) {
      toast.error("Falha no upload", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setUploading(false);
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
          updated_at: new Date().toISOString(),
        })
        .eq("id", form.id);
      if (error) throw error;
      toast.success("Personalização salva!");
    } catch (e) {
      toast.error("Erro ao salvar", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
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

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      <div className="mb-6">
        <Link
          to="/app/$slug/storefront"
          params={{ slug }}
          className="mb-3 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Voltar para Loja Virtual
        </Link>
        <h1 className="text-xl font-semibold tracking-tight">Personalização da loja</h1>
        <p className="mt-1 text-sm text-muted-foreground">Ajuste a identidade e o comportamento da sua loja pública.</p>
      </div>

      <Tabs defaultValue="identity" className="w-full">
        <TabsList className="w-full grid grid-cols-3 mb-6">
          <TabsTrigger value="identity">Identidade</TabsTrigger>
          <TabsTrigger value="behavior">Comportamento</TabsTrigger>
          <TabsTrigger value="sections">Seções</TabsTrigger>
        </TabsList>

        <TabsContent value="identity" className="space-y-6">
          {/* Identidade */}
          <section className="rounded-2xl border border-border/60 bg-background p-5">
            <h2 className="mb-4 text-sm font-semibold">Identidade</h2>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="display-name">Nome exibido na loja</Label>
                <Input
                  id="display-name"
                  value={form.store_display_name}
                  placeholder={form.name}
                  onChange={(e) => setForm({ ...form, store_display_name: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">Se vazio, usamos o nome da empresa ({form.name}).</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="whatsapp">WhatsApp da loja</Label>
                <Input
                  id="whatsapp"
                  value={form.whatsapp_number}
                  placeholder="Ex.: 5585999999999"
                  inputMode="tel"
                  onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label>Logo da loja</Label>
                <div className="flex items-center gap-3">
                  {form.logo_url ? (
                    <img src={form.logo_url} alt="Logo" className="h-14 w-14 rounded-xl border border-border/60 object-contain bg-white" />
                  ) : (
                    <div className="grid h-14 w-14 place-items-center rounded-xl border border-dashed border-border text-xs text-muted-foreground">
                      Sem logo
                    </div>
                  )}
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={uploading}
                      onClick={() => fileRef.current?.click()}
                      className="gap-1.5"
                    >
                      {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                      Enviar
                    </Button>
                    {form.logo_url && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setForm({ ...form, logo_url: null })}
                        className="gap-1.5 text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Remover
                      </Button>
                    )}
                  </div>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void onUploadLogo(f);
                      e.target.value = "";
                    }}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Cores */}
          <section className="rounded-2xl border border-border/60 bg-background p-5">
            <h2 className="mb-4 text-sm font-semibold">Cores</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="primary-color">Cor primária</Label>
                <div className="flex items-center gap-2">
                  <input
                    id="primary-color"
                    type="color"
                    value={form.primary_color}
                    onChange={(e) => setForm({ ...form, primary_color: e.target.value })}
                    className="h-10 w-12 cursor-pointer rounded-lg border border-border/60 bg-background p-1"
                  />
                  <Input
                    value={form.primary_color}
                    onChange={(e) => setForm({ ...form, primary_color: e.target.value })}
                    className="font-mono text-xs"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="accent-color">Cor de destaque</Label>
                <div className="flex items-center gap-2">
                  <input
                    id="accent-color"
                    type="color"
                    value={form.accent_color}
                    onChange={(e) => setForm({ ...form, accent_color: e.target.value })}
                    className="h-10 w-12 cursor-pointer rounded-lg border border-border/60 bg-background p-1"
                  />
                  <Input
                    value={form.accent_color}
                    onChange={(e) => setForm({ ...form, accent_color: e.target.value })}
                    className="font-mono text-xs"
                  />
                </div>
              </div>
            </div>
          </section>

          <div className="flex justify-end gap-2">
            <Link to="/store/$slug" params={{ slug }} target="_blank">
              <Button variant="outline">Ver loja</Button>
            </Link>
            <Button onClick={onSave} disabled={saving} className="gap-1.5">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Salvar alterações
            </Button>
          </div>
        </TabsContent>

        <TabsContent value="behavior" className="space-y-6">
          {/* Comportamento */}
          <section className="rounded-2xl border border-border/60 bg-background p-5">
            <h2 className="mb-4 text-sm font-semibold">Comportamento da loja</h2>
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium">Mostrar preços</p>
                  <p className="text-xs text-muted-foreground">Exibe os preços dos produtos na loja pública.</p>
                </div>
                <Switch
                  checked={form.show_prices}
                  onCheckedChange={(v) => setForm({ ...form, show_prices: v })}
                />
              </div>

              <div className="space-y-2">
                <p className="text-sm font-medium">Produtos na pesquisa</p>
                <p className="text-xs text-muted-foreground">Define o filtro padrão de estoque na loja.</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, store_default_stock_filter: "all" })}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      form.store_default_stock_filter === "all"
                        ? "border-primary bg-primary/5"
                        : "border-border/60 hover:border-primary/30"
                    }`}
                  >
                    <p className="text-sm font-medium">Mostrar todos</p>
                    <p className="text-xs text-muted-foreground">Disponíveis e esgotados aparecem na busca.</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, store_default_stock_filter: "available" })}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      form.store_default_stock_filter === "available"
                        ? "border-primary bg-primary/5"
                        : "border-border/60 hover:border-primary/30"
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
            <Link to="/store/$slug" params={{ slug }} target="_blank">
              <Button variant="outline">Ver loja</Button>
            </Link>
            <Button onClick={onSave} disabled={saving} className="gap-1.5">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Salvar alterações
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
