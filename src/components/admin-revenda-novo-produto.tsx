import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check, FileSpreadsheet, Link2, Loader2, Package, PackagePlus, Search, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  criarRevendaProduto,
  importarRevendaProdutos,
  listarRepasseMarcas,
  listarRepasseProdutos,
  listarRevendaDistribuidoras,
  repassarRevendaProdutos,
} from "@/lib/admin-revenda-produtos.functions";

/**
 * Cópia da tela "Novo produto" do CRM das distribuidoras para a aba Revenda
 * do gerenciador do SaaS, com as três formas de origem do produto:
 *  1. Cadastro manual;
 *  2. Importação via planilha (XLSX/CSV);
 *  3. Repasse (produtos de outra distribuidora do SaaS, com imagem e preço
 *     sincronizados com o original).
 */

export interface AdminRevendaNovoProdutoProps {
  /** Distribuidora em foco (destino dos produtos). */
  empresaId: string | null;
  empresaNome?: string | null;
}

type Aba = "manual" | "import" | "repasse";

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const parseMoney = (v: string): number | null => {
  const s = v.trim();
  if (!s) return null;
  let n: number;
  if (s.includes(",")) n = Number(s.replace(/\./g, "").replace(",", "."));
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) n = Number(s.replace(/\./g, ""));
  else n = Number(s);
  return Number.isFinite(n) ? n : null;
};

