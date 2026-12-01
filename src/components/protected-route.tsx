import { useNavigate } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { useAuth, type AppRole } from "@/hooks/use-auth";

interface Props {
  children: ReactNode;
  roles?: AppRole[];
}

export function ProtectedRoute({ children, roles }: Props) {
  const { session, profile, loading } = useAuth();
  const navigate = useNavigate();
  const requiresRole = Boolean(roles?.length);
  const roleAllowed = !requiresRole || (profile !== null && roles!.includes(profile.role));

  useEffect(() => {
    if (loading) return;

    if (!session) {
      navigate({ to: "/auth", replace: true });
      return;
    }

    if (requiresRole && !roleAllowed) {
      navigate({ to: "/dashboard", replace: true });
    }
  }, [loading, session, requiresRole, roleAllowed, navigate]);

  if (loading || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center" role="status" aria-live="polite">
        <p className="text-sm text-muted-foreground">Carregando...</p>
      </div>
    );
  }

  if (requiresRole && !roleAllowed) {
    return (
      <div className="flex min-h-screen items-center justify-center" role="alert">
        <p className="text-sm text-muted-foreground">Acesso negado.</p>
      </div>
    );
  }

  return <>{children}</>;
}
