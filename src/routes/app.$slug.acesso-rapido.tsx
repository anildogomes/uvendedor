import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router";
import { FileText, Package, Wallet, Store, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

const accesses = [
  { title: "Vendas", description: "Pedidos e orçamentos", icon: FileText, to: "/app/$slug/orders" as const, color: "bg-emerald-500/10 text-emerald-700" },
  { title: "Produtos", description: "Catálogo e estoque", icon: Package, to: "/app/$slug/produtos" as const, color: "bg-blue-500/10 text-blue-700" },
  { title: "Financeiro", description: "Receitas e pagamentos", icon: Wallet, to: "/app/$slug/finance" as const, color: "bg-amber-500/10 text-amber-700" },
  { title: "Loja Virtual", description: "Sua loja online", icon: Store, to: "/app/$slug/storefront" as const, color: "bg-violet-500/10 text-violet-700" },
];

export const Route = createFileRoute("/app/$slug/acesso-rapido")({
  head: () => ({
    meta: [
      { title: "Acesso rápido — Uvendedor" },
      { name: "description", content: "Acesse rapidamente Vendas, Produtos, Financeiro e Loja Virtual." },
    ],
  }),
  component: QuickAccessPage,
});

function QuickAccessPage() {
  const { slug } = useParams({ from: "/app/$slug/acesso-rapido" });
  const navigate = useNavigate();

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-24 pt-6 sm:px-6 sm:pt-8">
      <div className="mb-7 flex items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Voltar para o Dashboard"
          onClick={() => navigate({ to: "/app/$slug/dashboard", params: { slug } })}
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Acesso rápido</h1>
          <p className="text-sm text-muted-foreground">Escolha uma área para acessar</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:gap-5">
        {accesses.map(({ title, description, icon: Icon, to, color }) => (
          <button
            key={title}
            type="button"
            onClick={() => navigate({ to, params: { slug } })}
            className="group flex min-h-40 flex-col items-center justify-center rounded-[28px] border border-border bg-card p-5 text-center shadow-sm transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md active:translate-y-0"
          >
            <span className={`mb-3 grid h-14 w-14 place-items-center rounded-2xl ${color}`}>
              <Icon className="h-7 w-7" />
            </span>
            <span className="text-base font-semibold">{title}</span>
            <span className="mt-1 text-xs text-muted-foreground">{description}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
