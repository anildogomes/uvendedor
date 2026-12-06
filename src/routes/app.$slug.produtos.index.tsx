import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowLeft, BellRing, Folder, Package, Plus, EyeOff, Store, Truck, Tags } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { PERMISSIONS, usePermission } from "@/hooks/use-permission";
import { CategoryManager } from "@/components/category-manager";
import { SectionHeader, ShortcutList } from "@/components/section-shortcut-list";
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

type Entry = {
  key: string;
  to?: string;
  icon: typeof Folder;
  title: string;
  desc: string;
  show: boolean;
};

// Cor sólida do ícone de cada acesso (padrão Ajustes do iOS).
const colors: Record<string, string> = {
  novo: "bg-[#0a84ff]",
  categorias: "bg-[#30d158]",
  etiquetas: "bg-[#5e5ce6]",
  ocultos: "bg-[#bf5af2]",
  avise: "bg-[#ff9f0a]",
  fornecedores: "bg-[#ff453a]",
  revenda: "bg-[#64d2ff]",
};

function ProdutosPage() {
  const { slug } = useParams({ from: "/app/$slug/produtos/" });
  const { profile, isOwner, currentCompanyId } = useAuth();
  const createProducts = usePermission(PERMISSIONS.CREATE_PRODUCTS);
  const canCreateProducts = isOwner || createProducts.allowed;
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const showCategories = isOwner && !!currentCompanyId;

  const entries: Entry[] = [
    { key: "novo", to: "/app/$slug/produtos/cadastrar", icon: Plus, title: "Novo produto", desc: "Cadastre manualmente ou importe uma planilha XLSX.", show: canCreateProducts },
    { key: "categorias", icon: Folder, title: "Categorias", desc: "Organize categorias e subcategorias dos seus produtos.", show: showCategories },
    { key: "etiquetas", to: "/app/$slug/etiquetas", icon: Tags, title: "Etiquetas", desc: "Gere e imprima etiquetas para identificação dos volumes de seus clientes.", show: true },
    { key: "ocultos", to: "/app/$slug/produtos/ocultos", icon: EyeOff, title: "Produtos ocultos", desc: "Itens ocultos das buscas do CRM e da loja virtual. Reative quando quiser.", show: isOwner },
    { key: "avise", to: "/app/$slug/produtos/demandas", icon: BellRing, title: "Avise-me", desc: "Acompanhe produtos solicitados e clientes aguardando reposição.", show: true },
    { key: "fornecedores", to: "/app/$slug/suppliers", icon: Truck, title: "Fornecedores", desc: "Gerencie seus fornecedores e dados de compra.", show: isOwner },
    { key: "revenda", to: "/app/$slug/produtos/revenda", icon: Store, title: "Revender produtos", desc: "Importe produtos de outras empresas com imagem e preço, sempre sincronizados.", show: profile?.role === "admin" },
  ];
  const visible = entries.filter((item) => item.show);

  return (
    <div className="mx-auto max-w-5xl px-4 pb-10 pt-5 sm:px-6 sm:pt-8">
      {/* Celular e tablet: lista de acessos no mesmo padrão da página de Vendas
          (ícone quadrado com gradiente + título grande + lista agrupada no
          estilo Ajustes do iOS, com ícones de cor sólida). */}
      <div className="xl:hidden">
        <SectionHeader icon={Package} title="Produtos" from="from-[#0a84ff]" to="to-[#5e5ce6]" />
        <ShortcutList
          ariaLabel="Menu de produtos"
          slug={slug}
          items={visible.map((item) => ({
            label: item.title,
            icon: item.icon,
            color: colors[item.key] ?? "bg-[#0a84ff]",
            to: item.to,
            onClick: item.to ? undefined : () => setCategoriesOpen(true),
          }))}
        />
      </div>

      {/* PC */}
      <div className="hidden xl:block">
        <header className="mb-6 flex items-start gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-[13px] bg-primary/10 text-primary shadow-sm">
            <Package className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-3xl font-semibold leading-tight tracking-[-0.02em]">Produtos</h1>
          </div>
        </header>

        <div className="grid gap-3 sm:grid-cols-2">
          {visible.map((item) => {
            const cls = "group flex items-start gap-3 rounded-xl border border-border/80 bg-card px-4 py-4 text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:border-primary/40 hover:bg-primary/[0.03]";
            const inner = (
              <>
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                  <item.icon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="font-semibold">{item.title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{item.desc}</p>
                </div>
              </>
            );
            return item.to ? (
              <Link key={item.key} to={item.to} params={{ slug }} className={cls}>{inner}</Link>
            ) : (
              <button key={item.key} type="button" onClick={() => setCategoriesOpen(true)} className={cls}>{inner}</button>
            );
          })}
        </div>
      </div>

      {showCategories && (
        <Dialog open={categoriesOpen} onOpenChange={setCategoriesOpen}>
          <DialogContent className="max-h-[88dvh] max-w-2xl overflow-y-auto max-xl:[&>button.absolute]:hidden">
            <div className="flex items-center gap-3 xl:hidden">
              <button
                type="button"
                onClick={() => setCategoriesOpen(false)}
                aria-label="Voltar para Produtos"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#0a84ff] text-white shadow-[0_6px_16px_rgba(10,132,255,0.38)] ring-4 ring-[#0a84ff]/15 transition active:scale-90"
              >
                <ArrowLeft className="h-6 w-6 stroke-[2.6]" />
              </button>
              <span className="text-[26px] font-bold leading-tight tracking-[-0.04em]">Categorias</span>
            </div>
            <div className="hidden xl:block">
              <button
                type="button"
                onClick={() => setCategoriesOpen(false)}
                aria-label="Voltar para Produtos"
                className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <ArrowLeft className="h-4 w-4" /> Produtos
              </button>
            </div>
            <DialogHeader className="hidden xl:block">
              <DialogTitle>Categorias</DialogTitle>
            </DialogHeader>
            <CategoryManager companyId={currentCompanyId!} />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
