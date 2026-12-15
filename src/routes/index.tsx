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
      { title: "Uvendedor — Controle suas vendas, estoque e crescimento" },
      {
        name: "description",
        content:
          "Sistema completo e inteligente para você vender mais, organizar seu negócio e tomar decisões com confiança.",
      },
      { property: "og:title", content: "Uvendedor — Controle suas vendas, estoque e crescimento" },
      { property: "og:description", content: "Sistema completo e inteligente para você vender mais, organizar seu negócio e tomar decisões com confiança." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LandingPage,
});

const features = [
  { icon: CheckCircle2, title: "Simples", desc: "Fácil de entender e usar" },
  { icon: Rocket, title: "Completo", desc: "Tudo que você precisa em um só lugar" },
  { icon: TrendingUp, title: "Eficiente", desc: "Mais controle, mais tempo para vender" },
  { icon: BarChart3, title: "Mais vendas", desc: "Acompanhe resultados em tempo real." },
  { icon: Package, title: "Estoque sob controle", desc: "Evite perdas e rupturas com controle inteligente." },
  { icon: Users, title: "Gestão completa", desc: "Centralize processos e toda sua operação." },
];

const FeaturesGrid = memo(function FeaturesGrid() {
  return (
    <div className="mt-8 grid grid-cols-3 gap-x-6 gap-y-8 max-w-lg">
      {features.map(({ icon: Icon, title, desc }) => (
        <div key={title} className="group flex flex-col items-center text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary ring-1 ring-inset ring-primary/10 transition-transform duration-200 ease-out group-hover:-translate-y-0.5">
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
    <div className="w-full max-w-md rounded-2xl border border-border/80 bg-card p-8 shadow-[var(--shadow-3)]">
      <div className="mb-6 text-center">
        <h2 className="text-2xl font-bold tracking-tight">Uvendedor</h2>
        <p className="mt-1 text-sm text-muted-foreground">Acesse o painel da sua empresa</p>
      </div>

      <Tabs defaultValue="signin" className="w-full">
        <TabsList className="grid w-full grid-cols-2 rounded-full bg-muted p-1">
          <TabsTrigger value="signin" className="rounded-full data-[state=active]:bg-background">Entrar</TabsTrigger>
          <TabsTrigger value="signup" className="rounded-full data-[state=active]:bg-background">Criar conta</TabsTrigger>
        </TabsList>

        <TabsContent value="signin" className="mt-5">
          <form onSubmit={p.signIn} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor={`${p.idPrefix}-email`}>E-mail</Label>
              <Input id={`${p.idPrefix}-email`} type="email" value={p.email} onChange={(e) => p.setEmail(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${p.idPrefix}-password`}>Senha</Label>
              <Input id={`${p.idPrefix}-password`} type="password" value={p.password} onChange={(e) => p.setPassword(e.target.value)} required />
            </div>
            <Button type="submit" className="w-full h-11 text-base" disabled={p.busy}>
              {p.busy ? "Entrando..." : "Entrar"}
            </Button>
          </form>
        </TabsContent>

        <TabsContent value="signup" className="mt-5">
          <form onSubmit={p.signUp} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor={`${p.idPrefix}-name`}>Nome</Label>
              <Input id={`${p.idPrefix}-name`} value={p.name} onChange={(e) => p.setName(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${p.idPrefix}-email-2`}>E-mail</Label>
              <Input id={`${p.idPrefix}-email-2`} type="email" value={p.email} onChange={(e) => p.setEmail(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${p.idPrefix}-password-2`}>Senha</Label>
              <Input id={`${p.idPrefix}-password-2`} type="password" minLength={6} value={p.password} onChange={(e) => p.setPassword(e.target.value)} required />
            </div>
            <Button type="submit" className="w-full h-11 text-base" disabled={p.busy}>
              {p.busy ? "Criando..." : "Criar conta"}
            </Button>
          </form>
        </TabsContent>
      </Tabs>

      <div className="my-5 flex items-center gap-3">
        <div className="h-px flex-1 bg-border" />
        <span className="text-xs text-muted-foreground">ou</span>
        <div className="h-px flex-1 bg-border" />
      </div>

      <Button variant="outline" className="w-full h-11 text-base" onClick={p.signInGoogle}>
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
      toast.success("Bem-vindo de volta!");
    } catch (error) {
      console.error("[landing] falha ao entrar:", error);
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
      console.error("[landing] falha ao criar conta:", error);
      toast.error("Não foi possível criar a conta. Verifique sua conexão e tente novamente.");
    } finally {
      setBusy(false);
    }
  };

  const signInGoogle = async () => {
    try {
      await signInWithGoogle("/dashboard");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao entrar com Google");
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
        <div className="flex min-h-[calc(100vh-6rem)] flex-col items-center px-6 pt-12 pb-6 text-center md:hidden">
          <div className="flex flex-1 flex-col items-center">
            <img src={logoAsset.url} alt="Uvendedor" className="h-36 w-36 object-contain drop-shadow-sm" />
            <h1 className="mt-2 text-3xl font-bold tracking-tight">Uvendedor</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Vendas, estoque e crescimento em um só lugar.
            </p>
            <p className="mt-6 max-w-sm text-sm text-muted-foreground">
              Sistema completo e inteligente para você vender mais, organizar seu negócio e tomar decisões com confiança.
            </p>
          </div>
          <div className="mt-8 grid w-full max-w-sm grid-cols-2 gap-3">
            <Button asChild className="h-11 text-base">
              <Link to="/login">Entrar</Link>
            </Button>
            <Button asChild variant="outline" className="h-11 text-base">
              <Link to="/login">Começar Grátis</Link>
            </Button>
          </div>
        </div>


        {/* TABLET (md to lg) — marketing card + login card side by side */}
        <div className="hidden md:block lg:hidden">
          <div className="mx-auto flex max-w-5xl items-start gap-6 px-6 py-10">
            <section className="flex-1 rounded-2xl border border-border/80 bg-card/70 p-8 shadow-[var(--shadow-2)]">
              <div className="flex items-center gap-3">
                <img src={logoAsset.url} alt="" className="h-14 w-14 object-contain" />
                <span className="text-3xl font-bold tracking-tight">Uvendedor</span>
              </div>
              <h1 className="mt-8 text-3xl font-bold leading-tight tracking-tight text-foreground">
                Controle suas vendas,<br />
                estoque e crescimento<br />
                em um só lugar.
              </h1>
              <p className="mt-4 max-w-md text-sm text-muted-foreground">
                Sistema completo e inteligente para você vender mais, organizar seu negócio e tomar decisões com confiança.
              </p>
              <FeaturesGrid />
            </section>

            <aside className="w-full max-w-sm shrink-0">
              <LoginCard {...loginProps} idPrefix="tablet" />
              <p className="mt-3 text-center text-xs text-muted-foreground">
                Leva menos de 1 minuto. Sem cartão de crédito.
              </p>
            </aside>
          </div>
        </div>

        {/* DESKTOP (lg+) */}
        <div className="mx-auto hidden max-w-7xl gap-10 px-6 py-10 lg:grid lg:grid-cols-[1.2fr_auto_1fr] lg:gap-12 lg:py-16 lg:items-center">
          <section className="flex flex-col">
            <h1 className="text-4xl font-bold leading-tight tracking-tight text-foreground lg:text-5xl">
              Controle suas vendas,<br />
              estoque e crescimento<br />
              em um só lugar.
            </h1>
            <p className="mt-5 max-w-lg text-base text-muted-foreground">
              Sistema completo e inteligente para você vender mais, organizar seu negócio e tomar decisões com confiança.
            </p>
            <FeaturesGrid />
          </section>

          <div className="flex flex-col items-center text-center lg:px-4">
            <img src={logoAsset.url} alt="Uvendedor" className="h-36 w-36 object-contain lg:h-40 lg:w-40" />
            <p className="mt-3 max-w-[200px] text-sm text-muted-foreground">
              Vendas, estoque e crescimento em um só lugar.
            </p>
          </div>

          <aside className="flex items-start justify-center lg:justify-end">
            <LoginCard {...loginProps} idPrefix="desktop" />
          </aside>
        </div>
      </main>

      <footer className="relative border-t bg-background/60">
        <div className="mx-auto max-w-7xl px-6 py-5 text-center text-xs text-muted-foreground">
          <nav className="flex items-center justify-center gap-6">
            <Link to="/" className="transition-colors duration-150 hover:text-foreground">Termos de Uso</Link>
            <Link to="/" className="transition-colors duration-150 hover:text-foreground">Privacidade</Link>
            <Link to="/" className="transition-colors duration-150 hover:text-foreground">Suporte</Link>
          </nav>
          <p className="mt-2">© 2026 Uvendedor. Todos os direitos reservados.</p>
        </div>
      </footer>
    </div>
  );
}
