import { createFileRoute, useParams } from "@tanstack/react-router";
import { Wallet, ArrowLeft } from "lucide-react";
import { Link } from "@tanstack/react-router";

export const Route = createFileRoute("/app/$slug/finance/price-lists")({
  head: () => ({ meta: [{ title: "Lista de preços — Uvendedor" }] }),
  component: PriceListsPage,
});

function PriceListsPage() {
  const { slug } = useParams({ from: "/app/$slug/finance/price-lists" });
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <Link to="/app/$slug/finance" params={{ slug }} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Financeiro
      </Link>
      <div className="mb-6 flex items-center gap-3">
        <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <Wallet className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold">Lista de preços</h1>
          <p className="text-sm text-muted-foreground">Tabelas e variações de preço.</p>
        </div>
      </div>
      <div className="rounded-xl border border-dashed border-border bg-background p-10 text-center text-sm text-muted-foreground">
        Nenhuma lista de preços cadastrada.
      </div>
    </div>
  );
}
