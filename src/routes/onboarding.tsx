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
  const root = base || `loja-${Math.random().toString(36).slice(2, 6)}`;
  let candidate = root;
  for (let i = 0; i < 6; i++) {
    const { data, error } = await supabase.from("companies").select("id").eq("slug", candidate).maybeSingle();
    if (error) {
      // Não dá para afirmar que o slug está livre: nesse caso preferimos um
      // sufixo aleatório a arriscar colisão de slug.
      console.error("[onboarding] falha ao verificar slug disponível:", error.message);
      return `${root}-${Math.random().toString(36).slice(2, 7)}`;
    }
    if (!data) return candidate;
    candidate = `${root}-${Math.random().toString(36).slice(2, 7)}`;
  }
  return `${root}-${Date.now().toString(36)}`;
}

const onlyDigits = (v: string) => v.replace(/\D/g, "");
const maskCPF = (v: string) => onlyDigits(v).slice(0, 11)
  .replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2");
const maskCNPJ = (v: string) => onlyDigits(v).slice(0, 14)
  .replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
  .replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d)/, "$1-$2");

function OnboardingPage() {
  const { session, loading, user, refresh } = useAuth();
  const navigate = useNavigate();
  const [entityType, setEntityType] = useState<"PF" | "PJ">("PF");
  const [ownerName, setOwnerName] = useState("");
  const [taxId, setTaxId] = useState("");
  const [legalName, setLegalName] = useState("");
  const [tradeName, setTradeName] = useState("");
  const [busy, setBusy] = useState(false);

  if (loading) return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Carregando...</div>;
  if (!session) return <Navigate to="/login" replace />;

  const taxIdDigits = onlyDigits(taxId);
  const taxOk = entityType === "PF" ? taxIdDigits.length === 11 : taxIdDigits.length === 14;
  const canSubmit = ownerName.trim() && taxOk && tradeName.trim() && (entityType === "PF" || legalName.trim());

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !canSubmit) return;
    setBusy(true);
    try {
      // Atualiza nome do perfil com o nome informado (ignora nome vindo do Google)
      const { error: pErr } = await supabase.from("profiles")
        .update({ name: ownerName.trim() }).eq("id", user.id);
      if (pErr) throw pErr;

      const slug = await uniqueSlug(slugify(tradeName));
      // Criação atômica (empresa + proprietário) via rotina segura no banco.
      const { data: rows, error } = await supabase.rpc("create_company_with_owner", {
        _name: tradeName.trim(),
        _slug: slug,
        _entity_type: entityType,
        _tax_id: taxIdDigits,
        _legal_name: entityType === "PJ" ? legalName.trim() : "",
      });
      const comp = Array.isArray(rows) ? rows[0] : null;
      if (error || !comp) throw new Error(error?.message ?? "Erro ao criar empresa");

      await refresh();
      // O refresh já seleciona a empresa recém-criada (única vínculo ativo)
      // e persiste a escolha no localStorage.
      toast.success("Tudo pronto! Bem-vindo.");
      navigate({ to: "/app/$slug/dashboard", params: { slug: comp.slug }, replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao criar empresa");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F8F9FB] px-4 py-8">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Sparkles className="h-5 w-5" />
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-[#0F172A]">Vamos começar</h1>
          <p className="mt-2 text-[#64748B]">Conte um pouco sobre o seu negócio</p>
        </div>

        <form onSubmit={submit} className="space-y-4 rounded-2xl border border-border bg-background p-6 shadow-sm">
          <div>
            <Label className="mb-2 block text-sm">Tipo de pessoa</Label>
            <div className="grid grid-cols-2 gap-2">
              {(["PF", "PJ"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setEntityType(t)}
                  className={`h-11 rounded-md border text-sm font-medium transition ${
                    entityType === t ? "border-primary bg-primary/10 text-primary" : "border-border bg-background text-muted-foreground hover:bg-accent"
                  }`}
                >
                  {t === "PF" ? "Pessoa Física" : "Pessoa Jurídica"}
                </button>
              ))}
            </div>
          </div>

          <div>
            <Label htmlFor="owner" className="mb-1 block text-sm">
              {entityType === "PF" ? "Nome completo" : "Nome completo do sócio/proprietário"}
            </Label>
            <Input id="owner" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} className="h-11" required />
          </div>

          <div>
            <Label htmlFor="taxid" className="mb-1 block text-sm">{entityType === "PF" ? "CPF" : "CNPJ"}</Label>
            <Input
              id="taxid"
              inputMode="numeric"
              value={taxId}
              onChange={(e) => setTaxId(entityType === "PF" ? maskCPF(e.target.value) : maskCNPJ(e.target.value))}
              placeholder={entityType === "PF" ? "000.000.000-00" : "00.000.000/0000-00"}
              className="h-11"
              required
            />
          </div>

          {entityType === "PJ" && (
            <div>
              <Label htmlFor="legal" className="mb-1 block text-sm">Razão social</Label>
              <Input id="legal" value={legalName} onChange={(e) => setLegalName(e.target.value)} className="h-11" required />
            </div>
          )}

          <div>
            <Label htmlFor="trade" className="mb-1 block text-sm">Nome fantasia</Label>
            <Input
              id="trade"
              value={tradeName}
              onChange={(e) => setTradeName(e.target.value)}
              placeholder="Ex: Auto Peças do João"
              className="h-11"
              required
            />
          </div>

          <Button type="submit" className="h-11 w-full text-base" disabled={busy || !canSubmit}>
            {busy ? "Criando..." : "Criar minha empresa"}
          </Button>
          <p className="text-center text-xs text-muted-foreground">Você poderá ajustar todos os detalhes depois.</p>
        </form>
      </div>
    </div>
  );
}
