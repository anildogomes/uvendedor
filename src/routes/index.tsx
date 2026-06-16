import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Rocket, TrendingUp, BarChart3, Package, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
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

function LandingPage() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");

  useEffect(() => {
    if (!loading && session) navigate({ to: "/dashboard", replace: true });
  }, [session, loading, navigate]);

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) toast.error(error.message);
    else toast.success("Bem-vindo de volta!");
  };

  const signUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { name },
        emailRedirectTo: `${window.location.origin}/dashboard`,
      },
    });
    setBusy(false);
    if (error) toast.error(error.message);
    else toast.success("Conta criada! Verifique seu e-mail se a confirmação estiver ativada.");
  };

  const signInGoogle = async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/dashboard` },
    });
    if (error) toast.error(error.message);
  };

  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-b from-muted/40 to-background">
      <main className="flex-1">
        {/* MOBILE / TABLET hero (below lg) */}
        <div className="flex flex-col items-center px-6 py-12 text-center lg:hidden">
          <img src={logoAsset.url} alt="Uvendedor" className="h-40 w-40 object-contain" />
          <p className="mt-3 text-sm text-muted-foreground">
            Vendas, estoque e <span className="text-primary font-medium">crescimento</span> em um só lugar.
          </p>
          <p className="mt-6 max-w-sm text-sm text-muted-foreground">
            Sistema completo e inteligente para você vender mais, organizar seu negócio e tomar decisões com confiança.
          </p>
          <div className="mt-8 grid w-full max-w-sm grid-cols-2 gap-3">
            <Button asChild className="h-11 text-base">
              <Link to="/auth">Entrar</Link>
            </Button>
            <Button asChild variant="outline" className="h-11 text-base">
              <Link to="/auth">Começar Grátis</Link>
            </Button>
          </div>
        </div>

        <div className="mx-auto hidden max-w-7xl gap-10 px-6 py-10 lg:grid lg:grid-cols-[1.2fr_auto_1fr] lg:gap-12 lg:py-16 lg:items-center">

          {/* LEFT — marketing */}
          <section className="flex flex-col">
            <h1 className="text-4xl font-bold leading-tight tracking-tight text-foreground lg:text-5xl">
              Controle suas vendas,
              <br />
              estoque e <span className="text-primary">crescimento</span>
              <br />
              em um só lugar.
            </h1>
            <p className="mt-5 max-w-lg text-base text-muted-foreground">
              Sistema completo e inteligente para você vender mais, organizar seu negócio e tomar decisões com
              confiança.
            </p>

            <div className="mt-8 grid grid-cols-3 gap-x-6 gap-y-8 max-w-lg">
              {features.map(({ icon: Icon, title, desc }) => (
                <div key={title} className="flex flex-col items-center text-center">
                  <Icon className="h-7 w-7 text-primary" strokeWidth={1.75} />
                  <p className="mt-2 text-sm font-semibold text-foreground">{title}</p>
                  <p className="mt-1 text-xs leading-snug text-muted-foreground">{desc}</p>
                </div>
              ))}
            </div>
          </section>

          {/* MIDDLE — logo centered between marketing and login */}
          <div className="flex flex-col items-center text-center lg:px-4">
            <img src={logoAsset.url} alt="Uvendedor" className="h-36 w-36 object-contain lg:h-40 lg:w-40" />
            <p className="mt-3 max-w-[200px] text-sm text-muted-foreground">
              Vendas, estoque e <span className="text-primary font-medium">crescimento</span> em um só lugar.
            </p>
          </div>

          {/* RIGHT — login card */}
          <aside className="flex items-start justify-center lg:justify-end">
            <div className="w-full max-w-md rounded-xl border bg-card p-8 shadow-sm">
              <div className="mb-6 text-center">
                <h2 className="text-2xl font-bold tracking-tight">Uvendedor</h2>
                <p className="mt-1 text-sm text-muted-foreground">Acesse o painel da sua empresa</p>
              </div>

              <Tabs defaultValue="signin" className="w-full">
                <TabsList className="grid w-full grid-cols-2 rounded-full bg-muted p-1">
                  <TabsTrigger value="signin" className="rounded-full data-[state=active]:bg-background">
                    Entrar
                  </TabsTrigger>
                  <TabsTrigger value="signup" className="rounded-full data-[state=active]:bg-background">
                    Criar conta
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="signin" className="mt-5">
                  <form onSubmit={signIn} className="space-y-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="home-email">E-mail</Label>
                      <Input
                        id="home-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="home-password">Senha</Label>
                      <Input
                        id="home-password"
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                      />
                    </div>
                    <Button type="submit" className="w-full h-11 text-base" disabled={busy}>
                      {busy ? "Entrando..." : "Entrar"}
                    </Button>
                  </form>
                </TabsContent>

                <TabsContent value="signup" className="mt-5">
                  <form onSubmit={signUp} className="space-y-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="home-name">Nome</Label>
                      <Input id="home-name" value={name} onChange={(e) => setName(e.target.value)} required />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="home-email-2">E-mail</Label>
                      <Input
                        id="home-email-2"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="home-password-2">Senha</Label>
                      <Input
                        id="home-password-2"
                        type="password"
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                      />
                    </div>
                    <Button type="submit" className="w-full h-11 text-base" disabled={busy}>
                      {busy ? "Criando..." : "Criar conta"}
                    </Button>
                  </form>
                </TabsContent>
              </Tabs>

              <div className="my-5 flex items-center gap-3">
                <div className="h-px flex-1 bg-border" />
                <span className="text-xs text-muted-foreground">ou</span>
                <div className="h-px flex-1 bg-border" />
              </div>

              <Button variant="outline" className="w-full h-11 text-base" onClick={signInGoogle}>
                Continuar com Google
              </Button>
            </div>
          </aside>
        </div>
      </main>

      <footer className="border-t bg-background/60">
        <div className="mx-auto max-w-7xl px-6 py-5 text-center text-xs text-muted-foreground">
          <nav className="flex items-center justify-center gap-6">
            <Link to="/" className="hover:text-foreground">Termos de Uso</Link>
            <Link to="/" className="hover:text-foreground">Privacidade</Link>
            <Link to="/" className="hover:text-foreground">Suporte</Link>
          </nav>
          <p className="mt-2">© 2026 Uvendedor | Desenvolvido por AGSistemas. Todos os direitos reservados.</p>
        </div>
      </footer>
    </div>
  );
}
