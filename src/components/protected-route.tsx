import { useNavigate } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { AlertTriangle, RotateCw } from "lucide-react";
import { useAuth, type AppRole } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";

interface Props {
  children: ReactNode;
  roles?: AppRole[];
}

export function ProtectedRoute({ children, roles }: Props) {
  const { session, profile, loading, authError, refresh, signOut } = useAuth();
  const navigate = useNavigate();
  const requiresRole = Boolean(roles?.length);
  const roleAllowed = !requiresRole || (profile !== null && roles!.includes(profile.role));

  useEffect(() => {
    if (loading) return;

    if (!session) {
      navigate({ to: "/login", replace: true });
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

  // A sessão existe mas os dados do usuário não puderam ser carregados:
  // exibe o erro com ação de nova tentativa em vez de travar a página.
  if (!profile && authError) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4" role="alert">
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

  if (requiresRole && !roleAllowed) {
    return (
      <div className="flex min-h-screen items-center justify-center" role="alert">
        <p className="text-sm text-muted-foreground">Acesso negado.</p>
      </div>
    );
  }

  return <>{children}</>;
}
