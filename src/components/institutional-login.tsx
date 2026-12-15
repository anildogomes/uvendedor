import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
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

/**
 * TELA DE LOGIN INSTITUCIONAL do uVendedor.
 *
 * É exclusiva de DISTRIBUIDORES e COLABORADORES (equipe do CRM). O lojista
 * da loja virtual privada NUNCA chega aqui: a loja abre o `StoreAuthDialog`
 * white-label por cima da própria página da loja.
 */

export type InstitutionalLoginProps = {
  /** Caminho interno para onde ir depois do login (ex.: `/app/x/dashboard`). */
  redirect?: string;
  /** Aba inicial ("signin" = Entrar, "signup" = Criar conta). */
  mode?: "signin" | "signup";
};

export function isSafeInternalPath(p?: string): p is string {
  return !!p && p.startsWith("/") && !p.startsWith("//");
}

export function InstitutionalLogin({ redirect, mode = "signin" }: InstitutionalLoginProps) {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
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
      toast.success("Bem-vindo de volta! Bom te ver por aqui.");
    } catch (error) {
      console.error("[auth] falha ao entrar com e-mail e senha:", error);
      toast.error("Não conseguimos conectar agora. Confira sua internet e tente novamente.");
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
          ? "Conta criada! Seu painel está pronto para usar."
          : "Conta criada! Enviamos um link de confirmação para o seu e-mail.",
      );
    } catch (error) {
      console.error("[auth] falha ao criar conta:", error);
      toast.error("Não conseguimos criar sua conta agora. Confira sua internet e tente novamente.");
    } finally {
      setBusy(false);
    }
  };

  const signInGoogle = async () => {
    const target = isSafeInternalPath(redirect) ? redirect : "/dashboard";
    try {
      await signInWithGoogle(target);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível entrar com o Google. Tente novamente.");
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 px-4">
      <div className="w-full max-w-md rounded-lg border bg-card p-8 shadow-sm">
        <div className="mb-6 text-center">
          <img src={logoAsset.url} alt="Uvendedor" className="mx-auto mb-3 h-16 w-16 object-contain" />
          <h1 className="text-2xl font-bold">Uvendedor</h1>
          <p className="mt-1 text-sm text-muted-foreground">Entre para acessar o painel da sua empresa</p>
        </div>

        <Tabs defaultValue={mode} className="w-full">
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
                {busy ? "Entrando..." : "Entrar no painel"}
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
                {busy ? "Criando sua conta..." : "Criar minha conta grátis"}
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
