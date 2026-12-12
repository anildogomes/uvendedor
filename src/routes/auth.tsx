import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { consumeOAuthRedirectTarget, signInWithGoogle } from "@/integrations/lovable";
import { useAuth } from "@/hooks/use-auth";
import { translateAuthError, useStoreSignup } from "@/hooks/use-store-signup";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import logoAsset from "@/assets/logo.png.asset.json";

type AuthSearch = { redirect?: string; mode?: "signin" | "signup" };

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): AuthSearch => ({
    redirect: typeof search.redirect === "string" ? search.redirect : undefined,
    // `mode=signup` abre direto a aba "Criar conta" (usado pela loja virtual).
    mode: search.mode === "signup" ? "signup" : "signin",
  }),
  head: () => ({
    meta: [
      { title: "Entrar — Uvendedor" },
      { name: "description", content: "Acesse sua conta Uvendedor ou crie uma nova empresa." },
    ],
  }),
  component: AuthPage,
});

function isSafeInternalPath(p?: string): p is string {
  return !!p && p.startsWith("/") && !p.startsWith("//");
}

function AuthPage() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const { redirect, mode } = Route.useSearch();
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const signup = useStoreSignup();

  useEffect(() => {
    if (!loading && session) {
      const stored = consumeOAuthRedirectTarget();
      const target = stored ?? (isSafeInternalPath(redirect) ? redirect : "/dashboard");
      navigate({ to: target, replace: true });
    }
  }, [session, loading, navigate, redirect]);

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        toast.error(translateAuthError(error.message));
        return;
      }
      toast.success("Bem-vindo de volta!");
    } catch (error) {
      console.error("[auth] falha ao entrar com e-mail e senha:", error);
      toast.error("Não foi possível entrar. Verifique sua conexão e tente novamente.");
    } finally {
      setBusy(false);
    }
  };

  const signUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const result = await signup({ email, password, name });
      if (!result.ok) {
        toast.error(result.mensagem);
        return;
      }
      toast.success(
        result.session
          ? "Conta criada! Bem-vindo ao painel."
          : "Conta criada! Verifique seu e-mail se a confirmação estiver ativada.",
      );
    } catch (error) {
      console.error("[auth] falha ao criar conta:", error);
      toast.error("Não foi possível criar a conta. Verifique sua conexão e tente novamente.");
    } finally {
      setBusy(false);
    }
  };

  const signInGoogle = async () => {
    const target = isSafeInternalPath(redirect) ? redirect : "/dashboard";
    try {
      await signInWithGoogle(target);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao entrar com Google");
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 px-4">
      <div className="w-full max-w-md rounded-lg border bg-card p-8 shadow-sm">
        <div className="mb-6 text-center">
          <img src={logoAsset.url} alt="Uvendedor" className="mx-auto mb-3 h-16 w-16 object-contain" />
          <h1 className="text-2xl font-bold">Uvendedor</h1>
          <p className="mt-1 text-sm text-muted-foreground">Acesse o painel da sua empresa</p>
        </div>

        <Tabs defaultValue={mode ?? "signin"} className="w-full">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="signin">Entrar</TabsTrigger>
            <TabsTrigger value="signup">Criar conta</TabsTrigger>
          </TabsList>

          <TabsContent value="signin" className="mt-4">
            <form onSubmit={signIn} className="space-y-3">
              <div>
                <Label htmlFor="email">E-mail</Label>
                <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
              <div>
                <Label htmlFor="password">Senha</Label>
                <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              </div>
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? "Entrando..." : "Entrar"}
              </Button>
            </form>
          </TabsContent>

          <TabsContent value="signup" className="mt-4">
            <form onSubmit={signUp} className="space-y-3">
              <div>
                <Label htmlFor="name">Nome</Label>
                <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div>
                <Label htmlFor="email2">E-mail</Label>
                <Input id="email2" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
              <div>
                <Label htmlFor="password2">Senha</Label>
                <Input id="password2" type="password" minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} required />
              </div>
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? "Criando..." : "Criar conta"}
              </Button>
            </form>
          </TabsContent>
        </Tabs>

        <div className="my-6 flex items-center gap-2">
          <div className="h-px flex-1 bg-border" />
          <span className="text-xs text-muted-foreground">ou</span>
          <div className="h-px flex-1 bg-border" />
        </div>

        <Button variant="outline" className="w-full" onClick={signInGoogle}>
          Continuar com Google
        </Button>
      </div>
    </div>
  );
}
