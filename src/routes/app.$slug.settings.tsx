import { createFileRoute, useParams } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Save, Upload, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/app/$slug/settings")({
  head: () => ({ meta: [{ title: "Configurações — Uvendedor" }] }),
  component: SettingsPage,
});

const MAX_LOGO_BYTES = 600 * 1024; // ~600 KB depois do redimensionamento
const MAX_LOGO_DIM = 512;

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

function SettingsPage() {
  const { slug } = useParams({ from: "/app/$slug/settings" });
  const { currentCompanyId, isOwner, refresh } = useAuth();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({
    name: "",
    slug: "",
    whatsapp_number: "",
    logo_url: "",
  });

  useEffect(() => {
    if (!currentCompanyId) return;
    supabase
      .from("companies")
      .select("name, slug, whatsapp_number, logo_url")
      .eq("id", currentCompanyId)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setForm({
          name: data.name ?? "",
          slug: data.slug ?? "",
          whatsapp_number: data.whatsapp_number ?? "",
          logo_url: data.logo_url ?? "",
        });
        setLoading(false);
      });
  }, [currentCompanyId]);

  const update = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const onPickLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast.error("Selecione uma imagem");
    setUploading(true);
    try {
      const dataUrl = await fileToResizedDataUrl(file);
      if (dataUrl.length > MAX_LOGO_BYTES * 1.4) {
        toast.error("Imagem muito grande. Tente uma menor.");
      } else {
        setForm((f) => ({ ...f, logo_url: dataUrl }));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao processar imagem");
    } finally {
      setUploading(false);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentCompanyId) return;
    setBusy(true);
    const { error } = await supabase
      .from("companies")
      .update({
        name: form.name,
        slug: form.slug,
        whatsapp_number: form.whatsapp_number || null,
        logo_url: form.logo_url || null,
      })
      .eq("id", currentCompanyId);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Alterações salvas");
    await refresh();
  };

  if (!isOwner) {
    return <div className="px-6 py-10 text-muted-foreground">Apenas o proprietário pode acessar as configurações.</div>;
  }
  if (loading) return <div className="px-6 py-10 text-muted-foreground">Carregando...</div>;

  return (
    <div className="mx-auto w-full max-w-2xl px-6 py-10">
      <header className="mb-8">
        <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">Configurações da empresa</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Complete os dados aos poucos. Tudo é opcional, exceto o nome.
        </p>
      </header>

      <form onSubmit={save} className="space-y-6 rounded-2xl border border-border bg-background p-6 shadow-sm">
        <Field label="Nome da empresa" required>
          <Input value={form.name} onChange={update("name")} required />
        </Field>

        <Field label="URL da loja" hint="uvendedor.app/store/{slug}">
          <div className="flex overflow-hidden rounded-md border border-input">
            <span className="flex items-center bg-muted px-3 text-sm text-muted-foreground">/store/</span>
            <input
              value={form.slug}
              onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") }))}
              className="flex-1 bg-background px-3 py-2 text-sm outline-none"
              placeholder="minha-loja"
            />
          </div>
        </Field>

        <Field label="WhatsApp da loja" hint="Usado nos pedidos e na loja pública.">
          <Input value={form.whatsapp_number} onChange={update("whatsapp_number")} placeholder="(11) 99999-9999" />
        </Field>

        <Field label="Logo" hint="PNG ou JPG. A imagem é redimensionada automaticamente.">
          <div className="flex items-center gap-4">
            <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-xl border border-dashed border-input bg-muted/30">
              {form.logo_url ? (
                <img src={form.logo_url} alt="Logo" className="h-full w-full object-contain" />
              ) : (
                <span className="text-xs text-muted-foreground">Sem logo</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={onPickLogo}
              />
              <Button type="button" variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading} className="gap-2">
                <Upload className="h-4 w-4" /> {uploading ? "Processando..." : form.logo_url ? "Trocar" : "Enviar do dispositivo"}
              </Button>
              {form.logo_url && (
                <Button type="button" variant="ghost" onClick={() => setForm((f) => ({ ...f, logo_url: "" }))} className="gap-2 text-destructive">
                  <X className="h-4 w-4" /> Remover
                </Button>
              )}
            </div>
          </div>
        </Field>

        <div className="flex items-center justify-between border-t pt-4">
          <p className="text-xs text-muted-foreground">Slug atual: <span className="font-mono">/{slug}</span></p>
          <Button type="submit" disabled={busy} className="gap-2">
            <Save className="h-4 w-4" /> {busy ? "Salvando..." : "Salvar"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function Field({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}{required && <span className="ml-1 text-destructive">*</span>}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
