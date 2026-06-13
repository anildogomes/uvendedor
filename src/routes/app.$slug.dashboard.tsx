import { createFileRoute, useParams } from "@tanstack/react-router";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/app/$slug/dashboard")({
  head: () => ({ meta: [{ title: "Painel — Uvendedor" }] }),
  component: AppDashboard,
});

function AppDashboard() {
  const { slug } = useParams({ from: "/app/$slug/dashboard" });
  const { profile, currentMembership } = useAuth();
  const company = currentMembership?.company;

  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Olá, {profile?.name}</h1>
      <p className="mt-1 text-muted-foreground">
        {company?.name} · <span className="font-medium text-foreground">{currentMembership?.role === "OWNER" ? "Proprietário" : "Vendedor"}</span>
      </p>

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card title="Vendas" desc="Em breve: orçamentos e pedidos do seu time." />
        <Card title="Produtos" desc="Em breve: catálogo e estoque." />
        <Card title="Metas" desc="Em breve: metas mensais por vendedor." />
      </div>

      <p className="mt-8 text-xs text-muted-foreground">URL desta empresa: /app/{slug}</p>
    </>
  );
}

function Card({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="rounded-lg border bg-card p-6">
      <h3 className="font-semibold">{title}</h3>
      <p className="mt-2 text-sm text-muted-foreground">{desc}</p>
    </div>
  );
}