export default function AdminRevendaNovoProduto({ empresaId, empresaNome }: AdminRevendaNovoProdutoProps) {
  const [aba, setAba] = useState<Aba>("manual");

  return (
    <div className="mx-auto max-w-5xl px-4 pb-12 pt-5 sm:px-6 sm:pt-8">
      <header className="mb-5 flex items-start gap-3">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-[13px] bg-primary/10 text-primary shadow-sm">
          <Package className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-3xl font-semibold leading-tight tracking-[-0.02em]">Novo produto</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Cadastre manualmente, importe uma planilha ou repasse produtos de outra distribuidora do Uvendedor
            {empresaNome ? ` em ${empresaNome}` : ""}.
          </p>
        </div>
      </header>

      <div className="grid w-full grid-cols-3 gap-1 rounded-xl border bg-card p-1">
        {([
          ["manual", "Cadastro manual"],
          ["import", "Importar XLSX"],
          ["repasse", "Repasse"],
        ] as const).map(([valor, rotulo]) => (
          <button
            key={valor}
            type="button"
            onClick={() => setAba(valor)}
            className={
              "rounded-lg px-3 py-2 text-sm font-medium transition " +
              (aba === valor ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")
            }
          >
            {rotulo}
          </button>
        ))}
      </div>

      <div className="mt-5">
        {aba === "manual" && <FormularioManual empresaId={empresaId} />}
        {aba === "import" && <FormularioImportar empresaId={empresaId} />}
        {aba === "repasse" && <FormularioRepasse empresaId={empresaId} />}
      </div>
    </div>
  );
}

/* ----------------------------- CADASTRO MANUAL ---------------------------- */

function FormularioManual({ empresaId }: { empresaId: string | null }) {
  const salvar = useServerFn(criarRevendaProduto);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    nome: "",
    sku: "",
    marca: "",
    categoria: "",
    preco: "",
    custo: "",
    estoque: "",
    descricao: "",
    imagemUrl: "",
  });

  const upd = (k: keyof typeof form) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async () => {
    if (!empresaId) return toast.error("Nenhuma distribuidora em foco.");
    if (!form.nome.trim() || !form.sku.trim()) return toast.error("Nome e SKU são obrigatórios.");
    const preco = parseMoney(form.preco);
    if (preco == null) return toast.error("Informe o preço de venda.");
    setBusy(true);
    try {
      await salvar({
        data: {
          empresaId,
          nome: form.nome.trim(),
          sku: form.sku.trim(),
          marca: form.marca.trim(),
          categoria: form.categoria.trim(),
          preco,
          custo: parseMoney(form.custo) ?? undefined,
          estoque: form.estoque ? Number(form.estoque) : 0,
          descricao: form.descricao.trim(),
          imagemUrl: form.imagemUrl.trim(),
        },
      });
      toast.success("Produto cadastrado");
      setForm({ nome: "", sku: "", marca: "", categoria: "", preco: "", custo: "", estoque: "", descricao: "", imagemUrl: "" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao cadastrar o produto.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border bg-card p-5 shadow-sm">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Label>Nome *</Label>
          <Input value={form.nome} onChange={upd("nome")} />
        </div>
        <div>
          <Label>SKU *</Label>
          <Input value={form.sku} onChange={upd("sku")} />
        </div>
        <div>
          <Label>Marca</Label>
          <Input value={form.marca} onChange={upd("marca")} />
        </div>
        <div>
          <Label>Categoria</Label>
          <Input value={form.categoria} onChange={upd("categoria")} />
        </div>
        <div>
          <Label>Preço de venda (R$) *</Label>
          <Input value={form.preco} onChange={upd("preco")} inputMode="decimal" placeholder="0,00" />
        </div>
        <div>
          <Label>Valor de compra (R$)</Label>
          <Input value={form.custo} onChange={upd("custo")} inputMode="decimal" placeholder="0,00" />
        </div>
        <div>
          <Label>Estoque</Label>
          <Input value={form.estoque} onChange={upd("estoque")} inputMode="numeric" />
        </div>
        <div className="sm:col-span-2">
          <Label>URL da imagem</Label>
          <Input value={form.imagemUrl} onChange={upd("imagemUrl")} placeholder="https://..." />
        </div>
        <div className="sm:col-span-2">
          <Label>Descrição</Label>
          <Textarea value={form.descricao} onChange={upd("descricao")} rows={2} />
        </div>
      </div>
      <div className="mt-4 flex justify-end">
        <Button onClick={submit} disabled={busy}>
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
          Salvar produto
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------ IMPORTAR XLSX ----------------------------- */

const CAMPOS = [
  { chave: "nome", rotulo: "Nome", aliases: ["nome", "produto", "name", "title"] },
  { chave: "sku", rotulo: "SKU", aliases: ["sku", "codigo", "referencia", "ref", "code"] },
  { chave: "preco", rotulo: "Preço", aliases: ["preco", "valor", "price", "precovenda"] },
  { chave: "marca", rotulo: "Marca", aliases: ["marca", "brand", "fabricante"] },
  { chave: "categoria", rotulo: "Categoria", aliases: ["categoria", "category"] },
  { chave: "estoque", rotulo: "Estoque", aliases: ["estoque", "qtd", "quantidade", "stock"] },
  { chave: "custo", rotulo: "Valor de compra", aliases: ["custo", "valorcompra", "precocompra", "cost", "costprice"] },
  { chave: "descricao", rotulo: "Descrição", aliases: ["descricao", "description"] },
  { chave: "imagem", rotulo: "Imagem (URL)", aliases: ["imagem", "image", "imageurl", "foto", "url"] },
] as const;

type Chave = (typeof CAMPOS)[number]["chave"];

function FormularioImportar({ empresaId }: { empresaId: string | null }) {
  const importar = useServerFn(importarRevendaProdutos);
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [linhas, setLinhas] = useState<Record<string, unknown>[]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapa, setMapa] = useState<Record<string, string>>({});

  const detectar = (hs: string[]) => {
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
    const detectado: Record<string, string> = {};
    for (const campo of CAMPOS) {
      const achado = hs.find((h) => (campo.aliases as readonly string[]).includes(norm(h)));
      detectado[campo.chave] = achado ?? "";
    }
    return detectado;
  };

  const lerArquivo = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const XLSX = await import("xlsx");
      const wb = XLSX.read(buf, { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
      if (!json.length) {
        toast.error("Planilha vazia.");
        return;
      }
      const hs = Object.keys(json[0]);
      setHeaders(hs);
      setLinhas(json);
      setMapa(detectar(hs));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao ler a planilha.");
    }
  };

  const previa = useMemo(
    () =>
      linhas.slice(0, 5).map((linha) => {
        const nome = mapa.nome ? String(linha[mapa.nome] ?? "") : "";
        const sku = mapa.sku ? String(linha[mapa.sku] ?? "") : "";
        const preco = mapa.preco ? parseMoney(String(linha[mapa.preco] ?? "")) : null;
        return { nome, sku, preco };
      }),
    [linhas, mapa],
  );

  const confirmar = async () => {
    if (!empresaId) return toast.error("Nenhuma distribuidora em foco.");
    if (!mapa.nome || !mapa.sku) return toast.error("Mapeie as colunas Nome e SKU.");
    const payload = linhas
      .map((linha) => {
        const preco = mapa.preco ? parseMoney(String(linha[mapa.preco] ?? "")) : null;
        const estoque = mapa.estoque ? Number(String(linha[mapa.estoque] ?? "").replace(",", ".")) : 0;
        return {
          nome: String(linha[mapa.nome] ?? "").trim(),
          sku: String(linha[mapa.sku] ?? "").trim(),
          preco: preco ?? undefined,
          marca: mapa.marca ? String(linha[mapa.marca] ?? "").trim() : undefined,
          categoria: mapa.categoria ? String(linha[mapa.categoria] ?? "").trim() : undefined,
          estoque: Number.isFinite(estoque) ? estoque : 0,
          custo: mapa.custo ? (parseMoney(String(linha[mapa.custo] ?? "")) ?? undefined) : undefined,
          descricao: mapa.descricao ? String(linha[mapa.descricao] ?? "").trim() : undefined,
          imagemUrl: mapa.imagem ? String(linha[mapa.imagem] ?? "").trim() : undefined,
        };
      })
      .filter((item) => item.nome && item.sku);
    if (!payload.length) return toast.error("Nenhuma linha válida encontrada.");
    setBusy(true);
    try {
      const r = await importar({ data: { empresaId, linhas: payload } });
      toast.success(`${r.criados} produto(s) importado(s).`);
      setLinhas([]);
      setHeaders([]);
      setMapa({});
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao importar os produtos.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border bg-card p-5 shadow-sm">
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void lerArquivo(file);
        }}
      />
      {!linhas.length ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <FileSpreadsheet className="h-9 w-9 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">Envie uma planilha .xlsx, .xls ou .csv com os produtos.</p>
          <Button type="button" variant="outline" onClick={() => inputRef.current?.click()}>
            <Upload className="mr-2 h-4 w-4" /> Escolher planilha
          </Button>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            {CAMPOS.map((campo) => (
              <div key={campo.chave}>
                <Label>{campo.rotulo}</Label>
                <select
                  aria-label={`Coluna para ${campo.rotulo}`}
                  value={mapa[campo.chave] ?? ""}
                  onChange={(e) => setMapa((m) => ({ ...m, [campo.chave]: e.target.value }))}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">— não importar —</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="overflow-hidden rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left">
                <tr>
                  <th className="px-3 py-2 font-medium">Nome</th>
                  <th className="px-3 py-2 font-medium">SKU</th>
                  <th className="px-3 py-2 font-medium">Preço</th>
                </tr>
              </thead>
              <tbody>
                {previa.map((linha, i) => (
                  <tr key={i} className="border-t">
                    <td className="px-3 py-2">{linha.nome || "-"}</td>
                    <td className="px-3 py-2">{linha.sku || "-"}</td>
                    <td className="px-3 py-2">{linha.preco != null ? brl(linha.preco) : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">{linhas.length} linha(s) lida(s). Exibindo as 5 primeiras.</p>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => { setLinhas([]); setHeaders([]); setMapa({}); }}>
              Trocar planilha
            </Button>
            <Button onClick={confirmar} disabled={busy}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
              Importar {linhas.length} linha(s)
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/* -------------------------------- REPASSE --------------------------------- */

type ItemRepasse = {
  id: string;
  name: string;
  sku: string | null;
  brand: string | null;
  category: string | null;
  price: number | null;
  stock: number | null;
  image_url: string | null;
  already: boolean;
};

function FormularioRepasse({ empresaId }: { empresaId: string | null }) {
  const listarDistribuidoras = useServerFn(listarRevendaDistribuidoras);
  const listarMarcas = useServerFn(listarRepasseMarcas);
  const listarProdutos = useServerFn(listarRepasseProdutos);
  const repassar = useServerFn(repassarRevendaProdutos);

  const [distribuidoras, setDistribuidoras] = useState<{ id: string; name: string; produtos: number }[]>([]);
  const [marcas, setMarcas] = useState<string[]>([]);
  const [filtroMarca, setFiltroMarca] = useState("__all");
  const [origemId, setOrigemId] = useState("");
  const [termo, setTermo] = useState("");
  const [apenasComEstoque, setApenasComEstoque] = useState(false);
  const [produtos, setProdutos] = useState<ItemRepasse[]>([]);
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [margem, setMargem] = useState("30");
  const [busy, setBusy] = useState(false);
  const [carregando, setCarregando] = useState(false);
  /** True depois que a busca foi executada (para reagir à troca de marca). */
  const [buscado, setBuscado] = useState(false);

  const carregarDistribuidoras = () => {
    listarDistribuidoras()
      .then((lista) => setDistribuidoras(lista))
      .catch((err: Error) => toast.error(err.message));
  };
  useEffect(() => {
    void carregarDistribuidoras();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const origem = distribuidoras.find((d) => d.id === origemId) ?? null;

  const trocaOrigem = (id: string) => {
    setOrigemId(id);
    setProdutos([]);
    setSelecionados(new Set());
    setMarcas([]);
    setFiltroMarca("__all");
    setBuscado(false);
    if (!id) return;
    listarMarcas({ data: { empresaId: id } })
      .then(setMarcas)
      .catch((err: Error) => toast.error(err.message));
  };

  const buscar = async (opcoes?: { marca?: string; estoque?: boolean; termo?: string }) => {
    if (!origemId) return toast.error("Escolha a empresa fornecedora.");
    const marca = opcoes?.marca ?? filtroMarca;
    const estoque = opcoes?.estoque ?? apenasComEstoque;
    const busca = opcoes?.termo ?? termo;
    setCarregando(true);
    setSelecionados(new Set());
    setBuscado(true);
    try {
      const lista = await listarProdutos({
        data: {
          empresaId: origemId,
          destinoId: empresaId ?? undefined,
          query: busca,
          onlyAvailable: estoque,
          brandFilter: marca !== "__all" ? marca : null,
        },
      });
      setProdutos(lista);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao buscar os produtos.");
    } finally {
      setCarregando(false);
    }
  };

  const alternar = (id: string) =>
    setSelecionados((s) => {
      const novo = new Set(s);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      return novo;
    });

  const margemNum = Number(margem.replace(",", "."));
  const margemValida = Number.isFinite(margemNum) && margemNum >= 0 && margemNum <= 95;
  const precoVenda = (custo: number) => (margemValida ? custo / (1 - margemNum / 100) : custo);
  const selecionaveis = useMemo(() => produtos.filter((p) => !p.already), [produtos]);

  const importar = async () => {
    if (!empresaId) return toast.error("Nenhuma distribuidora em foco.");
    if (!origemId) return toast.error("Escolha a empresa fornecedora.");
    if (!selecionados.size) return toast.error("Selecione ao menos um produto.");
    setBusy(true);
    try {
      const r = await repassar({
        data: {
          empresaAlvoId: empresaId,
          empresaOrigemId: origemId,
          produtoIds: [...selecionados],
          margemPercent: margemValida ? margemNum : 0,
        },
      });
      toast.success(
        r.criados > 0
          ? `${r.criados} produto(s) adicionados à distribuidora.`
          : `Nada foi importado: os ${r.ignorados ?? 0} produto(s) selecionado(s) já estão repassados para esta distribuidora.`,
      );
      setProdutos((prev) => prev.map((p) => (selecionados.has(p.id) ? { ...p, already: true } : p)));
      setSelecionados(new Set());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao repassar os produtos.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Escolha qualquer distribuidora com cadastro no Uvendedor e importe os produtos dela: eles ficam ligados ao
        original, então preço, estoque e imagem se atualizam sozinhos.
      </p>

      {origem && origem.id === empresaId && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
          Você escolheu a empresa em foco: os produtos dela já estão no destino, então nada será duplicado.
        </p>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void buscar();
        }}
        className="grid gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-[220px_1fr_190px_auto]"
      >
        <select
          aria-label="Empresa fornecedora"
          value={origemId}
          onChange={(e) => trocaOrigem(e.target.value)}
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">Escolha a empresa…</option>
          {distribuidoras.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
              {d.id === empresaId ? " (empresa em foco)" : ` — ${d.produtos} produto(s)`}
            </option>
          ))}
        </select>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={termo}
              onChange={(e) => setTermo(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void buscar();
                }
              }}
              placeholder="Descrição, SKU, marca, categoria…"
              className="h-10 pl-9"
            />
          </div>
          <select
            aria-label="Filtrar por marca"
            value={filtroMarca}
            onChange={(e) => {
              const marca = e.target.value;
              setFiltroMarca(marca);
              // Escolher a marca refaz a busca com o filtro aplicado.
              if (buscado) void buscar({ marca });
            }}
            className="h-10 w-36 shrink-0 rounded-md border border-input bg-background px-2 text-sm sm:w-44"
          >
            <option value="__all">Todas as marcas</option>
            {marcas.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" disabled={carregando || !origemId} className="h-10">
          {carregando ? <Loader2 className="h-4 w-4 animate-spin" /> : "Buscar"}
        </Button>
        <label className="flex items-center gap-2 text-sm md:col-span-4">
          <Switch
            checked={apenasComEstoque}
            onCheckedChange={(v) => {
              setApenasComEstoque(v);
              if (buscado) void buscar({ estoque: v });
            }}
          /> Apenas com estoque
        </label>
      </form>

      {buscado && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            {produtos.length} resultado(s)
            {produtos.length === 500 ? " (máx. 500 — refine a busca)" : ""}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setSelecionados(selecionados.size === selecionaveis.length ? new Set() : new Set(selecionaveis.map((p) => p.id)))
            }
          >
            {selecionados.size === selecionaveis.length && selecionaveis.length > 0
              ? "Limpar seleção"
              : `Selecionar tudo (${selecionaveis.length})`}
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {produtos.map((p) => (
          <label
            key={p.id}
            className={
              `flex gap-3 rounded-xl border bg-card p-3 ${selecionados.has(p.id) ? "border-primary" : "border-border"} ` +
              `${p.already ? "opacity-60" : "cursor-pointer"}`
            }
          >
            <Checkbox
              checked={selecionados.has(p.id)}
              disabled={p.already}
              onCheckedChange={() => alternar(p.id)}
              aria-label={`Selecionar ${p.name}`}
            />
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-md bg-muted">
              {p.image_url && <img src={p.image_url} alt={p.name} loading="lazy" className="h-full w-full object-cover" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-sm font-medium">{p.name}</p>
              <p className="text-xs text-muted-foreground">
                SKU {p.sku ?? "-"}
                {p.brand ? ` · ${p.brand}` : ""} · Estoque {p.stock ?? 0}
              </p>
              <p className="mt-1 text-xs">
                Custo {p.price != null ? brl(Number(p.price)) : "-"} →{" "}
                <span className="font-semibold text-primary">
                  {p.price != null ? brl(precoVenda(Number(p.price))) : "-"}
                </span>
              </p>
              {p.already && (
                <Badge variant="secondary" className="mt-1 gap-1">
                  <Link2 className="h-3 w-3" /> Já na sua loja
                </Badge>
              )}
            </div>
          </label>
        ))}
      </div>

      {selecionados.size > 0 && (
        <div className="sticky bottom-0 z-40 rounded-xl border border-border bg-background/95 p-3 backdrop-blur">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3">
            <span className="text-sm font-medium">{selecionados.size} selecionado(s)</span>
            <label className="flex items-center gap-2 text-sm">
              Margem
              <Input
                value={margem}
                onChange={(e) => setMargem(e.target.value)}
                inputMode="decimal"
                className="h-9 w-20"
                aria-label="Margem em %"
              />
              %
            </label>
            {!margemValida && <span className="text-xs text-destructive">Margem entre 0 e 95%</span>}
            <Button className="ml-auto" disabled={busy || !margemValida} onClick={importar}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackagePlus className="h-4 w-4" />} Importar para minha
              empresa
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
