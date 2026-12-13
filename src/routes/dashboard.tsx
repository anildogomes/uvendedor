import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AlertTriangle, RotateCw } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { possuiVinculoLojista } from "@/lib/distribuidor-lojistas";
import { LojistaSemAcesso } from "@/components/lojista-sem-acesso";

export const Route = createFileRoute("/dashboard")({
  head: () => ({ meta: [{ title: "Painel — Uvendedor" }] }),
  component: DashboardDispatcher,
});

function DashboardDispatcher() {
  const { session, loading, memberships, currentCompanyId, profile, authError, refresh, signOut } = useAuth();
  // O usuário é LOJISTA (vinculado a uma distribuidora) e não colaborador?
  // Nesse caso o painel do CRM não se aplica — ele volta para a loja.
  const [isLojista, setIsLojista] = useState<boolean | null>(null);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    void possuiVinculoLojista(supabase).then((result) => {
      if (!cancelled) setIsLojista(result);
    });
    return () => {
      cancelled = true;
    };
  }, [session]);

  if (loading) {
    return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Carregando...</div>;
  }
  if (!session) return <Navigate to="/login" replace />;

  // Falha ao carregar o perfil/empresas: mostra o erro real em vez de ficar
  // em "Carregando perfil..." indefinidamente.
  if (!profile && authError) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="w-full max-w-md rounded-xl border bg-card p-6 text-center shadow-sm">
          <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-full bg-destructive/10 text-destructive">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-lg font-semibold">Não foi possível carregar seus dados</h1>
          <p className="mt-2 text-sm text-muted-foreground">{authError}</p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Button onClick={() => void refresh()} className="gap-2">
              <RotateCw className="h-4 w-4" aria-hidden="true" />
              Tentar novamente
            </Button>
            <Button variant="outline" onClick={() => void signOut()}>Sair</Button>
          </div>
        </div>
      </div>
    );
  }

  if (!profile) {
    return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Carregando perfil...</div>;
  }

  // Conta suspensa pelo administrador do SaaS: o acesso ao app é negado.
  if (profile.suspended) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
        <h1 className="text-xl font-semibold">Acesso suspenso</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          O acesso desta conta foi suspenso pelo administrador da plataforma. Entre em contato com o suporte para reativar.
        </p>
        <Button variant="outline" onClick={() => void signOut()}>Sair</Button>
      </div>
    );
  }

  // O administrador do SaaS não usa o CRM de distribuidora: o acesso dele é o
  // console de gestão de contas dos clientes.
  if (profile.role === "admin") {
    return <Navigate to="/admin" replace />;
  }

  if (memberships.length === 0) {
    // Aguarda a checagem de vínculo: sem ela, um lojista seria manda(o) para
    // o onboarding (criando uma empresa por engano) antes de sabermos.
    if (isLojista === null) {
      return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Carregando...</div>;
    }
    // Lojista da loja virtual: não é distribuidor/colaborador — o painel do
    // CRM não se aplica a ele (antes ele caía no onboarding e criava uma
    // empresa por engano).
    if (isLojista === true) return <LojistaSemAcesso />;
    if (typeof window !== "undefined") {
      const pending = window.localStorage.getItem("uvendedor.pendingInviteToken");
      if (pending) {
        return <Navigate to="/invite" search={{ token: pending }} replace />;
      }
    }
    return <Navigate to="/onboarding" replace />;
  }

  if (memberships.length === 1) {
    const only = memberships[0].company;
    if (!only) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
          <h1 className="text-xl font-semibold">Empresa indisponível</h1>
          <p className="max-w-md text-sm text-muted-foreground">
            Não foi possível carregar os dados da sua empresa. Entre novamente para tentar novamente.
          </p>
        </div>
      );
    }
    return <Navigate to="/app/$slug/dashboard" params={{ slug: only.slug }} replace />;
  }

  // multiple memberships
  const current = memberships.find((m) => m.company_id === currentCompanyId);
  if (current?.company) {
    return <Navigate to="/app/$slug/dashboard" params={{ slug: current.company.slug }} replace />;
  }
  return <Navigate to="/select-company" replace />;
}
