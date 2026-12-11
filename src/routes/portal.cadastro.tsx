import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AlertTriangle, Building2, Loader2, Save, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PortalPageHeader } from "@/components/portal/distributor-card";
import type { B2bPortalProfile } from "@/lib/b2b-portal";
import { formatDateTime } from "@/lib/b2b-orders";

/**
 * ETAPA 7 — MEU CADASTRO
 *
 * Dados cadastrais GLOBAIS do lojista (perfil único, ligado a
 * `auth.users`). O lojista pode ver e atualizar nome, razão social,
 * telefone, documento e PF/PJ.
 *
 * O que NÃO é alterável aqui:
 *  - e-mail e situação (status) do cadastro — Status é decididO pela
 *    plataforma/distribuidora; alterar direto permitiria burlar bloqueio;
 *  - dados comerciais (condições, listas de preço, carrinhos e pedidos),
 *    que permanecem vinculados a CADA distribuidora.
 *
 * A gravação é feita pelo backend (`b2b_update_my_profile`), que aceita
 * apenas os campos permitidos — o frontend nunca escreve direto na
 * tabela.
 */

export const Route = createFileRoute("/portal/cadastro")({
  head: () => ({
    meta: [
      { title: "Meu Cadastro — Portal do Lojista" },
      {
        name: "description",
        content: "Consulte e atualize os seus dados cadastrais globais.",
      },
    ],
  }),
  component: MyProfilePage,
});

const STATUS_LABEL: Record<string, string> = {
  active: "Cadastro ativo",
  blocked: "Cadastro bloqueado",
};

function MyProfilePage() {
  const [profile, setProfile] = useState<B2bPortalProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [phone, setPhone] = useState("");
  const [document, setDocument] = useState("");
  const [customerType, setCustomerType] = useState("PF");

  const applyProfile = useCallback((data: B2bPortalProfile | null) => {
    setProfile(data);
    if (!data) return;
    setName(data.name ?? "");
    setCompanyName(data.company_name ?? "");
    setPhone(data.phone ?? "");
    setDocument(data.document ?? "");
    setCustomerType(data.customer_type === "PJ" ? "PJ" : "PF");
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase.rpc("b2b_my_profile");
    setLoading(false);
    if (err) {
      setError(err.message || "Não foi possível carregar seu cadastro.");
      return;
    }
    const row = (data ?? [])[0] as B2bPortalProfile | undefined;
    applyProfile(row ?? null);
  }, [applyProfile]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    setSaving(true);
    const { data, error: err } = await supabase.rpc("b2b_update_my_profile", {
      p_name: name,
      p_company_name: companyName || null,
      p_phone: phone || null,
      p_document: document || null,
      p_customer_type: customerType,
    });
    setSaving(false);
    if (err) {
      toast.error(err.message || "Não foi possível salvar seu cadastro.");
      return;
    }
    const row = (data ?? [])[0] as B2bPortalProfile | undefined;
    applyProfile(row ?? null);
    toast.success("Cadastro atualizado.");
  };

  return (
    <div>
      <PortalPageHeader
        title="Meu Cadastro"
        description="Estes são os seus dados globais de lojista. Condições comerciais, listas de preço, carrinhos e pedidos continuam vinculados a cada distribuidora."
      />

      <div className="mx-auto w-full max-w-3xl space-y-5 px-4 py-5 sm:px-6 sm:py-8">
        {error && (
          <div className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="flex-1">
              <p className="font-medium">Não foi possível carregar seu cadastro.</p>
              <p className="mt-1 text-destructive/90">{error}</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => void load()}>
              Tentar novamente
            </Button>
          </div>
        )}

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-56 w-full" />
          </div>
        ) : (
          <>
            <section className="rounded-xl border bg-card p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
                    <Building2 className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold">Identificação da conta</p>
                    <p className="text-xs text-muted-foreground">{profile?.email ?? "—"}</p>
                  </div>
                </div>
                <Badge
                  variant="outline"
                  className={
                    profile?.status === "active"
                      ? "bg-primary/10 text-primary border-primary/25"
                      : "bg-destructive/10 text-destructive border-destructive/25"
                  }
                >
                  {STATUS_LABEL[profile?.status ?? ""] ?? "Situação desconhecida"}
                </Badge>
              </div>

              <p className="mt-4 flex items-start gap-2 rounded-lg bg-muted/50 p-3 text-xs leading-relaxed text-muted-foreground">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  O e-mail de acesso e a situação do cadastro não podem ser alterados por aqui —
                  isso é responsabilidade da plataforma e das distribuidoras. Se precisar mudar o
                  e-mail, fale com o suporte.
                </span>
              </p>

              {profile?.updated_at ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  Última atualização: {formatDateTime(profile.updated_at)}
                </p>
              ) : null}
            </section>

            <section className="rounded-xl border bg-card p-4 sm:p-5">
              <h2 className="text-sm font-semibold">Dados cadastrais</h2>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="cadastro-nome">Nome do responsável pela compra *</Label>
                  <Input
                    id="cadastro-nome"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Nome do responsável"
                    autoComplete="name"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="cadastro-empresa">Razão social / nome da empresa</Label>
                  <Input
                    id="cadastro-empresa"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="Nome da empresa"
                    autoComplete="organization"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cadastro-telefone">Telefone</Label>
                  <Input
                    id="cadastro-telefone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="(00) 00000-0000"
                    inputMode="tel"
                    autoComplete="tel"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cadastro-documento">CPF / CNPJ</Label>
                  <Input
                    id="cadastro-documento"
                    value={document}
                    onChange={(e) => setDocument(e.target.value)}
                    placeholder="000.000.000-00"
                    inputMode="numeric"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cadastro-tipo">Tipo de cliente</Label>
                  <Select value={customerType} onValueChange={setCustomerType}>
                    <SelectTrigger id="cadastro-tipo">
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PF">Pessoa física</SelectItem>
                      <SelectItem value="PJ">Pessoa jurídica</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="mt-5 flex justify-end">
                <Button size="sm" disabled={saving || !name.trim()} onClick={() => void save()}>
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-4 w-4" aria-hidden="true" />
                  )}
                  Salvar alterações
                </Button>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
