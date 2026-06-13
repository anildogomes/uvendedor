import { createFileRoute } from "@tanstack/react-router";
import { Truck } from "lucide-react";

export const Route = createFileRoute("/app/$slug/suppliers")({
  head: () => ({ meta: [{ title: "Fornecedores — Uvendedor" }] }),
  component: SuppliersPage,
});

function SuppliersPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex items-center gap-3">
        <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <Truck className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold">Fornecedores</h1>
          <p className="text-sm text-muted-foreground">Gerencie seus fornecedores.</p>
        </div>
      </div>
      <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
        Nenhum fornecedor cadastrado ainda.
      </div>
    </div>
  );
}
