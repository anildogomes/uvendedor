import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Save, Upload, X, ExternalLink, Copy, Check } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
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
  });
  const [slugStatus, setSlugStatus] = useState<"idle" | "checking" | "ok" | "taken" | "invalid">("idle");

  useEffect(() => {
    if (!currentCompanyId) return;
    supabase
      .from("companies")
      .select("name, slug, logo_url, primary_color, accent_color, store_display_name" as any)
      .eq("id", currentCompanyId)
      .maybeSingle()
      .then(({ data }: any) => {
        if (data) {
          setForm({
            name: data.name ?? "",
            slug: data.slug ?? "",
            store_display_name: data.store_display_name ?? "",
            logo_url: data.logo_url ?? "",
            primary_color: data.primary_color ?? DEFAULT_PRIMARY,
            accent_color: data.accent_color ?? DEFAULT_ACCENT,
          });
        }
        setLoading(false);
      });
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

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentCompanyId) return;
    if (slugStatus === "taken") return toast.error("Esse slug já está em uso");
    if (slugStatus === "invalid") return toast.error("Slug inválido (use letras, números e hífen, 3-40 caracteres)");

    setBusy(true);
    const { error } = await supabase
      .from("companies")
      .update({
        name: form.name,
        slug: form.slug,
        logo_url: form.logo_url || null,
        store_display_name: form.store_display_name || null,
        primary_color: form.primary_color || null,
        accent_color: form.accent_color || null,
      } as any)
      .eq("id", currentCompanyId);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Personalização salva");
    if (form.slug && form.slug !== slug) {
      navigate({ to: "/app/$slug/storefront/customize", params: { slug: form.slug }, replace: true });
    }
  };

  if (!isOwner) {
    return <div className="px-6 py-10 text-muted-foreground">Apenas o proprietário pode personalizar a loja.</div>;
  }
  if (loading) return <div className="px-6 py-10 text-muted-foreground">Carregando...</div>;

  const displayName = form.store_display_name || form.name || "Sua loja";

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 md:p-8">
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
        <p className="text-sm text-muted-foreground">Edite nome, cores e logo. As alterações ficam salvas com a sua empresa.</p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        {/* Form */}
        <form onSubmit={save} className="space-y-5 rounded-2xl border bg-card p-5">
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

          <div className="flex justify-end border-t pt-4">
            <Button type="submit" disabled={busy} className="gap-2">
              <Save className="h-4 w-4" /> {busy ? "Salvando..." : "Salvar personalização"}
            </Button>
          </div>
        </form>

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
            <div className="space-y-4 p-6">
              <div>
                <h3 className="text-xl font-semibold" style={{ color: form.primary_color }}>O que você procura?</h3>
                <p className="text-xs text-muted-foreground">Busque por nome, SKU ou marca</p>
              </div>
              <div className="rounded-full border bg-muted/30 px-4 py-2 text-sm text-muted-foreground">Buscar produtos...</div>
              <div className="grid grid-cols-2 gap-3">
                {[1, 2].map((i) => (
                  <div key={i} className="rounded-lg border p-3 text-sm">
                    <div className="mb-2 h-16 rounded bg-muted/40" />
                    <div className="font-medium">Produto {i}</div>
                    <div className="mt-1 font-semibold" style={{ color: form.accent_color }}>R$ 99,00</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">As mesmas cores/logo são aplicadas em <code className="font-mono">/store/{form.slug || slug}</code> após salvar.</p>
        </div>
      </div>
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
