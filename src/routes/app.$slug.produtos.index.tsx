import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { BellRing, ChevronRight, Folder, Package, Plus, EyeOff, Store, Truck } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { PERMISSIONS, usePermission } from "@/hooks/use-permission";
import { CategoryManager } from "@/components/category-manager";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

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
  const [categoriesOpen, setCategoriesOpen] = useState(false);

  const items = [
    { to: "/app/$slug/produtos/demandas", icon: BellRing, title: "Avise-me", desc: "Acompanhe produtos solicitados e clientes aguardando reposição.", show: true },
    { to: "/app/$slug/produtos/cadastrar", icon: Plus, title: "Novo produto", desc: "Cadastre manualmente ou importe uma planilha XLSX.", show: canCreateProducts },
    { to: "/app/$slug/suppliers", icon: Truck, title: "Fornecedores", desc: "Gerencie seus fornecedores e dados de compra.", show: isOwner },
    { to: "/app/$slug/produtos/ocultos", icon: EyeOff, title: "Produtos ocultos", desc: "Itens ocultos das buscas do CRM e da loja virtual. Reative quando quiser.", show: isOwner },
    { to: "/app/$slug/produtos/revenda", icon: Store, title: "Revender produtos", desc: "Importe produtos de outras empresas com imagem e preço, sempre sincronizados.", show: profile?.role === "admin" },
  ] as const;
  const visible = items.filter((item) => item.show);
  const showCategories = isOwner && !!currentCompanyId;

  return (
    <div className="mx-auto max-w-5xl px-4 pb-10 pt-5 sm:px-6 sm:pt-8">
      {/* Celular e tablet: lista de acessos estilo Ajustes */}
      <div className="xl:hidden">
        <h1 className="mb-4 px-1 text-[2rem] font-bold leading-tight tracking-tight">Produtos</h1>
        <div className="overflow-hidden rounded-2xl border border-border/70 bg-card">
          {visible.map((item, index) => (
            <Link
              key={item.to}
              to={item.to}
              params={{ slug }}
              className={`flex items-center gap-3 px-4 py-3 transition active:bg-muted ${index > 0 ? "border-t border-border/60" : ""}`}
            >
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
                <item.icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{item.title}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>
          ))}
          {showCategories && (
            <button
              type="button"
              onClick={() => setCategoriesOpen(true)}
              className={`flex w-full items-center gap-3 px-4 py-3 text-left transition active:bg-muted ${visible.length > 0 ? "border-t border-border/60" : ""}`}
            >
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
                <Folder className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1 truncate text-[15px] font-medium">Categorias</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>
          )}
        </div>
      </div>

      {/* PC */}
      <div className="hidden xl:block">
        <header className="mb-6 flex items-start gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-[13px] bg-primary/10 text-primary shadow-sm">
            <Package className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Catálogo</p>
            <h1 className="mt-0.5 text-3xl font-semibold leading-tight tracking-[-0.02em]">Produtos</h1>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Gerencie o catálogo e acompanhe as solicitações do seu time.</p>
          </div>
        </header>

        <div className="grid gap-3 sm:grid-cols-2">
          {visible.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              params={{ slug }}
              className="group flex items-start gap-3 rounded-xl border border-border/80 bg-card px-4 py-4 text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:border-primary/40 hover:bg-primary/[0.03]"
            >
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <item.icon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="font-semibold">{item.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{item.desc}</p>
              </div>
            </Link>
          ))}
          {showCategories && (
            <button
              type="button"
              onClick={() => setCategoriesOpen(true)}
              className="group flex items-start gap-3 rounded-xl border border-border/80 bg-card px-4 py-4 text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:border-primary/40 hover:bg-primary/[0.03]"
            >
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <Folder className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="font-semibold">Categorias</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Organize categorias e subcategorias dos seus produtos.</p>
              </div>
            </button>
          )}
        </div>
      </div>

      {showCategories && (
        <Dialog open={categoriesOpen} onOpenChange={setCategoriesOpen}>
          <DialogContent className="max-h-[88dvh] max-w-2xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Categorias</DialogTitle>
            </DialogHeader>
            <CategoryManager companyId={currentCompanyId!} />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
