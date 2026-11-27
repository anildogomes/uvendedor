import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { BellRing, Package, Plus, EyeOff, Store, Truck } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { PERMISSIONS, usePermission } from "@/hooks/use-permission";
import { CategoryManager } from "@/components/category-manager";

export const Route = createFileRoute("/app/$slug/produtos/")({
  head: () => ({ meta: [
    { title: "Produtos — Uvendedor" },
    { name: "description", content: "Gerencie seus produtos e acompanhe solicitações de reposição no CRM Uvendedor." },
    { property: "og:title", content: "Produtos — Uvendedor" },
    { property: "og:description", content: "Gestão de produtos e solicitações de reposição no CRM Uvendedor." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: ProdutosPage,
});

function ProdutosPage() {
  const { slug } = useParams({ from: "/app/$slug/produtos/" });
  const { profile, isOwner, currentCompanyId } = useAuth();
  const createProducts = usePermission(PERMISSIONS.CREATE_PRODUCTS);
  const canCreateProducts = isOwner || createProducts.allowed;

  return (
    <div className="mx-auto max-w-5xl px-4 pb-10 pt-5 sm:px-6 sm:pt-8">
      <header className="mb-5 flex items-start gap-3 sm:mb-6">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-[13px] bg-primary/10 text-primary shadow-sm">
          <Package className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Catálogo</p>
          <h1 className="mt-0.5 text-[1.7rem] font-semibold leading-tight tracking-[-0.02em] sm:text-3xl">Produtos</h1>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Gerencie o catálogo e acompanhe as solicitações do seu time.</p>
        </div>
      </header>

      <div className="grid gap-2.5 sm:grid-cols-2 sm:gap-3">
        <Link
          to="/app/$slug/produtos/demandas"
          params={{ slug }}
          className="group flex items-start gap-3 rounded-2xl border border-border/80 bg-card px-4 py-4 text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition active:scale-[0.99] hover:border-primary/40 hover:bg-primary/[0.03] sm:rounded-xl"
        >
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <BellRing className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="font-semibold">Avise-me</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Acompanhe produtos solicitados e clientes aguardando reposição.</p>
          </div>
        </Link>

        {canCreateProducts && (
          <Link
            to="/app/$slug/produtos/cadastrar"
            params={{ slug }}
            className="group flex items-start gap-3 rounded-2xl border border-border/80 bg-card px-4 py-4 text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition active:scale-[0.99] hover:border-primary/40 hover:bg-primary/[0.03] sm:rounded-xl"
          >
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <Plus className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold">Novo produto</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Cadastre manualmente ou importe uma planilha XLSX.</p>
            </div>
          </Link>
        )}

        {isOwner && (
          <Link
            to="/app/$slug/suppliers"
            params={{ slug }}
            className="group flex items-start gap-3 rounded-2xl border border-border/80 bg-card px-4 py-4 text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition active:scale-[0.99] hover:border-primary/40 hover:bg-primary/[0.03] sm:rounded-xl"
          >
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <Truck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold">Fornecedores</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Gerencie seus fornecedores e dados de compra.</p>
            </div>
          </Link>
        )}

        {isOwner && (
          <Link
            to="/app/$slug/produtos/ocultos"
            params={{ slug }}
            className="group flex items-start gap-3 rounded-2xl border border-border/80 bg-card px-4 py-4 text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition active:scale-[0.99] hover:border-primary/40 hover:bg-primary/[0.03] sm:rounded-xl"
          >
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <EyeOff className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold">Produtos ocultos</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Itens ocultos das buscas do CRM e da loja virtual. Reative quando quiser.</p>
            </div>
          </Link>
        )}

        {profile?.role === "admin" && (
          <Link
            to="/app/$slug/produtos/revenda"
            params={{ slug }}
            className="group flex items-start gap-3 rounded-2xl border border-border/80 bg-card px-4 py-4 text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition active:scale-[0.99] hover:border-primary/40 hover:bg-primary/[0.03] sm:rounded-xl"
          >
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <Store className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold">Revender produtos</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Importe produtos de outras empresas com imagem e preço, sempre sincronizados.</p>
            </div>
          </Link>
        )}
      </div>

      {isOwner && currentCompanyId && <CategoryManager companyId={currentCompanyId} />}
    </div>
  );
}
