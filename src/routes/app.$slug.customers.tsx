import { createFileRoute } from "@tanstack/react-router";
import { Users } from "lucide-react";

export const Route = createFileRoute("/app/$slug/customers")({
  head: () => ({ meta: [{ title: "Clientes — Uvendedor" }] }),
  component: CustomersPage,
});

function CustomersPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex items-center gap-3">
        <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <Users className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold">Clientes</h1>
          <p className="text-sm text-muted-foreground">Gerencie sua base de clientes.</p>
        </div>
      </div>
      <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
        Nenhum cliente cadastrado ainda.
      </div>
    </div>
  );
}
