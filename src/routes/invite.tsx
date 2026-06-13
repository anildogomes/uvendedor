import { createFileRoute, useNavigate, useSearch, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Mail, CheckCircle2, XCircle } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

interface InviteData {
  id: string;
  email: string;
  role: "OWNER" | "SELLER";
  company_id: string;
  status: string;
  expires_at: string;
  company: { name: string; slug: string } | null;
}

export const Route = createFileRoute("/invite")({
  head: () => ({ meta: [{ title: "Aceitar convite — Uvendedor" }] }),
  validateSearch: (s: Record<string, unknown>) => ({ token: typeof s.token === "string" ? s.token : "" }),
  component: InvitePage,
});

function InvitePage() {
  const { token } = useSearch({ from: "/invite" });
  const { session, loading, user, refresh } = useAuth();
  const navigate = useNavigate();
  const [invite, setInvite] = useState<InviteData | null>(null);
  const [fetching, setFetching] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) { setError("Token inválido."); setFetching(false); return; }
    supabase
      .from("invites")
      .select("id, email, role, company_id, status, expires_at, company:companies(name, slug)")
      .eq("token", token)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error || !data) setError("Convite não encontrado.");
        else setInvite(data as unknown as InviteData);
        setFetching(false);
      });
  }, [token]);

  const accept = async () => {
    if (!invite || !user) return;
    setBusy(true);

    // Revalidar o usuário no servidor — a sessão local pode estar obsoleta
    // (usuário deletado/recriado), o que faria o FK auth.users falhar.
    const { data: fresh, error: uErr } = await supabase.auth.getUser();
    if (uErr || !fresh?.user) {
      if (typeof window !== "undefined") {
        window.localStorage.setItem("uvendedor.pendingInviteToken", token);
      }
      await supabase.auth.signOut();
      toast.error("Sua sessão expirou. Entre novamente para aceitar o convite.");
      setBusy(false);
      navigate({ to: "/auth", replace: true });
      return;
    }
    const authUserId = fresh.user.id;

    const { error: mErr } = await supabase.from("memberships").upsert(
      { user_id: authUserId, company_id: invite.company_id, role: invite.role, status: "ACTIVE" },
      { onConflict: "user_id,company_id" },
    );
    if (mErr) {
      // FK violation = usuário não existe mais em auth.users — forçar re-login
      if (mErr.code === "23503" || mErr.message.toLowerCase().includes("foreign key")) {
        if (typeof window !== "undefined") {
          window.localStorage.setItem("uvendedor.pendingInviteToken", token);
        }
        await supabase.auth.signOut();
        toast.error("Conta inválida. Faça login novamente para aceitar o convite.");
        setBusy(false);
        navigate({ to: "/auth", replace: true });
        return;
      }
      toast.error(mErr.message);
      setBusy(false);
      return;
    }
    await supabase.from("invites").update({ status: "ACCEPTED" }).eq("id", invite.id);
    if (typeof window !== "undefined") {
      window.localStorage.removeItem("uvendedor.pendingInviteToken");
    }
    await refresh();
    toast.success("Convite aceito!");
    if (invite.company) {
      navigate({ to: "/app/$slug/dashboard", params: { slug: invite.company.slug }, replace: true });
    } else {
      navigate({ to: "/dashboard", replace: true });
    }
  };

  if (fetching || loading) {
    return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Carregando convite...</div>;
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 px-4 py-10">
      <div className="w-full max-w-md rounded-xl border bg-card p-8 shadow-sm">
        <div className="mb-4 flex justify-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Mail className="h-6 w-6" />
          </div>
        </div>

        {error || !invite ? (
          <div className="text-center">
            <XCircle className="mx-auto h-8 w-8 text-destructive" />
            <h1 className="mt-3 text-xl font-bold">Convite inválido</h1>
            <p className="mt-1 text-sm text-muted-foreground">{error ?? "Convite não encontrado."}</p>
            <Link to="/"><Button variant="outline" className="mt-4">Voltar ao início</Button></Link>
          </div>
        ) : invite.status !== "PENDING" ? (
          <div className="text-center">
            <h1 className="text-xl font-bold">Convite indisponível</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Este convite já foi {invite.status === "ACCEPTED" ? "aceito" : "revogado"}.
            </p>
            <Link to="/dashboard"><Button className="mt-4">Ir para o painel</Button></Link>
          </div>
        ) : new Date(invite.expires_at).getTime() < Date.now() ? (
          <div className="text-center">
            <h1 className="text-xl font-bold">Convite expirado</h1>
            <p className="mt-1 text-sm text-muted-foreground">Solicite um novo convite ao proprietário.</p>
          </div>
        ) : (
          <div className="text-center">
            <h1 className="text-xl font-bold">Você foi convidado</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              para entrar em <span className="font-semibold text-foreground">{invite.company?.name}</span> como{" "}
              <span className="font-semibold text-foreground">{invite.role === "OWNER" ? "Proprietário" : "Vendedor"}</span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">E-mail do convite: {invite.email}</p>

            {!session ? (
              <Link
                to="/auth"
                onClick={() => {
                  if (typeof window !== "undefined") {
                    window.localStorage.setItem("uvendedor.pendingInviteToken", token);
                  }
                }}
              >
                <Button className="mt-6 w-full">Entrar ou criar conta para aceitar</Button>
              </Link>
            ) : (
              <Button className="mt-6 w-full gap-2" onClick={accept} disabled={busy}>
                <CheckCircle2 className="h-4 w-4" /> {busy ? "Aceitando..." : "Aceitar convite"}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
