import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { memo, useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Rocket, TrendingUp, BarChart3, Package, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { consumeOAuthRedirectTarget, signInWithGoogle } from "@/integrations/lovable";
import { useAuth } from "@/hooks/use-auth";
import { translateAuthError, useStoreSignup } from "@/hooks/use-store-signup";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import logoAsset from "@/assets/logo.png.asset.json";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Uvendedor — Vendas, estoque e resultados em um só painel" },
      {
        name: "description",
        content:
          "Do cadastro do produto ao pedido faturado: organize seu catálogo, controle o estoque em tempo real e decida com números na mão.",
      },
      { property: "og:title", content: "Uvendedor — Vendas, estoque e resultados em um só painel" },
      { property: "og:description", content: "Do cadastro do produto ao pedido faturado: organize seu catálogo, controle o estoque em tempo real e decida com números na mão." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LandingPage,
});

const features = [
  { icon: CheckCircle2, title: "Comece em minutos", desc: "Cadastre seus produtos e comece a vender no mesmo dia." },
  { icon: Rocket, title: "Tudo em um só painel", desc: "Produtos, pedidos, clientes e financeiro sem trocar de sistema." },
  { icon: TrendingUp, title: "Menos retrabalho", desc: "Automatize o que é repetitivo e libere tempo para vender." },
  { icon: BarChart3, title: "Mais vendas", desc: "Veja o que sai mais e aja enquanto o cliente decide." },
  { icon: Package, title: "Estoque sob controle", desc: "Alertas de reposição para não perder venda por falta de produto." },
  { icon: Users, title: "Decisão com dados", desc: "Indicadores claros para decidir com números, não com achismo." },
];

const FeaturesGrid = memo(function FeaturesGrid() {
  return (
    <div
      className="landing-rise mt-8 grid max-w-lg grid-cols-2 gap-x-5 gap-y-6 sm:grid-cols-3 sm:gap-x-6 sm:gap-y-8"
      style={{ "--d": 2 } as React.CSSProperties}
    >
      {features.map(({ icon: Icon, title, desc }) => (
        <div key={title} className="landing-feature flex flex-col items-center text-center">
          <span className="landing-feature-icon flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-inset ring-primary/10">
            <Icon className="h-6 w-6" strokeWidth={1.75} />
          </span>
          <p className="mt-3 text-sm font-semibold text-foreground">{title}</p>
          <p className="mt-1 text-xs leading-snug text-muted-foreground">{desc}</p>
        </div>
      ))}
    </div>
  );
});

type LoginCardProps = {
  busy: boolean;
  email: string;
  password: string;
  name: string;
  setEmail: (v: string) => void;
  setPassword: (v: string) => void;
  setName: (v: string) => void;
  signIn: (e: React.FormEvent) => void;
  signUp: (e: React.FormEvent) => void;
  signInGoogle: () => void;
  idPrefix: string;
};

