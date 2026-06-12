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
  const { profile, signOut, refreshProfile } = useAuth();
  const [company, setCompany] = useState<{ id: string; name: string; slug: string } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!profile?.company_id) {
      setLoading(false);
      return;
    }
    supabase
      .from("companies")
      .select("id, name, slug")
      .eq("id", profile.company_id)
      .maybeSingle()
      .then(({ data }) => {
        setCompany(data);
        setLoading(false);
      });
  }, [profile?.company_id]);

  if (loading) {
    return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Carregando painel...</div>;
  }

  if (profile && !profile.company_id) {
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
  const { user } = useAuth();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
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
      .insert({ name, slug: finalSlug })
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

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 px-4">
      <form onSubmit={submit} className="w-full max-w-md space-y-4 rounded-lg border bg-card p-8 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold">Criar sua empresa</h1>
          <p className="mt-1 text-sm text-muted-foreground">Configure sua conta para começar a usar o Uvendedor.</p>
        </div>
        <div>
          <Label htmlFor="cname">Nome da empresa</Label>
          <Input id="cname" value={name} onChange={(e) => { setName(e.target.value); if (!slug) setSlug(slugify(e.target.value)); }} required />
        </div>
        <div>
          <Label htmlFor="cslug">Slug (URL pública)</Label>
          <Input id="cslug" value={slug} onChange={(e) => setSlug(slugify(e.target.value))} required />
          <p className="mt-1 text-xs text-muted-foreground">/store/{slug || "sua-empresa"}</p>
        </div>
        <Button type="submit" className="w-full" disabled={busy || !name}>
          {busy ? "Criando..." : "Criar empresa"}
        </Button>
      </form>
    </div>
  );
}
