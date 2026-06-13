import { createFileRoute, useNavigate, Navigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Sparkles } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/onboarding")({
  head: () => ({ meta: [{ title: "Bem-vindo — Uvendedor" }] }),
  component: OnboardingPage,
});

const slugify = (v: string) =>
  v.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

async function uniqueSlug(base: string) {
  let candidate = base || `loja-${Math.random().toString(36).slice(2, 6)}`;
  for (let i = 0; i < 5; i++) {
    const { data } = await supabase.from("companies").select("id").eq("slug", candidate).maybeSingle();
    if (!data) return candidate;
    candidate = `${base}-${Math.random().toString(36).slice(2, 5)}`;
  }
  return `${base}-${Date.now().toString(36)}`;
}

function OnboardingPage() {
  const { session, loading, user, memberships, refresh, switchCompany } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  if (loading) return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Carregando...</div>;
  if (!session) return <Navigate to="/auth" replace />;
  // Note: usuários com memberships existentes (ex: vendedor convidado) também
  // podem acessar essa tela para criar a própria empresa e se tornar OWNER dela.


  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !name.trim()) return;
    setBusy(true);
    const slug = await uniqueSlug(slugify(name));
    const { data: comp, error } = await supabase
      .from("companies")
      .insert({ name: name.trim(), slug })
      .select("id, slug")
      .single();
    if (error || !comp) { toast.error(error?.message ?? "Erro ao criar empresa"); setBusy(false); return; }
    const { error: mErr } = await supabase.from("memberships").insert({
      user_id: user.id, company_id: comp.id, role: "OWNER", status: "ACTIVE",
    });
    if (mErr) { toast.error(mErr.message); setBusy(false); return; }
    switchCompany(comp.id);
    await refresh();
    toast.success("Tudo pronto! Bem-vindo.");
    navigate({ to: "/app/$slug/dashboard", params: { slug: comp.slug }, replace: true });
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F8F9FB] px-4">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Sparkles className="h-5 w-5" />
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-[#0F172A]">
            Vamos começar
          </h1>
          <p className="mt-2 text-[#64748B]">Qual o nome da sua loja?</p>
        </div>

        <form onSubmit={submit} className="rounded-2xl border border-border bg-background p-6 shadow-sm">
          <Label htmlFor="cname" className="sr-only">Nome da empresa</Label>
          <Input
            id="cname"
            autoFocus
            placeholder="Ex: Auto Peças do João"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-12 text-base"
            required
          />
          <Button type="submit" className="mt-4 h-12 w-full text-base" disabled={busy || !name.trim()}>
            {busy ? "Criando..." : "Criar minha empresa"}
          </Button>
          <p className="mt-4 text-center text-xs text-muted-foreground">
            Você poderá ajustar todos os detalhes depois.
          </p>
        </form>
      </div>
    </div>
  );
}
