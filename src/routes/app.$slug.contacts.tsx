import { createFileRoute } from "@tanstack/react-router";
import { ContactRound } from "lucide-react";

export const Route = createFileRoute("/app/$slug/contacts")({
  head: () => ({ meta: [{ title: "Cadastros — Uvendedor" }] }),
  component: ContactsPage,
});

function ContactsPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex items-center gap-3">
        <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <ContactRound className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold">Cadastros</h1>
          <p className="text-sm text-muted-foreground">Clientes, fornecedores e demais contatos.</p>
        </div>
      </div>
      <div className="rounded-xl border border-dashed border-border bg-background p-10 text-center text-sm text-muted-foreground">
        Nenhum cadastro por aqui ainda.
      </div>
    </div>
  );
}
