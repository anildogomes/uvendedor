import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Loader2, PackagePlus, Search, Link2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { AccessDenied } from "@/components/access-denied";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { importResaleProducts, listResaleCompanies, listResaleBrands, searchResaleProducts } from "@/lib/resale.functions";

export const Route = createFileRoute("/app/$slug/produtos/revenda")({
  head: () => ({ meta: [{ title: "Revender produtos — Uvendedor" }] }),
  component: RevendaPage,
});

type Company = { id: string; name: string; slug: string };
type Row = {
  id: string; name: string; sku: string; brand: string | null; category: string | null;
  price: number; stock: number | null; image_url: string | null; already: boolean;
};

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function RevendaPage() {
  const { slug } = useParams({ from: "/app/$slug/produtos/revenda" });
  const { profile, currentCompanyId, loading } = useAuth();
  const listCompanies = useServerFn(listResaleCompanies);
  const search = useServerFn(searchResaleProducts);
  const doImport = useServerFn(importResaleProducts);

  const [companies, setCompanies] = useState<Company[]>([]);
  const [brands, setBrands] = useState<string[]>([]);
  const [brandFilter, setBrandFilter] = useState("__all");
  const [source, setSource] = useState("");
  const [query, setQuery] = useState("");
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [margin, setMargin] = useState("30");
  const [importing, setImporting] = useState(false);

  const isAdmin = profile?.role === "admin";

  useEffect(() => {
    if (!isAdmin || !currentCompanyId) return;
    listCompanies({ data: { excludeCompanyId: currentCompanyId } })
      .then(setCompanies)
      .catch((e: Error) => toast.error(e.message));
  }, [isAdmin, currentCompanyId, listCompanies]);

  const listBrands = (companyId: string) => {
    listResaleBrands({ data: { sourceCompanyId: companyId } })
      .then(setBrands)
      .catch((e: Error) => toast.error(e.message));
  };

  const marginNum = Number(margin.replace(",", "."));
  const marginValid = Number.isFinite(marginNum) && marginNum >= 0 && marginNum <= 95;
  const salePrice = (cost: number) => (marginValid ? cost / (1 - marginNum / 100) : cost);
  const selectable = useMemo(() => rows.filter((r) => !r.already), [rows]);

  async function runSearch(e?: React.FormEvent) {
    e?.preventDefault();
    if (!source || !currentCompanyId) return toast.error("Escolha a empresa fornecedora.");
    setSearching(true);
    setSelected(new Set());
    try {
      setRows(await search({ data: { sourceCompanyId: source, targetCompanyId: currentCompanyId, query, onlyAvailable, brandFilter: brandFilter !== "__all" ? brandFilter : null } }));
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSearching(false);
    }
  }

  async function runImport() {
    if (!currentCompanyId || !marginValid || selected.size === 0) return;
    setImporting(true);
    try {
      const r = await doImport({
        data: { sourceCompanyId: source, targetCompanyId: currentCompanyId, productIds: [...selected], marginPercent: marginNum },
      });
      toast.success(`${r.imported} produto(s) adicionados à sua loja.`);
      setRows((prev) => prev.map((p) => (selected.has(p.id) ? { ...p, already: true } : p)));
      setSelected(new Set());
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setImporting(false);
    }
  }

  const toggle = (id: string) =>
    setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  if (loading) return <div className="p-8 text-sm text-muted-foreground">Carregando...</div>;
  if (!isAdmin) return <AccessDenied description="Apenas o administrador do sistema pode revender produtos de outras empresas." />;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 pb-32 sm:px-6">
      <Link to="/app/$slug/produtos" params={{ slug }} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Produtos
      </Link>
      <h1 className="text-xl font-semibold">Revender produtos</h1>
      <p className="mb-5 text-sm text-muted-foreground">
        Importe produtos de outra empresa com imagem e preço. Eles ficam ligados ao original: preço, estoque e imagem se atualizam sozinhos.
      </p>

      <form onSubmit={runSearch} className="grid gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-[220px_1fr_190px_auto]">
        <select
          aria-label="Empresa fornecedora"
          value={source}
          onChange={(e) => { setSource(e.target.value); setRows([]); setSelected(new Set()); setBrands([]); setBrandFilter("__all"); listBrands(e.target.value); }}
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">Escolha a empresa…</option>
          {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nome, SKU, marca, categoria…" className="h-10 pl-9" />
          </div>
          <select
            aria-label="Filtrar por marca"
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className="h-10 w-36 shrink-0 rounded-md border border-input bg-background px-2 text-sm sm:w-44"
          >
            <option value="__all">Todas as marcas</option>
            {brands.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </div>
        <Button type="submit" disabled={searching || !source} className="h-10">
          {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : "Buscar"}
        </Button>
        <label className="flex items-center gap-2 text-sm md:col-span-4">
          <Switch checked={onlyAvailable} onCheckedChange={setOnlyAvailable} /> Apenas com estoque
        </label>
      </form>

      {rows.length > 0 && (
        <div className="mt-4 flex items-center justify-between text-sm">
          <span className="text-muted-foreground">{rows.length} resultado(s){rows.length === 500 ? " (máx. 500 — refine a busca)" : ""}</span>
          <Button variant="outline" size="sm" onClick={() =>
            setSelected(selected.size === selectable.length ? new Set() : new Set(selectable.map((r) => r.id)))}>
            {selected.size === selectable.length && selectable.length > 0 ? "Limpar seleção" : `Selecionar tudo (${selectable.length})`}
          </Button>
        </div>
      )}

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((r) => (
          <label key={r.id} className={`flex gap-3 rounded-xl border bg-card p-3 ${selected.has(r.id) ? "border-primary" : "border-border"} ${r.already ? "opacity-60" : "cursor-pointer"}`}>
            <Checkbox checked={selected.has(r.id)} disabled={r.already} onCheckedChange={() => toggle(r.id)} aria-label={`Selecionar ${r.name}`} />
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-md bg-muted">
              {r.image_url && <img src={r.image_url} alt={r.name} loading="lazy" className="h-full w-full object-cover" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-sm font-medium">{r.name}</p>
              <p className="text-xs text-muted-foreground">SKU {r.sku}{r.brand ? ` · ${r.brand}` : ""} · Estoque {r.stock ?? 0}</p>
              <p className="mt-1 text-xs">Custo {brl(Number(r.price))} → <span className="font-semibold text-primary">{brl(salePrice(Number(r.price)))}</span></p>
              {r.already && <Badge variant="secondary" className="mt-1 gap-1"><Link2 className="h-3 w-3" />Já na sua loja</Badge>}
            </div>
          </label>
        ))}
      </div>

      {selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 p-3 backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3">
            <span className="text-sm font-medium">{selected.size} selecionado(s)</span>
            <label className="flex items-center gap-2 text-sm">
              Margem
              <Input value={margin} onChange={(e) => setMargin(e.target.value)} inputMode="decimal" className="h-9 w-20" aria-label="Margem em %" />%
            </label>
            {!marginValid && <span className="text-xs text-destructive">Margem entre 0 e 95%</span>}
            <Button className="ml-auto" disabled={importing || !marginValid} onClick={runImport}>
              {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackagePlus className="h-4 w-4" />} Importar para minha empresa
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
