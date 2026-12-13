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
  head: () => ({ meta: [
    { title: "Aceitar convite — Uvendedor" },
    { name: "description", content: "Aceite um convite para a equipe Uvendedor com seu e-mail confirmado." },
    { property: "og:title", content: "Aceitar convite — Uvendedor" },
    { property: "og:description", content: "Entre na equipe Uvendedor com seu e-mail confirmado." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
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
    // Token vazio ou malformado
    if (!token || typeof token !== "string" || token.trim().length < 10) {
      setError("Este link de convite parece inválido ou está incompleto. Solicite um novo convite ao proprietário da empresa.");
      setFetching(false);
      return;
    }

    (async () => {
      try {
        const { data, error: rpcError } = await (supabase.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)("get_invite_by_token", { _token: token });
        if (rpcError) {
          // Erro de conexão ou permissão
          setError(`Não foi possível verificar o convite. Tente novamente em instantes. (${rpcError.message})`);
        } else {
          const row = Array.isArray(data) ? (data[0] as Record<string, unknown> | undefined) : (data as Record<string, unknown> | null);
          if (!row || Object.keys(row).length === 0) {
            setError("Este convite não foi encontrado. Ele pode ter sido revogado ou já ter sido utilizado.");
          } else {
            setInvite({
              id: row.id as string,
              email: row.email as string,
              role: row.role as "OWNER" | "SELLER",
              company_id: row.company_id as string,
              status: row.status as string,
              expires_at: row.expires_at as string,
              company: row.company_name
                ? { name: row.company_name as string, slug: row.company_slug as string }
                : null,
            });
          }
        }
      } catch {
        setError("Ocorreu um erro ao carregar o convite. Verifique sua conexão e tente novamente.");
      } finally {
        setFetching(false);
      }
    })();
  }, [token]);

  const accept = async () => {
    if (!invite || !user) return;
    setBusy(true);
    try {
      await acceptInvite();
    } catch (error) {
      console.error("[invite] falha ao aceitar o convite:", error);
      toast.error("Ocorreu um erro ao aceitar o convite. Verifique sua conexão e tente novamente.");
    } finally {
      setBusy(false);
    }
  };

  const acceptInvite = async () => {
    const currentInvite = invite;
    if (!currentInvite) return;
    // Revalida sessão e e-mail
    const { data: fresh, error: uErr } = await supabase.auth.getUser();
    if (uErr || !fresh?.user) {
      if (typeof window !== "undefined") {
        window.localStorage.setItem("uvendedor.pendingInviteToken", token);
      }
      await supabase.auth.signOut();
      toast.error("Sua sessão expirou. Entre novamente para aceitar o convite.");
      navigate({ to: "/login", replace: true });
      return;
    }

    const userEmail = fresh.user.email ?? "";
    if (!fresh.user.email_confirmed_at) {
      toast.error("Confirme seu e-mail antes de aceitar o convite.");
      return;
    }
    const inviteEmail = currentInvite.email ?? "";
    if (userEmail.toLowerCase() !== inviteEmail.toLowerCase()) {
      toast.error(`Este convite é para ${currentInvite.email}. Entre com essa conta para aceitar.`);
      return;
    }

    // Validação extra: token deve ser string não-vazia para evitar RPC com null
    const safeToken = typeof token === "string" && token.length > 0 ? token : null;
    if (!safeToken) {
      toast.error("Token inválido.");
      return;
    }

    type RpcResult = { slug?: string } | null;
    type RpcError = { message: string } | null;
    const rpc = supabase.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: RpcResult; error: RpcError }>;
    const { data, error: rErr } = await rpc("accept_invite", { _token: safeToken });
    if (rErr) {
      const msg = rErr.message || "Falha ao aceitar convite.";
      if (msg.includes("invite_email_not_confirmed")) toast.error("Confirme seu e-mail antes de aceitar o convite.");
      else if (msg.includes("invite_email_mismatch")) toast.error("E-mail do convite não confere com a sua conta.");
      else if (msg.includes("invite_expired")) toast.error("Convite expirado.");
      else if (msg.includes("invite_not_pending")) toast.error("Convite já utilizado ou revogado.");
      else if (msg.includes("invite_not_found")) toast.error("Convite não encontrado.");
      else toast.error(msg);
      return;
    }

    if (typeof window !== "undefined") {
      window.localStorage.removeItem("uvendedor.pendingInviteToken");
    }
    await refresh();
    toast.success("Convite aceito!");

    // Só navega para slug se ele realmente pertence à empresa do convite (previne redirect abusivo)
    const targetSlug = (data as RpcResult)?.slug ?? currentInvite.company?.slug;
    if (targetSlug && typeof targetSlug === "string") {
      navigate({ to: "/app/$slug/dashboard", params: { slug: targetSlug }, replace: true });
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
                to="/login"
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
