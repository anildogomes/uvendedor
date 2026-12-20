import { useCallback, useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Eye, Loader2, Package, Search, Store } from "lucide-react";
import { DashboardFilterBar } from "@/components/dashboard-filter-bar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  buscarRevendaDashboard,
  type RevendaProduto,
} from "@/lib/admin-revenda.functions";
import type { ProductCategory } from "@/lib/product-categories";
import { cn } from "@/lib/utils";

/**
 * Cópia do CRM-Dashboard do distribuidor para a aba Revenda do gerenciador do
 * SaaS: mesma busca, mesmos filtros (categorias, marcas, ordenação, estoque),
 * mesmaalternância entre grade e lista, sobre a distribuidora em foco.
 */

type ModoVisualizacao = "grid" | "list";

export interface AdminRevendaBuscaProps {
  /** Distribuidora em foco. */
  empresaId: string | null;
  /** Nome da distribuidora em foco (usado nos avisos e ações). */
  empresaNome?: string | null;
  /** Abre a tela equivalente no CRM real da distribuidora. */
  onAbrirNoCrm?: () => void;
}

function formatarPreco(valor: number | null) {
  if (valor === null || valor === undefined) return "-";
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export default function AdminRevendaBusca({
  empresaId,
  empresaNome,
  onAbrirNoCrm,
}: AdminRevendaBuscaProps) {
  const buscar = useServerFn(buscarRevendaDashboard);

  const [termo, setTermo] = useState("");
  const [termoAplicado, setTermoAplicado] = useState("");
  const [marcas, setMarcas] = useState<string[]>([]);
  const [categorias, setCategorias] = useState<string[]>([]);
  const [estoque, setEstoque] = useState<"available" | "all">("available");
  const [ordenacao, setOrdenacao] = useState("sku_asc");
  const [visao, setVisao] = useState<ModoVisualizacao>("grid");
  const [produtos, setProdutos] = useState<RevendaProduto[]>([]);
  const [temMais, setTemMais] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [mostrarPreco, setMostrarPreco] = useState(true);
  const [todasMarcas, setTodasMarcas] = useState<string[]>([]);
  const [todasCategorias, setTodasCategorias] = useState<ProductCategory[]>([]);
  const [vinculos, setVinculos] = useState<Array<{ product_id: string; category_id: string }>>([]);

  const carregar = useCallback(
    async (acrescentar: boolean) => {
      if (!empresaId) return;
      setCarregando(true);
      setErro(null);
      try {
        const resposta = await buscar({
          data: {
            empresaId,
            termo: termoAplicado,
            marcas,
            categorias,
            estoque,
            ordenacao,
            offset: acrescentar ? produtos.length : 0,
            limite: 24,
          },
        });
        setProdutos((atuais) => (acrescentar ? [...atuais, ...resposta.produtos] : resposta.produtos));
        setTemMais(resposta.temMais);
        setTodasMarcas(resposta.marcas);
        setTodasCategorias(
          resposta.categorias.map((categoria) => ({
            id: categoria.id,
            name: categoria.name,
            parent_id: categoria.parent_id,
          })) as unknown as ProductCategory[],
        );
        setVinculos(resposta.vinculos);
      } catch (erroCapturado) {
        setErro(
          erroCapturado instanceof Error ? erroCapturado.message : "Não foi possível carregar os produtos.",
        );
      } finally {
        setCarregando(false);
      }
    },
    [buscar, categorias, empresaId, estoque, marcas, produtos.length, termoAplicado],
  );

  useEffect(() => {
    if (!empresaId) return;
    void carregar(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empresaId, termoAplicado, marcas.join("|"), categorias.join("|"), estoque, ordenacao]);

  const totalResultado = produtos.length;

  const categoriaAtiva = useMemo(
    () => categorias.map((id) => todasCategorias.find((c) => c.id === id)?.name).filter(Boolean),
    [categorias, todasCategorias],
  );

  const limparTudo = () => {
    setTermo("");
    setTermoAplicado("");
    setMarcas([]);
    setCategorias([]);
    setEstoque("available");
    setOrdenacao("sku_asc");
  };

  if (!empresaId) {
    return (
      <div className="rounded-2xl border border-dashed border-black/10 bg-white p-10 text-center">
        <Store className="mx-auto h-8 w-8 text-[#94A3B8]" aria-hidden="true" />
        <p className="mt-3 text-sm font-semibold text-[#334155]">Nenhuma distribuidora selecionada</p>
        <p className="mt-1 text-[12px] text-[#64748B]">
          Escolha uma distribuidora para ver o dashboard exatamente como ela aparece no CRM.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold text-[#0F172A]">
            Dashboard {empresaNome ? `— ${empresaNome}` : ""}
          </h2>
          <p className="text-[12px] text-[#64748B]">
            Mesma tela do CRM do distribuidor, dentro do gerenciador do SaaS.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setMostrarPreco((valor) => !valor)}
            className="h-8 rounded-full px-3 text-[12px] font-semibold"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            {mostrarPreco ? "Ocultar preços" : "Mostrar preços"}
          </Button>
          {onAbrirNoCrm && (
            <Button
              type="button"
              onClick={onAbrirNoCrm}
              className="h-8 rounded-full bg-emerald-700 px-3 text-[12px] font-semibold text-white hover:bg-emerald-800"
            >
              <Store className="h-3.5 w-3.5" aria-hidden="true" />
              Abrir no CRM do distribuidor
            </Button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 rounded-2xl border border-black/[0.08] bg-white px-3 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <Search className="h-4 w-4 shrink-0 text-[#94A3B8]" aria-hidden="true" />
        <Input
          value={termo}
          onChange={(evento) => setTermo(evento.target.value)}
          onKeyDown={(evento) => {
            if (evento.key === "Enter") setTermoAplicado(termo.trim());
          }}
          placeholder="Buscar produtos por nome, SKU, marca ou categoria..."
          className="h-9 flex-1 border-0 px-0 text-[13px] shadow-none focus-visible:ring-0"
          aria-label="Buscar produtos"
        />
        <Button
          type="button"
          onClick={() => setTermoAplicado(termo.trim())}
          className="h-8 shrink-0 rounded-full bg-emerald-700 px-4 text-[12px] font-semibold text-white hover:bg-emerald-800"
        >
          Buscar
        </Button>
      </div>

      <DashboardFilterBar
        priceList={null}
        onPriceListChange={() => {}}
        priceListOptions={[]}
        availability={estoque}
        onAvailabilityChange={(valor) => setEstoque(valor)}
        sortBy={ordenacao}
        onSortByChange={(valor) => setOrdenacao(valor)}
        viewMode={visao}
        onViewModeChange={(valor) => setVisao(valor)}
        onReset={limparTudo}
        searchMode="categories"
        categories={todasCategorias}
        assignments={vinculos}
        brands={todasMarcas}
        selectedBrands={marcas}
        selectedCategoryIds={categorias}
        loading={carregando}
        resultCount={totalResultado}
        canReset={
          Boolean(termoAplicado) || marcas.length > 0 || categorias.length > 0 || estoque !== "available"
        }
        onSearchModeChange={() => {}}
        onBrandsChange={setMarcas}
        onCategoriesChange={setCategorias}
      />

      {categoriaAtiva.length > 0 && (
        <p className="text-[12px] text-[#64748B]">
          Filtros de categoria: {categoriaAtiva.join(", ")}
        </p>
      )}

      {erro && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700">
          {erro}
        </p>
      )}

      {carregando && produtos.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-black/[0.08] bg-white py-14 text-[12px] text-[#64748B]">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Carregando produtos...
        </div>
      ) : produtos.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-black/10 bg-white py-14 text-center">
          <Package className="mx-auto h-8 w-8 text-[#94A3B8]" aria-hidden="true" />
          <p className="mt-3 text-sm font-semibold text-[#334155]">Nenhum produto encontrado</p>
          <p className="mt-1 text-[12px] text-[#64748B]">
            Ajuste a busca ou limpe os filtros para ver o catálogo da distribuidora.
          </p>
        </div>
      ) : visao === "grid" ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {produtos.map((produto) => (
            <article
              key={produto.id}
              className="overflow-hidden rounded-2xl border border-black/[0.07] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
            >
              <div className="aspect-square w-full overflow-hidden bg-[#F8FAFC]">
                {produto.image_url ? (
                  <img
                    src={produto.image_url}
                    alt={produto.name}
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div className="grid h-full w-full place-items-center">
                    <Package className="h-7 w-7 text-[#CBD5E1]" aria-hidden="true" />
                  </div>
                )}
              </div>
              <div className="space-y-1 p-3">
                <p className="truncate text-[13px] font-semibold text-[#0F172A]" title={produto.name}>
                  {produto.name}
                </p>
                <p className="truncate text-[11px] text-[#64748B]">
                  {[produto.brand, produto.category].filter(Boolean).join(" • ") || "-"}
                </p>
                <p className="text-[11px] text-[#94A3B8]">SKU {produto.sku ?? "-"}</p>
                {mostrarPreco && (
                  <p className="text-[13px] font-bold text-emerald-700">
                    {formatarPreco(produto.price)}
                  </p>
                )}
                <p className="text-[11px] text-[#64748B]">Estoque: {produto.stock ?? 0}</p>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-black/[0.07] bg-white">
          <table className="w-full text-left text-[12px]">
            <thead className="bg-[#F8FAFC] text-[11px] uppercase tracking-wide text-[#64748B]">
              <tr>
                <th className="px-3 py-2 font-semibold">Produto</th>
                <th className="px-3 py-2 font-semibold">SKU</th>
                <th className="px-3 py-2 font-semibold">Marca</th>
                <th className="px-3 py-2 font-semibold">Categoria</th>
                {mostrarPreco && <th className="px-3 py-2 font-semibold">Preço</th>}
                <th className="px-3 py-2 font-semibold">Estoque</th>
              </tr>
            </thead>
            <tbody>
              {produtos.map((produto) => (
                <tr key={produto.id} className="border-t border-black/[0.05]">
                  <td className="px-3 py-2 font-medium text-[#0F172A]">{produto.name}</td>
                  <td className="px-3 py-2 text-[#64748B]">{produto.sku ?? "-"}</td>
                  <td className="px-3 py-2 text-[#64748B]">{produto.brand ?? "-"}</td>
                  <td className="px-3 py-2 text-[#64748B]">{produto.category ?? "-"}</td>
                  {mostrarPreco && (
                    <td className="px-3 py-2 font-semibold text-emerald-700">
                      {formatarPreco(produto.price)}
                    </td>
                  )}
                  <td className="px-3 py-2 text-[#64748B]">{produto.stock ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {temMais && (
        <div className="flex justify-center">
          <Button
            type="button"
            variant="outline"
            disabled={carregando}
            onClick={() => void carregar(true)}
            className={cn("h-9 rounded-full px-4 text-[12px] font-semibold")}
          >
            {carregando ? "Carregando..." : "Carregar mais produtos"}
          </Button>
        </div>
      )}
    </div>
  );
}
