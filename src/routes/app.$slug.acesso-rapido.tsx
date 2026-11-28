import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router";
import { ArrowUpRight, FileText, Package, Wallet } from "lucide-react";

const accesses = [
  { title: "Vendas", icon: FileText, to: "/app/$slug/orders" as const, gradient: "from-emerald-400/35", iconClass: "bg-emerald-500" },
  { title: "Produtos", icon: Package, to: "/app/$slug/produtos" as const, gradient: "from-blue-400/35", iconClass: "bg-blue-500" },
  { title: "Financeiro", icon: Wallet, to: "/app/$slug/finance" as const, gradient: "from-amber-400/35", iconClass: "bg-amber-500" },
];

export const Route = createFileRoute("/app/$slug/acesso-rapido")({
  head: () => ({
    meta: [
      { title: "Navegar — Uvendedor" },
      { name: "description", content: "Acesse rapidamente Vendas, Produtos e Financeiro." },
    ],
  }),
  component: QuickAccessPage,
});

function QuickAccessPage() {
  const { slug } = useParams({ from: "/app/$slug/acesso-rapido" });
  const navigate = useNavigate();

  return (
    <div className="relative min-h-full overflow-hidden px-4 pb-28 pt-6 sm:px-6 sm:pt-8 md:px-8 md:pt-10">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(circle_at_15%_8%,rgba(52,199,89,0.14),transparent_30%),radial-gradient(circle_at_85%_15%,rgba(0,122,255,0.13),transparent_32%)]" />

      <div className="mx-auto w-full max-w-5xl">
        <header className="mb-7 px-1 sm:mb-9">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Atalhos</p>
          <h1 className="text-[2rem] font-bold tracking-[-0.04em] sm:text-[2.5rem]">Navegar</h1>
        </header>

        <nav aria-label="Atalhos de navegação">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:gap-4 lg:grid-cols-3">
            {accesses.map(({ title, icon: Icon, to, gradient, iconClass }) => (
              <button
                key={title}
                type="button"
                onClick={() => navigate({ to, params: { slug } })}
                className="group relative isolate min-h-40 overflow-hidden rounded-[2rem] border border-white/70 bg-white/65 p-5 text-left shadow-[0_16px_40px_-24px_rgba(15,23,42,0.38)] backdrop-blur-2xl backdrop-saturate-150 transition duration-200 hover:-translate-y-1 hover:bg-white/80 active:scale-[0.98] dark:border-white/10 dark:bg-white/[0.07] sm:min-h-48 sm:p-6"
              >
                <div aria-hidden="true" className={`pointer-events-none absolute inset-0 -z-10 bg-gradient-to-br ${gradient} via-transparent to-transparent`} />
                <div className="flex h-full flex-col justify-between gap-8">
                  <div className="flex items-start justify-between">
                    <span className={`grid h-14 w-14 place-items-center rounded-[1.15rem] text-white shadow-lg sm:h-16 sm:w-16 sm:rounded-[1.35rem] ${iconClass}`}>
                      <Icon className="h-6 w-6 sm:h-7 sm:w-7" strokeWidth={2.1} />
                    </span>
                    <span className="grid h-9 w-9 place-items-center rounded-full border border-border/60 bg-white/45 text-muted-foreground opacity-0 transition group-hover:opacity-100">
                      <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </div>
                  <span className="block text-xl font-semibold tracking-[-0.025em] sm:text-2xl">{title}</span>
                </div>
              </button>
            ))}
          </div>
        </nav>
      </div>
    </div>
  );
}
