import { createFileRoute, Link } from "@tanstack/react-router";
import logoAsset from "@/assets/logo.png.asset.json";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Uvendedor — CRM multi-empresa para times de vendas" },
      { name: "description", content: "Gestão de vendedores, orçamentos, metas e loja virtual em um único SaaS multi-tenant." },
    ],
  }),
  component: Landing,
});

function Landing() {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link to="/" className="flex items-center gap-2">
            <img src={logoAsset.url} alt="Uvendedor" className="h-9 w-9 object-contain" />
            <span className="text-xl font-bold tracking-tight">Uvendedor</span>
          </Link>
          <nav className="flex items-center gap-3">
            <Link to="/auth" className="text-sm text-muted-foreground hover:text-foreground">Entrar</Link>
            <Link
              to="/auth"
              className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              Criar conta
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-24">
        <section className="max-w-2xl">
          <h1 className="text-5xl font-bold leading-tight tracking-tight">
            Gestão de vendas para a sua empresa, do orçamento à loja virtual.
          </h1>
          <p className="mt-6 text-lg text-muted-foreground">
            Uvendedor é um CRM multi-tenant com isolamento total por empresa. Cadastre vendedores,
            controle metas, gere orçamentos e tenha uma loja pública pronta para receber pedidos.
          </p>
          <div className="mt-8 flex gap-3">
            <Link
              to="/auth"
              className="inline-flex h-11 items-center rounded-md bg-primary px-6 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              Começar agora
            </Link>
            <Link
              to="/dashboard"
              className="inline-flex h-11 items-center rounded-md border border-input px-6 text-sm font-medium hover:bg-accent"
            >
              Acessar painel
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
