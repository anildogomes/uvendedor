import { BellRing, EyeOff, Folder, Package, Plus, Store, Tags, Truck } from "lucide-react";

/**
 * Cópia da tela "Produtos" do CRM das distribuidoras para a aba Revenda do
 * gerenciador do SaaS: mesmo cabeçalho e mesmo conjunto de acessos.
 */

export interface AdminRevendaProdutosProps {
  /** Nome da distribuidora em foco (aparece no aviso ao abrir no CRM). */
  empresaNome?: string | null;
  /** Abre a tela equivalente no CRM da distribuidora. */
  onAbrirNoCrm: (path: string) => void;
  /** Abre a cópia da tela "Novo produto" dentro do próprio gerenciador. */
  onNovoProduto?: () => void;
}

type Entrada = {
  key: string;
  path: string;
  icon: typeof Folder;
  title: string;
  desc: string;
};

const entradas: Entrada[] = [
  {
    key: "novo",
    path: "/produtos/cadastrar",
    icon: Plus,
    title: "Novo produto",
    desc: "Cadastre manualmente ou importe uma planilha XLSX.",
  },
  {
    key: "categorias",
    path: "/produtos",
    icon: Folder,
    title: "Categorias",
    desc: "Organize categorias e subcategorias dos seus produtos.",
  },
  {
    key: "etiquetas",
    path: "/etiquetas",
    icon: Tags,
    title: "Etiquetas",
    desc: "Gere e imprima etiquetas para identificação dos volumes de seus clientes.",
  },
  {
    key: "ocultos",
    path: "/produtos/ocultos",
    icon: EyeOff,
    title: "Produtos ocultos",
    desc: "Itens ocultos das buscas do CRM e da loja virtual. Reative quando quiser.",
  },
  {
    key: "avise",
    path: "/produtos/demandas",
    icon: BellRing,
    title: "Avise-me",
    desc: "Acompanhe produtos solicitados e clientes aguardando reposição.",
  },
  {
    key: "fornecedores",
    path: "/suppliers",
    icon: Truck,
    title: "Fornecedores",
    desc: "Gerencie seus fornecedores e dados de compra.",
  },
  {
    key: "revenda",
    path: "/produtos/revenda",
    icon: Store,
    title: "Revender produtos",
    desc: "Importe produtos de outras empresas com imagem e preço, sempre sincronizados.",
  },
];

export default function AdminRevendaProdutos({ onAbrirNoCrm, onNovoProduto }: AdminRevendaProdutosProps) {
  return (
    <div className="mx-auto max-w-5xl px-4 pb-10 pt-5 sm:px-6 sm:pt-8">
      <header className="mb-6 flex items-start gap-3">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-[13px] bg-primary/10 text-primary shadow-sm">
          <Package className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl font-semibold leading-tight tracking-[-0.02em]">Produtos</h1>
        </div>
      </header>

      <div className="grid gap-3 sm:grid-cols-2">
        {entradas.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => {
              if (item.key === "novo" && onNovoProduto) {
                onNovoProduto();
                return;
              }
              onAbrirNoCrm(item.path);
            }}
            className="group flex items-start gap-3 rounded-xl border border-border/80 bg-card px-4 py-4 text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:border-primary/40 hover:bg-primary/[0.03]"
          >
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <item.icon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold">{item.title}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{item.desc}</p>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
