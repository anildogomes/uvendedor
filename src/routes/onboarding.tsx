import { createFileRoute, useNavigate, Navigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Store } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/onboarding")({
  head: () => ({ meta: [{ title: "Configurar empresa — Uvendedor" }] }),
  component: OnboardingPage,
});

const slugify = (v: string) =>
  v.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function OnboardingPage() {
  const { session, loading, user, profile, memberships, refresh, switchCompany } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);

  if (loading) return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Carregando...</div>;
  if (!session) return <Navigate to="/auth" replace />;
  if (memberships.length > 0) return <Navigate to="/dashboard" replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setBusy(true);
    const finalSlug = slug || slugify(name);
    const { data: comp, error } = await supabase
      .from("companies")
      .insert({ name, slug: finalSlug, whatsapp_number: whatsapp || null, description: description || null })
      .select("id, slug")
      .single();
    if (error || !comp) {
      toast.error(error?.message ?? "Erro ao criar empresa");
      setBusy(false);
      return;
    }
    const { error: mErr } = await supabase.from("memberships").insert({
      user_id: user.id,
      company_id: comp.id,
      role: "OWNER",
      status: "ACTIVE",
    });
    if (mErr) {
      toast.error(mErr.message);
      setBusy(false);
      return;
    }
    switchCompany(comp.id);
    await refresh();
    toast.success("Empresa criada!");
    navigate({ to: "/app/$slug/dashboard", params: { slug: comp.slug }, replace: true });
  };

  const initial = profile?.name?.charAt(0).toUpperCase() ?? "U";

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex items-center gap-2">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md">
              <span className="text-xl font-bold">{initial}</span>
            </div>
            <span className="text-2xl font-bold tracking-tight">
              <span className="text-primary">U</span>vendedor
            </span>
          </div>
          <h1 className="text-2xl font-bold">Configure sua empresa</h1>
          <p className="mt-1 text-sm text-muted-foreground">Preencha os dados para começar</p>
        </div>

        <form onSubmit={submit} className="space-y-4 rounded-xl border bg-card p-6 shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Store className="h-5 w-5" />
          </div>

          <div>
            <Label htmlFor="cname">Nome da Empresa *</Label>
            <Input id="cname" placeholder="Minha Loja de Peças" value={name}
              onChange={(e) => { setName(e.target.value); if (!slug) setSlug(slugify(e.target.value)); }} required />
          </div>

          <div>
            <Label htmlFor="cslug">URL da Loja</Label>
            <div className="flex overflow-hidden rounded-md border">
              <span className="flex items-center bg-muted px-3 text-sm text-muted-foreground">uvendedor.app/</span>
              <input id="cslug" className="flex-1 bg-background px-3 py-2 text-sm outline-none"
                placeholder="minha-loja" value={slug} onChange={(e) => setSlug(slugify(e.target.value))} required />
            </div>
          </div>

          <div>
            <Label htmlFor="cwhats">WhatsApp da Loja</Label>
            <Input id="cwhats" placeholder="(11) 99999-9999" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
          </div>

          <div>
            <Label htmlFor="cdesc">Descrição</Label>
            <textarea id="cdesc"
              className="flex min-h-[88px] w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
              placeholder="Breve descrição da sua empresa..." value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>

          <Button type="submit" className="w-full" disabled={busy || !name}>
            {busy ? "Criando..." : "Criar Empresa →"}
          </Button>
        </form>
      </div>
    </div>
  );
}
