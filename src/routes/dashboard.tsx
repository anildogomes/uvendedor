import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/dashboard")({
  head: () => ({ meta: [{ title: "Painel — Uvendedor" }] }),
  component: DashboardDispatcher,
});

function DashboardDispatcher() {
  const { session, loading, memberships, currentCompanyId, profile } = useAuth();

  if (loading) {
    return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Carregando...</div>;
  }
  if (!session) return <Navigate to="/auth" replace />;
  if (!profile) {
    return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Carregando perfil...</div>;
  }

  if (memberships.length === 0) {
    if (typeof window !== "undefined") {
      const pending = window.localStorage.getItem("uvendedor.pendingInviteToken");
      if (pending) {
        return <Navigate to="/invite" search={{ token: pending }} replace />;
      }
    }
    return <Navigate to="/onboarding" replace />;
  }

  if (memberships.length === 1) {
    return <Navigate to="/app/$slug/dashboard" params={{ slug: memberships[0].company!.slug }} replace />;
  }

  // multiple memberships
  const current = memberships.find((m) => m.company_id === currentCompanyId);
  if (current?.company) {
    return <Navigate to="/app/$slug/dashboard" params={{ slug: current.company.slug }} replace />;
  }
  return <Navigate to="/select-company" replace />;
}
