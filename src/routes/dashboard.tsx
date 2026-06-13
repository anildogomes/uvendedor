import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ProtectedRoute } from "@/components/protected-route";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/dashboard")({
  head: () => ({ meta: [{ title: "Painel — Uvendedor" }] }),
  component: () => (
    <ProtectedRoute>
      <DashboardPage />
    </ProtectedRoute>
  ),
});

function DashboardPage() {
  const { profile, loading: authLoading, signOut, refreshProfile } = useAuth();
  const [company, setCompany] = useState<{ id: string; name: string; slug: string } | null>(null);
  const [companyLoading, setCompanyLoading] = useState(false);

  useEffect(() => {
    if (!profile?.company_id) {
      setCompany(null);
      return;
    }
    setCompanyLoading(true);
    supabase
      .from("companies")
      .select("id, name, slug")
      .eq("id", profile.company_id)
      .maybeSingle()
      .then(({ data }) => {
        setCompany(data);
        setCompanyLoading(false);
      });
  }, [profile?.company_id]);

  // Aguarda auth + perfil carregar antes de decidir o que mostrar.
  // Sem isso, usuário recém-criado (profile ainda null) caía direto no painel.
  if (authLoading || !profile) {
    return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Carregando painel...</div>;
  }

  if (!profile.company_id) {
    return <OnboardingCompany onCreated={refreshProfile} />;
  }

  if (companyLoading) {
    return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Carregando empresa...</div>;
  }

  // Empresa referenciada não existe mais — força reonboarding.
  if (!company) {
    return <OnboardingCompany onCreated={refreshProfile} />;
  }


  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div>
            <p className="text-xs uppercase tracking-wider text-muted-foreground">Empresa</p>
            <p className="font-semibold">{company?.name}</p>
          </div>
          <div className="flex items-center gap-3">
            {profile?.role === "admin" && (
              <Link to="/admin" className="text-sm text-muted-foreground hover:text-foreground">Admin SaaS</Link>
            )}
            {company?.slug && (
              <Link to="/store/$slug" params={{ slug: company.slug }} className="text-sm text-muted-foreground hover:text-foreground">
                Loja pública
              </Link>
            )}
            <Button variant="outline" size="sm" onClick={signOut}>Sair</Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-10">
        <h1 className="text-3xl font-bold tracking-tight">Olá, {profile?.name}</h1>
        <p className="mt-1 text-muted-foreground">
          Papel: <span className="font-medium text-foreground">{labelForRole(profile?.role)}</span>
        </p>

        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Card title="Vendas" desc="Em breve: orçamentos e pedidos do seu time." />
          <Card title="Produtos" desc="Em breve: catálogo e estoque." />
          <Card title="Metas" desc="Em breve: metas mensais por vendedor." />
        </div>
      </main>
    </div>
  );
}

function Card({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="rounded-lg border bg-card p-6">
      <h3 className="font-semibold">{title}</h3>
      <p className="mt-2 text-sm text-muted-foreground">{desc}</p>
    </div>
  );
}

function labelForRole(role?: string) {
  if (role === "admin") return "Administrador SaaS";
  if (role === "owner") return "Proprietário da empresa";
  if (role === "seller") return "Vendedor";
  return "—";
}

function OnboardingCompany({ onCreated }: { onCreated: () => Promise<void> }) {
  const { user, profile } = useAuth();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);

  const slugify = (v: string) =>
    v.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setBusy(true);
    const finalSlug = slug || slugify(name);
    const { data: comp, error } = await supabase
      .from("companies")
      .insert({ name, slug: finalSlug, whatsapp_number: whatsapp || null, description: description || null })
      .select("id")
      .single();
    if (error || !comp) {
      toast.error(error?.message ?? "Erro ao criar empresa");
      setBusy(false);
      return;
    }
    const { error: upErr } = await supabase
      .from("profiles")
      .update({ company_id: comp.id })
      .eq("id", user.id);
    if (upErr) {
      toast.error(upErr.message);
      setBusy(false);
      return;
    }
    toast.success("Empresa criada!");
    await onCreated();
    setBusy(false);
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
          <p className="mt-1 text-sm text-muted-foreground">Preencha os dados para começar a vender</p>
        </div>

        <form onSubmit={submit} className="space-y-4 rounded-xl border bg-card p-6 shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/><path d="M9 9h.01"/><path d="M9 13h.01"/><path d="M9 17h.01"/></svg>
          </div>

          <div>
            <Label htmlFor="cname">Nome da Empresa *</Label>
            <Input id="cname" placeholder="Minha Loja de Peças" value={name} onChange={(e) => { setName(e.target.value); if (!slug) setSlug(slugify(e.target.value)); }} required />
          </div>

          <div>
            <Label htmlFor="cslug">URL da Loja</Label>
            <div className="flex overflow-hidden rounded-md border">
              <span className="flex items-center bg-muted px-3 text-sm text-muted-foreground">uvendedor.app/</span>
              <input
                id="cslug"
                className="flex-1 bg-background px-3 py-2 text-sm outline-none"
                placeholder="minha-loja"
                value={slug}
                onChange={(e) => setSlug(slugify(e.target.value))}
                required
              />
            </div>
          </div>

          <div>
            <Label htmlFor="cwhats">WhatsApp da Loja</Label>
            <Input id="cwhats" placeholder="(11) 99999-9999" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
          </div>

          <div>
            <Label htmlFor="cdesc">Descrição</Label>
            <textarea
              id="cdesc"
              className="flex min-h-[88px] w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
              placeholder="Breve descrição da sua empresa..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <Button type="submit" className="w-full" disabled={busy || !name}>
            {busy ? "Criando..." : "Criar Empresa →"}
          </Button>
        </form>
      </div>
    </div>
  );
}
