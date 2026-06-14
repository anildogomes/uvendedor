import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { Wallet, Tag, Receipt } from "lucide-react";

export const Route = createFileRoute("/app/$slug/finance/")({
  head: () => ({ meta: [{ title: "Financeiro — Uvendedor" }] }),
  component: FinancePage,
});

function FinancePage() {
  const { slug } = useParams({ from: "/app/$slug/finance/" });
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex items-center gap-3">
        <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <Wallet className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold">Financeiro</h1>
          <p className="text-sm text-muted-foreground">Central de configurações financeiras.</p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Link
          to="/app/$slug/finance/price-lists"
          params={{ slug }}
          className="flex items-start gap-3 rounded-xl border border-border bg-background p-4 text-left transition hover:border-primary/50 hover:bg-accent/40"
        >
          <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
            <Tag className="h-5 w-5" />
          </div>
          <div>
            <p className="font-medium">Lista de preços</p>
            <p className="text-xs text-muted-foreground">Tabelas e variações de preço por cliente ou canal.</p>
          </div>
        </Link>

        <Link
          to="/app/$slug/finance/payment-rules"
          params={{ slug }}
          className="flex items-start gap-3 rounded-xl border border-border bg-background p-4 text-left transition hover:border-primary/50 hover:bg-accent/40"
        >
          <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
            <Receipt className="h-5 w-5" />
          </div>
          <div>
            <p className="font-medium">Regras de Pagamento</p>
            <p className="text-xs text-muted-foreground">Condições, prazos e formas de pagamento aceitos.</p>
          </div>
        </Link>
      </div>
    </div>
  );
}
