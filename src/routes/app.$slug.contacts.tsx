import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { ContactRound, Users, Package, ChevronRight, UserSquare2, Truck, ClipboardList, Building2 } from "lucide-react";
import { usePermission, PERMISSIONS } from "@/hooks/use-permission";
import { StoreAccessPendingBadge } from "@/components/store-access-pending-badge";

export const Route = createFileRoute("/app/$slug/contacts")({
  head: () => ({ meta: [{ title: "Cadastros — Uvendedor" }] }),
  component: ContactsPage,
});

function ContactsPage() {
  const { slug } = useParams({ from: "/app/$slug/contacts" });
  // ETAPA 4 — a fila de solicitações de acesso só aparece para quem pode
  // gerenciá-la (dono ou perfil com a permissão explícita).
  const { allowed: canManageAccessRequests } = usePermission(PERMISSIONS.MANAGE_ACCESS_REQUESTS);

  const sections = [
    {
      to: "/app/$slug/customers",
      label: "Clientes",
      desc: "Cadastre e gerencie seus clientes.",
      icon: UserSquare2,
      badge: false,
    },
    {
      to: "/app/$slug/suppliers",
      label: "Fornecedores",
      desc: "Cadastre e gerencie seus fornecedores.",
      icon: Truck,
      badge: false,
    },
    {
      to: "/app/$slug/team",
      label: "Usuários",
      desc: "Gerencie membros e convites da equipe.",
      icon: Users,
      badge: false,
    },
    {
      to: "/app/$slug/produtos",
      label: "Produtos",
      desc: "Cadastre e edite o catálogo de produtos.",
      icon: Package,
      badge: false,
    },
    ...(canManageAccessRequests
      ? [
          {
            to: "/app/$slug/solicitacoes",
            label: "Lojistas / Solicitações de acesso",
            desc: "Analise os lojistas vinculados e aprove os pedidos de acesso à sua loja.",
            icon: ClipboardList,
            badge: false,
          },
          {
            to: "/app/$slug/solicitacoes-cnpj",
            label: "Solicitações por CNPJ",
            desc: "Analise os pedidos de acesso aos preços da sua loja virtual.",
            icon: Building2,
            badge: true,
          },
        ]
      : []),
  ] as const;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex items-center gap-3">
        <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <ContactRound className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold">Cadastros</h1>
          <p className="text-sm text-muted-foreground">Usuários, produtos e demais cadastros.</p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {sections.map(({ to, label, desc, icon: Icon, badge }) => (
          <Link
            key={to}
            to={to}
            params={{ slug }}
            className="group flex items-center gap-3 rounded-xl border bg-card p-4 shadow-sm transition hover:border-primary/40 hover:shadow-md"
          >
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <Icon className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-medium">{label}</p>
              <p className="truncate text-xs text-muted-foreground">{desc}</p>
            </div>
            {badge ? <StoreAccessPendingBadge /> : null}
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-foreground" />
          </Link>
        ))}
      </div>
    </div>
  );
}