function LoginCard(p: LoginCardProps) {
  return (
    <div className="landing-card w-full max-w-md rounded-3xl border border-border/80 bg-card p-8 shadow-[var(--shadow-3)]">
      <div className="mb-6 text-center">
        <h2 className="text-2xl font-bold tracking-tight">Uvendedor</h2>
        <p className="mt-1 text-sm text-muted-foreground">Entre para acessar o painel da sua empresa</p>
      </div>

      <Tabs defaultValue="signin" className="w-full">
        <TabsList className="grid w-full grid-cols-2 rounded-full bg-muted p-1">
          <TabsTrigger value="signin" className="rounded-full transition-all duration-200 data-[state=active]:bg-background data-[state=active]:shadow-sm">Já tenho conta</TabsTrigger>
          <TabsTrigger value="signup" className="rounded-full transition-all duration-200 data-[state=active]:bg-background data-[state=active]:shadow-sm">Criar conta grátis</TabsTrigger>
        </TabsList>

        <TabsContent value="signin" className="mt-5">
          <form onSubmit={p.signIn} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor={`${p.idPrefix}-email`}>E-mail</Label>
              <Input id={`${p.idPrefix}-email`} type="email" placeholder="voce@empresa.com.br" value={p.email} onChange={(e) => p.setEmail(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${p.idPrefix}-password`}>Senha</Label>
              <Input id={`${p.idPrefix}-password`} type="password" placeholder="Sua senha" value={p.password} onChange={(e) => p.setPassword(e.target.value)} required />
            </div>
            <Button type="submit" className="landing-cta w-full h-11 rounded-xl text-base font-semibold" disabled={p.busy}>
              {p.busy ? "Entrando..." : "Entrar no painel"}
            </Button>
          </form>
        </TabsContent>

        <TabsContent value="signup" className="mt-5">
          <form onSubmit={p.signUp} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor={`${p.idPrefix}-name`}>Nome</Label>
              <Input id={`${p.idPrefix}-name`} placeholder="Como você se chama" value={p.name} onChange={(e) => p.setName(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${p.idPrefix}-email-2`}>E-mail</Label>
              <Input id={`${p.idPrefix}-email-2`} type="email" placeholder="voce@empresa.com.br" value={p.email} onChange={(e) => p.setEmail(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${p.idPrefix}-password-2`}>Senha</Label>
              <Input id={`${p.idPrefix}-password-2`} type="password" minLength={6} placeholder="Mínimo de 6 caracteres" value={p.password} onChange={(e) => p.setPassword(e.target.value)} required />
            </div>
            <Button type="submit" className="landing-cta w-full h-11 rounded-xl text-base font-semibold" disabled={p.busy}>
              {p.busy ? "Criando sua conta..." : "Criar minha conta grátis"}
            </Button>
          </form>
        </TabsContent>
      </Tabs>

      <div className="my-5 flex items-center gap-3">
        <div className="h-px flex-1 bg-border" />
        <span className="text-xs text-muted-foreground">ou</span>
        <div className="h-px flex-1 bg-border" />
      </div>

      <Button variant="outline" className="landing-cta-ghost w-full h-11 rounded-xl text-base font-medium" onClick={p.signInGoogle}>
        Continuar com Google
      </Button>
    </div>
  );
}

function LandingPage() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const signup = useStoreSignup();

  useEffect(() => {
    if (!loading && session) {
      const target = consumeOAuthRedirectTarget();
      navigate({ to: target ?? "/dashboard", replace: true });
    }
  }, [session, loading, navigate]);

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
      console.error("[landing] falha ao entrar:", error);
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
      console.error("[landing] falha ao criar conta:", error);
      toast.error("Não conseguimos criar sua conta agora. Confira sua internet e tente novamente.");
    } finally {
      setBusy(false);
    }
  };

  const signInGoogle = async () => {
    try {
      await signInWithGoogle("/dashboard");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível entrar com o Google. Tente novamente.");
    }
  };

  const loginProps: LoginCardProps = {
    busy, email, password, name,
    setEmail, setPassword, setName,
    signIn, signUp, signInGoogle,
    idPrefix: "home",
  };

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-gradient-to-b from-muted/50 via-background to-background">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[460px] bg-[radial-gradient(60%_100%_at_50%_0%,color-mix(in_oklch,var(--primary)_14%,transparent),transparent)]"
      />
      <main className="relative flex-1">
        {/* MOBILE hero (below md) */}
        <div className="flex min-h-[calc(100dvh-6rem)] flex-col items-center justify-center px-6 py-10 text-center md:hidden">
          <div className="flex w-full flex-col items-center">
            <img
              src={logoAsset.url}
              alt="Uvendedor"
              className="landing-rise h-36 w-36 object-contain drop-shadow-sm"
            />
            <h1 className="landing-rise mt-2 text-3xl font-bold tracking-tight" style={{ "--d": 1 } as React.CSSProperties}>
              Uvendedor
            </h1>
            <p className="landing-rise mt-2 text-sm text-muted-foreground" style={{ "--d": 2 } as React.CSSProperties}>
              Vendas, estoque e resultados sob controle, em um só lugar.
            </p>
            <p className="landing-rise mt-6 max-w-sm text-sm text-muted-foreground" style={{ "--d": 3 } as React.CSSProperties}>
              Do cadastro do produto ao pedido faturado: organize seu catálogo, controle o estoque em tempo real e decida com números na mão.
            </p>
          </div>
          <div className="landing-rise mt-8 grid w-full max-w-sm grid-cols-2 gap-3" style={{ "--d": 4 } as React.CSSProperties}>
            <Button asChild className="landing-cta h-11 rounded-xl text-base font-semibold">
              <Link to="/login">Entrar no painel</Link>
            </Button>
            <Button asChild variant="outline" className="landing-cta-ghost h-11 rounded-xl text-base font-medium">
              <Link to="/login">Criar conta grátis</Link>
            </Button>
          </div>
        </div>


        {/* TABLET (md to lg) — marketing card + login card side by side */}
        <div className="hidden md:block lg:hidden">
          <div className="mx-auto flex max-w-5xl flex-wrap items-start gap-6 px-6 py-10">
            <section className="landing-card landing-rise min-w-[280px] flex-1 basis-[420px] rounded-3xl border border-border/80 bg-card/70 p-6 shadow-[var(--shadow-2)] sm:p-8">
              <div className="flex items-center gap-3">
                <img src={logoAsset.url} alt="" className="h-14 w-14 object-contain" />
                <span className="text-3xl font-bold tracking-tight">Uvendedor</span>
              </div>
              <h1 className="mt-8 text-3xl font-bold leading-tight tracking-tight text-foreground">
                Vendas, estoque e resultados<br />
                sob controle,<br />
                em um só lugar.
              </h1>
              <p className="mt-4 max-w-md text-sm text-muted-foreground">
                Do cadastro do produto ao pedido faturado: organize seu catálogo, controle o estoque em tempo real e decida com números na mão.
              </p>
              <FeaturesGrid />
            </section>

            <aside className="landing-rise mx-auto w-full max-w-sm shrink-0" style={{ "--d": 2 } as React.CSSProperties}>
              <LoginCard {...loginProps} idPrefix="tablet" />
              <p className="mt-3 text-center text-xs text-muted-foreground">
                Grátis para começar. Leva menos de 1 minuto e não pede cartão.
              </p>
            </aside>
          </div>
        </div>

        {/* DESKTOP (lg+) */}
        <div className="mx-auto hidden max-w-7xl gap-10 px-6 py-10 lg:grid lg:grid-cols-[1.2fr_auto_1fr] lg:gap-12 lg:py-16 lg:items-center">
          <section className="landing-rise flex flex-col">
            <h1 className="text-4xl font-bold leading-tight tracking-tight text-foreground lg:text-5xl">
              Vendas, estoque e resultados<br />
              sob controle,<br />
              em um só lugar.
            </h1>
            <p className="mt-5 max-w-lg text-base text-muted-foreground">
              Do cadastro do produto ao pedido faturado: organize seu catálogo, controle o estoque em tempo real e decida com números na mão.
            </p>
            <FeaturesGrid />
          </section>

          <div
            className="landing-rise flex flex-col items-center text-center lg:px-4"
            style={{ "--d": 1 } as React.CSSProperties}
          >
            <img src={logoAsset.url} alt="Uvendedor" className="h-36 w-36 object-contain lg:h-40 lg:w-40" />
            <p className="mt-3 max-w-[200px] text-sm text-muted-foreground">
              Vendas, estoque e resultados sob controle, em um só lugar.
            </p>
          </div>

          <aside
            className="landing-rise flex items-start justify-center lg:justify-end"
            style={{ "--d": 2 } as React.CSSProperties}
          >
            <LoginCard {...loginProps} idPrefix="desktop" />
          </aside>
        </div>
      </main>

      <footer className="relative border-t bg-background/60">
        <div className="mx-auto max-w-7xl px-6 py-5 text-center text-xs text-muted-foreground">
          <nav className="flex items-center justify-center gap-6">
            <Link to="/" className="landing-link transition-colors duration-150 hover:text-foreground">Termos de Uso</Link>
            <Link to="/" className="landing-link transition-colors duration-150 hover:text-foreground">Privacidade</Link>
            <Link to="/" className="landing-link transition-colors duration-150 hover:text-foreground">Suporte</Link>
          </nav>
          <p className="mt-2">© 2026 Uvendedor. Todos os direitos reservados.</p>
        </div>
      </footer>
    </div>
  );
}
