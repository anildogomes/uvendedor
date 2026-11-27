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
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex items-center gap-3">
        <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <Package className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold">Produtos</h1>
          <p className="text-sm text-muted-foreground">Central de gestão dos seus produtos.</p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Link
          to="/app/$slug/produtos/demandas"
          params={{ slug }}
          className="flex items-start gap-3 rounded-xl border border-border bg-background p-4 text-left transition hover:border-primary/50 hover:bg-accent/40"
        >
          <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
            <BellRing className="h-5 w-5" />
          </div>
          <div>
            <p className="font-medium">Avise-me</p>
            <p className="text-xs text-muted-foreground">Acompanhe produtos solicitados e clientes aguardando reposição.</p>
          </div>
        </Link>
        {canCreateProducts && (
          <Link
              to="/app/$slug/produtos/cadastrar"
              params={{ slug }}
              className="flex items-start gap-3 rounded-xl border border-border bg-background p-4 text-left transition hover:border-primary/50 hover:bg-accent/40"
            >
              <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
                <Plus className="h-5 w-5" />
              </div>
              <div>
                <p className="font-medium">Novo Produto</p>
                <p className="text-xs text-muted-foreground">Cadastre manualmente ou importe uma planilha XLSX.</p>
              </div>
            </Link>
        )}
        {isOwner && (
          <Link
            to="/app/$slug/suppliers"
            params={{ slug }}
            className="flex items-start gap-3 rounded-xl border border-border bg-background p-4 text-left transition hover:border-primary/50 hover:bg-accent/40"
          >
            <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
              <Truck className="h-5 w-5" />
            </div>
            <div>
              <p className="font-medium">Fornecedores</p>
              <p className="text-xs text-muted-foreground">Gerencie seus fornecedores e dados de compra.</p>
            </div>
          </Link>
        )}
        {isOwner && (
            <Link
              to="/app/$slug/produtos/ocultos"
              params={{ slug }}
              className="flex items-start gap-3 rounded-xl border border-border bg-background p-4 text-left transition hover:border-primary/50 hover:bg-accent/40"
            >
              <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
                <EyeOff className="h-5 w-5" />
              </div>
              <div>
                <p className="font-medium">Produtos Ocultos</p>
                <p className="text-xs text-muted-foreground">Itens ocultos das buscas do CRM e da loja virtual. Reative quando quiser.</p>
              </div>
            </Link>
        )}

        {profile?.role === "admin" && (
          <Link
            to="/app/$slug/produtos/revenda"
            params={{ slug }}
            className="flex items-start gap-3 rounded-xl border border-border bg-background p-4 text-left transition hover:border-primary/50 hover:bg-accent/40"
          >
            <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
              <Store className="h-5 w-5" />
            </div>
            <div>
              <p className="font-medium">Revender produtos</p>
              <p className="text-xs text-muted-foreground">Importe produtos de outras empresas com imagem e preço, sempre sincronizados.</p>
            </div>
          </Link>
        )}
      </div>
      {isOwner && currentCompanyId && <CategoryManager companyId={currentCompanyId} />}
    </div>
  );
}
