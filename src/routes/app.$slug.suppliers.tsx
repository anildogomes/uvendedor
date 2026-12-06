import { createFileRoute, Link } from "@tanstack/react-router";
import { Truck, Tag, ArrowLeft } from "lucide-react";

export const Route = createFileRoute("/app/$slug/suppliers")({
  head: () => ({ meta: [{ title: "Fornecedores — Uvendedor" }] }),
  component: SuppliersPage,
});

function SuppliersPage() {
  const { slug } = Route.useParams();
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-5 flex items-center gap-3 xl:hidden">
        <Link
          to="/app/$slug/produtos"
          params={{ slug }}
          aria-label="Voltar para Produtos"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#0a84ff] text-white shadow-[0_6px_16px_rgba(10,132,255,0.4)] transition active:scale-95 active:bg-[#0071e3]"
        >
          <ArrowLeft className="h-6 w-6 stroke-[2.5]" />
        </Link>
        <h1 className="text-[26px] font-bold leading-tight tracking-[-0.04em]">Fornecedores</h1>
      </div>

      <Link
        to="/app/$slug/produtos"
        params={{ slug }}
        aria-label="Voltar para Produtos"
        className="mb-4 hidden items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground xl:inline-flex"
      >
        <ArrowLeft className="h-4 w-4" /> Produtos
      </Link>

      <div className="mb-6 hidden items-center gap-3 xl:flex">
        <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <Truck className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold">Fornecedores</h1>
          <p className="text-sm text-muted-foreground">Gerencie seus fornecedores.</p>
        </div>
      </div>

      {/* Quick access to Brands */}
      <div className="mb-4">
        <Link
          to="/app/$slug/brands"
          params={{ slug }}
          className="flex items-center gap-3 rounded-xl border border-border bg-background p-4 transition-shadow hover:shadow-md"
        >
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/30 dark:text-blue-400">
            <Tag className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold">Marcas</h2>
            <p className="text-xs text-muted-foreground">Cadastre logos das marcas dos seus produtos</p>
          </div>
        </Link>
      </div>

      <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
        Nenhum fornecedor cadastrado ainda.
      </div>
    </div>
  );
}
