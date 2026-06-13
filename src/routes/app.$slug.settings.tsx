import { createFileRoute, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Save } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/app/$slug/settings")({
  head: () => ({ meta: [{ title: "Configurações — Uvendedor" }] }),
  component: SettingsPage,
});

function SettingsPage() {
  const { slug } = useParams({ from: "/app/$slug/settings" });
  const { currentCompanyId, isOwner, refresh } = useAuth();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    name: "",
    slug: "",
    whatsapp_number: "",
    description: "",
    logo_url: "",
  });

  useEffect(() => {
    if (!currentCompanyId) return;
    supabase
      .from("companies")
      .select("name, slug, whatsapp_number, description, logo_url")
      .eq("id", currentCompanyId)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setForm({
          name: data.name ?? "",
          slug: data.slug ?? "",
          whatsapp_number: data.whatsapp_number ?? "",
          description: data.description ?? "",
          logo_url: data.logo_url ?? "",
        });
        setLoading(false);
      });
  }, [currentCompanyId]);

  const update = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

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
        description: form.description || null,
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

        <Field label="Logo (URL)" hint="Cole o link de uma imagem hospedada.">
          <Input value={form.logo_url} onChange={update("logo_url")} placeholder="https://..." />
        </Field>

        <Field label="Descrição">
          <textarea
            value={form.description}
            onChange={update("description")}
            className="flex min-h-[88px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
            placeholder="Conte sobre sua loja..."
          />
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
