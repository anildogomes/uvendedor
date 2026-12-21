import { useCallback, useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Eye, EyeOff, Loader2, Package, Search, Store } from "lucide-react";
import { DashboardFilterBar } from "@/components/dashboard-filter-bar";
import { DashboardProductSearch } from "@/components/dashboard-product-search";
import { Button } from "@/components/ui/button";
import {
  buscarRevendaDashboard,
  type RevendaProduto,
} from "@/lib/admin-revenda.functions";
import type { ProductCategory } from "@/lib/product-categories";
import { cn } from "@/lib/utils";

/**
 * Cópia do CRM-Dashboard do distribuidor para a aba Revenda do gerenciador do
 * SaaS: mesma tela de busca (título, campo de busca, filtros, resultados).
 */

type ModoVisualizacao = "grid" | "list";

export interface AdminRevendaBuscaProps {
  /** Distribuidora em foco. */
  empresaId: string | null;
  /** Nome da distribuidora em foco (usado nos avisos e ações). */
  empresaNome?: string | null;
}

function formatarPreco(valor: number | null) {
  if (valor === null || valor === undefined) return "-";
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export default function AdminRevendaBusca({
  empresaId,
  empresaNome,
}: AdminRevendaBuscaProps) {
  const buscar = useServerFn(buscarRevendaDashboard);

  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [marcas, setMarcas] = useState<string[]>([]);
  const [categorias, setCategorias] = useState<string[]>([]);
  const [estoque, setEstoque] = useState<"available" | "all">("available");
  const [ordenacao, setOrdenacao] = useState("sku_asc");
  const [visao, setVisao] = useState<ModoVisualizacao>("grid");
  const [produtos, setProdutos] = useState<RevendaProduto[]>([]);
  const [temMais, setTemMais] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [hidePrice, setHidePrice] = useState(false);
  const [todasMarcas, setTodasMarcas] = useState<string[]>([]);
  const [todasCategorias, setTodasCategorias] = useState<ProductCategory[]>([]);
  const [vinculos, setVinculos] = useState<Array<{ product_id: string; category_id: string }>>([]);

  // Debounce igual ao CRM: a busca só dispara 500ms após a digitação.
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 500);
    return () => clearTimeout(timer);
  }, [query]);

  const carregar = useCallback(
    async (acrescentar: boolean) => {
      if (!empresaId) return;
      if (acrescentar) setCarregandoMais(true);
      else setCarregando(true);
      setErro(null);
      try {
        const resposta = await buscar({
          data: {
            empresaId,
            termo: debounced,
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
        setCarregandoMais(false);
      }
    },
    [buscar, categorias, debounced, empresaId, estoque, marcas, produtos.length, ordenacao],
  );

  useEffect(() => {
    if (!empresaId) return;
    void carregar(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empresaId, debounced, marcas.join("|"), categorias.join("|"), estoque, ordenacao]);

  // Atualização automática: assim que um produto é repassado (ou cadastrado /
  // importado) em outra tela do gerenciador, ele aparece aqui na busca sem
  // precisar recarregar a página manualmente.
  useEffect(() => {
    if (!empresaId) return;
    const atualizar = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void carregar(false);
    };
    const intervalo = setInterval(atualizar, 15000);
    window.addEventListener("focus", atualizar);
    document.addEventListener("visibilitychange", atualizar);
    return () => {
      clearInterval(intervalo);
      window.removeEventListener("focus", atualizar);
      document.removeEventListener("visibilitychange", atualizar);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empresaId]);

  const primeiroNome = useMemo(
    () => (empresaNome ? empresaNome.split(" ")[0] : ""),
    [empresaNome],
  );

  // Os produtos só são apresentados quando o usuário requisita: digitando no
  // searchbar ou escolhendo opções na caixa de ferramentas (filtros).
  const buscaSolicitada = useMemo(
    () =>
      Boolean(debounced) ||
      marcas.length > 0 ||
      categorias.length > 0 ||
      estoque !== "available" ||
      ordenacao !== "sku_asc",
    [categorias.length, debounced, marcas.length, estoque, ordenacao],
  );

  // Sugestões da barra de busca (mesmo formato usado pelo CRM).
  const sugestoes = useMemo(
    () =>
      (buscaSolicitada ? produtos : []).map((produto) => ({
        id: produto.id,
        name: produto.name,
        sku: produto.sku ?? "",
        brand: produto.brand ?? null,
        category: produto.category ?? null,
        category_names: produto.category ?? null,
        description: null,
      })),
    [buscaSolicitada, produtos],
  );

  const limparBusca = () => {
    setQuery("");
    setDebounced("");
    setMarcas([]);
    setCategorias([]);
    setEstoque("available");
    setOrdenacao("sku_asc");
    setVisao("grid");
  };

  if (!empresaId) {
    return (
      <div className="rounded-2xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-12 text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#F1F5F9]">
          <Store className="h-8 w-8 text-[#94A3B8]" aria-hidden="true" />
        </div>
        <p className="text-sm font-semibold text-[#334155]">Nenhuma distribuidora selecionada</p>
        <p className="mt-2 text-xs text-[#94A3B8]">
          Escolha uma distribuidora para ver o dashboard exatamente como ela aparece no CRM.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 px-2 pb-10 sm:px-4">
      <div className="mx-auto grid w-full max-w-[1680px] grid-cols-1 items-start gap-4">
        <main className="min-w-0">
          <h1 className="mb-8 w-full text-center text-lg font-bold text-foreground sm:text-2xl">
            O que vamos procurar{primeiroNome ? `, ${primeiroNome}` : ""}?
          </h1>

          <div className="grid items-start gap-3">
            <div className="min-w-0 space-y-2">
              <DashboardProductSearch
                query={query}
                products={sugestoes}
                loading={carregando}
                onChange={setQuery}
                onClear={() => setQuery("")}
                onSelect={(busca) => setQuery(busca)}
                tools={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setHidePrice((valor) => !valor)}
                    className={cn(
                      "grid h-9 w-9 shrink-0 place-items-center rounded-full bg-transparent p-0 transition-colors hover:bg-transparent hover:opacity-70 focus-visible:ring-2 focus-visible:ring-primary/30",
                      hidePrice ? "text-primary" : "text-muted-foreground",
                    )}
                    aria-label={hidePrice ? "Mostrar preços" : "Ocultar preços"}
                    title={hidePrice ? "Mostrar preços" : "Ocultar preços"}
                  >
                    {hidePrice ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
                  </Button>
                }
              />

              <div className="mb-3 flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 px-1 sm:px-2">
                <div className="hidden w-full min-w-0 xl:block">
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
                    onReset={limparBusca}
                    resultCount={buscaSolicitada ? produtos.length : 0}
                    canReset={Boolean(query.trim() || marcas.length > 0 || categorias.length > 0 || estoque !== "available" || ordenacao !== "sku_asc" || visao !== "grid")}
                    searchMode="categories"
                    categories={todasCategorias}
                    assignments={vinculos}
                    brands={todasMarcas}
                    selectedBrands={marcas}
                    selectedCategoryIds={categorias}
                    loading={carregando}
                    onSearchModeChange={() => {}}
                    onBrandsChange={setMarcas}
                    onCategoriesChange={setCategorias}
                  />
                </div>
              </div>

              {erro && (
                <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700">
                  {erro}
                </p>
              )}

              {!buscaSolicitada ? (
                <div className="rounded-2xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-12 text-center">
                  <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#F1F5F9]">
                    <Search className="h-8 w-8 text-[#94A3B8]" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-semibold text-[#334155]">Busque os produtos da revenda</p>
                  <p className="mt-2 text-xs text-[#94A3B8]">
                    Digite no campo de busca ou escolha uma opção na caixa de ferramentas abaixo para ver os
                    resultados.
                  </p>
                </div>
              ) : carregando && produtos.length === 0 ? (
                <div className="flex items-center justify-center gap-2 rounded-2xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] py-14 text-[12px] text-[#64748B]">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Carregando produtos...
                </div>
              ) : produtos.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-12 text-center">
                  <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#F1F5F9]">
                    <Search className="h-8 w-8 text-[#94A3B8]" aria-hidden="true" />
                  </div>
                  <p className="text-sm text-[#64748B]">
                    Nenhum produto encontrado{debounced ? <> (para "<span className="text-[#1E293B]">{debounced}</span>")</> : null}.
                  </p>
                  <p className="mt-2 text-xs text-[#94A3B8]">
                    Os produtos aparecem aqui quando forem cadastrados manualmente, importados por planilha (xlsx) ou
                    repassados de outra distribuidora do SaaS.
                  </p>
                </div>
              ) : visao === "grid" ? (
                <div className="dashboard-results-grid grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 xl:grid-cols-5">
                  {produtos.map((produto) => (
                    <div key={produto.id} className="group relative min-w-0 mx-auto w-full max-w-[268px]">
                      <article className="overflow-hidden rounded-2xl border border-black/[0.07] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                        <div className="aspect-square w-full overflow-hidden bg-[#F8FAFC]">
                          {produto.image_url ? (
                            <img src={produto.image_url} alt={produto.name} className="h-full w-full object-cover" loading="lazy" />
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
                          {!hidePrice && (
                            <p className="text-[13px] font-bold text-emerald-700">{formatarPreco(produto.price)}</p>
                          )}
                          <p className="text-[11px] text-[#64748B]">Estoque: {produto.stock ?? 0}</p>
                        </div>
                      </article>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col divide-y divide-black/[0.07] overflow-hidden rounded-xl border border-border bg-card sm:overflow-visible">
                  {produtos.map((produto) => (
                    <div key={produto.id} className="flex items-center gap-3 px-3 py-2 transition hover:bg-muted/50">
                      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-[#F8FAFC]">
                        {produto.image_url ? (
                          <img src={produto.image_url} alt={produto.name} className="h-full w-full object-cover" loading="lazy" />
                        ) : null}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-[#0F172A]">{produto.name}</p>
                        <p className="truncate text-[11px] text-[#64748B]">
                          {[produto.brand, produto.category].filter(Boolean).join(" • ") || "-"}
                        </p>
                      </div>
                      <p className="hidden shrink-0 text-[11px] text-[#94A3B8] sm:block">SKU {produto.sku ?? "-"}</p>
                      {!hidePrice && (
                        <p className="shrink-0 text-[13px] font-bold text-emerald-700">{formatarPreco(produto.price)}</p>
                      )}
                      <p className="shrink-0 text-[12px] text-[#64748B]">Est. {produto.stock ?? 0}</p>
                    </div>
                  ))}
                </div>
              )}

              {temMais && (
                <div className="mt-6 flex justify-center">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void carregar(true)}
                    disabled={carregandoMais}
                  >
                    {carregandoMais ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Carregando...
                      </>
                    ) : (
                      "Carregar mais"
                    )}
                  </Button>
                </div>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
