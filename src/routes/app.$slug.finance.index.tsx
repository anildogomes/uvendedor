import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownToLine, ArrowLeft, ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight, Receipt, Tag, TrendingUp, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { AccessDenied } from "@/components/access-denied";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fetchProductCosts } from "@/lib/product-costs";
import { type FinanceOrder, receivablesByMonth, salesByMonth, summarizeFinance } from "@/lib/finance-report";

export const Route = createFileRoute("/app/$slug/finance/")({
  head: () => ({ meta: [
    { title: "Relatórios financeiros — Uvendedor" },
    { name: "description", content: "Relatórios de vendas fechadas, lucro estimado e recebimentos previstos do CRM Uvendedor." },
    { property: "og:title", content: "Relatórios financeiros — Uvendedor" },
    { property: "og:description", content: "Vendas fechadas, lucro estimado e recebimentos previstos do CRM Uvendedor." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: FinancePage,
});

type Period = "month" | "quarter" | "year" | "all" | "custom";
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const monthLabel = (month: string) => new Date(`${month}-01T12:00:00`).toLocaleDateString("pt-BR", { month: "short", year: "numeric" });
const dateLabel = (date: string) => new Date(date).toLocaleDateString("pt-BR");

function periodDates(period: Period, from: string, to: string) {
  if (period === "all") return { start: null, end: null };
  if (period === "custom") {
    return { start: from ? new Date(`${from}T00:00:00`).toISOString() : null, end: to ? new Date(`${to}T23:59:59.999`).toISOString() : null };
  }
  const now = new Date();
  const start = period === "month"
    ? new Date(now.getFullYear(), now.getMonth(), 1)
    : period === "quarter"
      ? new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1)
      : new Date(now.getFullYear(), 0, 1);
  return { start: start.toISOString(), end: null };
}

async function fetchFinance(companyId: string): Promise<{ orders: FinanceOrder[]; costs: Map<string, number | null> }> {
  const orders: FinanceOrder[] = [];
  // Supabase limits result pages; fetching all pages avoids silently undercounting large catalogs.
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from("quotes")
      .select("id,number,customer_name,origin,created_at,updated_at,total,discount,installments,interval_days,quote_items(product_id,product_name,quantity,price)")
      .eq("company_id", companyId).eq("status", "CONVERTED").is("deleted_at", null)
      .order("created_at", { ascending: false }).order("id", { ascending: true })
      .range(offset, offset + 499);
    if (error) throw error;
    const batch = (data ?? []) as FinanceOrder[];
    orders.push(...batch);
    if (batch.length < 500) break;
  }
  const ids = [...new Set(orders.flatMap((order) => order.quote_items.map((line) => line.product_id).filter((id): id is string => Boolean(id))))];
  const costs = await fetchProductCosts(companyId, ids);
  return { orders, costs };
}

function Stat({ title, value, detail, icon: Icon }: { title: string; value: string; detail: string; icon: typeof Wallet }) {
  return (
    <div className="min-w-0 border-b border-border py-5 sm:py-6">
      <div className="flex items-center gap-2 text-sm text-muted-foreground"><Icon className="h-4 w-4" />{title}</div>
      <p className="mt-2 break-words text-2xl font-semibold text-foreground sm:text-3xl">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

function FinancePage() {
  const { slug } = Route.useParams();
  const { currentMembership, isOwner } = useAuth();
  // "menu" exibe os acessos do Financeiro; "report" abre os relatórios de vendas.
  const [view, setView] = useState<"menu" | "report">("menu");
  if (currentMembership && !isOwner) return <AccessDenied />;
  const rowClass = "group flex min-h-[78px] w-full items-center gap-3.5 bg-white/58 px-4 text-left text-black transition active:bg-[#0a84ff]/[0.09]";
  const iconBase = "grid h-12 w-12 shrink-0 place-items-center rounded-[15px] shadow-sm";
  const chevBox = "grid h-8 w-8 shrink-0 place-items-center rounded-full bg-black/[0.035] text-black/25 transition-transform group-active:translate-x-0.5";
  const titleCls = "min-w-0 flex-1 truncate text-[17px] font-semibold tracking-[-0.025em]";
  const pcCardClass = "group flex items-start gap-3 rounded-xl border border-border/80 bg-card px-4 py-4 text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:border-primary/40 hover:bg-primary/[0.03]";
  return (
    <>
      {view === "menu" && (
        <>
          {/* Celular e tablet: lista de acessos estilo Ajustes */}
          <div className="mx-auto w-full max-w-3xl px-4 pb-10 pt-6 sm:px-6 xl:hidden">
            <h1 className="mb-5 px-1 text-[34px] font-bold leading-[1.08] tracking-[-0.055em] text-black">Financeiro</h1>
            <div className="overflow-hidden rounded-[24px] border border-white/80 bg-white/66 shadow-[0_18px_50px_rgba(0,0,0,0.08)] backdrop-blur-2xl backdrop-saturate-150">
              <button type="button" onClick={() => setView("report")} className={rowClass}>
                <span className={`${iconBase} bg-[#0a84ff]/12 text-[#0064d8]`}><TrendingUp className="h-[22px] w-[22px] stroke-[2.1]" /></span>
                <span className={titleCls}>Relatórios de vendas</span>
                <span className={chevBox}><ChevronRight className="h-[17px] w-[17px]" /></span>
              </button>
              <Link to="/app/$slug/finance/price-lists" params={{ slug }} className={`${rowClass} border-t border-black/[0.055]`}>
                <span className={`${iconBase} bg-[#30d158]/14 text-[#16803b]`}><Tag className="h-[22px] w-[22px] stroke-[2.1]" /></span>
                <span className={titleCls}>Lista de preços</span>
                <span className={chevBox}><ChevronRight className="h-[17px] w-[17px]" /></span>
              </Link>
              <Link to="/app/$slug/finance/payment-rules" params={{ slug }} className={`${rowClass} border-t border-black/[0.055]`}>
                <span className={`${iconBase} bg-[#ff9f0a]/14 text-[#b25f00]`}><Receipt className="h-[22px] w-[22px] stroke-[2.1]" /></span>
                <span className={titleCls}>Regras de pagamento</span>
                <span className={chevBox}><ChevronRight className="h-[17px] w-[17px]" /></span>
              </Link>
            </div>
          </div>

          {/* PC */}
          <div className="mx-auto hidden w-full max-w-5xl px-4 pb-10 pt-5 sm:px-6 xl:block">
              <header className="mb-6 flex items-start gap-3">
                <div className="grid h-11 w-11 shrink-0 place-items-center rounded-[13px] bg-primary/10 text-primary shadow-sm">
                  <Wallet className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h1 className="text-3xl font-semibold leading-tight tracking-[-0.02em]">Financeiro</h1>
                </div>
              </header>
              <div className="grid gap-3 sm:grid-cols-2">
                <button type="button" onClick={() => setView("report")} className={pcCardClass}>
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#0a84ff]/12 text-[#0064d8]"><TrendingUp className="h-5 w-5" /></div>
                  <div className="min-w-0">
                    <p className="font-semibold">Relatórios de vendas</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Pedidos fechados, lucro estimado e recebimentos previstos.</p>
                  </div>
                </button>
                <Link to="/app/$slug/finance/price-lists" params={{ slug }} className={pcCardClass}>
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#30d158]/14 text-[#16803b]"><Tag className="h-5 w-5" /></div>
                  <div className="min-w-0">
                    <p className="font-semibold">Lista de preços</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Crie listas exibidas nas buscas de produtos.</p>
                  </div>
                </Link>
                <Link to="/app/$slug/finance/payment-rules" params={{ slug }} className={pcCardClass}>
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#ff9f0a]/14 text-[#b25f00]"><Receipt className="h-5 w-5" /></div>
                  <div className="min-w-0">
                    <p className="font-semibold">Regras de pagamento</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">Prazos e condições de pagamento dos pedidos.</p>
                  </div>
                </Link>
              </div>
          </div>
        </>
      )}
      {view === "report" && <FinanceReport onBack={() => setView("menu")} />}
    </>
  );
}

function FinanceReport({ onBack }: { onBack: () => void }) {
  const { slug } = Route.useParams();
  const { currentCompanyId, currentMembership, isOwner } = useAuth();
  const [period, setPeriod] = useState<Period>("month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [origin, setOrigin] = useState("all");
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ["finance-report", currentCompanyId],
    queryFn: () => fetchFinance(currentCompanyId ?? ""),
    enabled: Boolean(currentCompanyId && isOwner),
    staleTime: 60_000,
  });
  const filtered = useMemo(() => {
    if (!data) return [];
    const dates = periodDates(period, from, to);
    return data.orders.filter((order) => {
      const created = new Date(order.created_at).getTime();
      return (origin === "all" || order.origin === origin)
        && (!dates.start || created >= new Date(dates.start).getTime())
        && (!dates.end || created <= new Date(dates.end).getTime());
    });
  }, [data, period, from, to, origin]);
  const summary = useMemo(() => summarizeFinance(filtered, data?.costs ?? new Map()), [filtered, data]);
  const trend = useMemo(() => salesByMonth(summary.details), [summary.details]);
  const schedule = useMemo(() => receivablesByMonth(filtered), [filtered]);
  const maxRevenue = Math.max(1, ...trend.map((row) => row.revenue));

  if (currentMembership && !isOwner) return <AccessDenied />;

  const downloadCsv = () => {
    const escape = (value: string | number) => `"${String(value).replace(/^[=+@\-\t\r]/, "'$&").replace(/"/g, '""')}"`;
    const header = ["Pedido", "Emissão", "Cliente", "Origem", "Venda (R$)", "Custo conhecido (R$)", "Lucro estimado (R$)", "Itens sem custo"];
    const lines = summary.details.map(({ order, revenue, cost, profit, missingCostLines }) => [
      order.number ?? "", dateLabel(order.created_at), order.customer_name ?? "", order.origin === "STORE" ? "Loja" : "CRM",
      revenue.toFixed(2).replace(".", ","), cost.toFixed(2).replace(".", ","),
      missingCostLines ? "" : profit.toFixed(2).replace(".", ","), missingCostLines,
    ].map(escape).join(";"));
    const file = new Blob(["\uFEFF", header.map(escape).join(";"), "\n", lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(file);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "relatorio-financeiro.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl overflow-hidden px-4 pb-12 pt-7 sm:px-6 sm:pt-10">
      <div className="mb-5 flex items-center gap-3 xl:hidden">
        <button type="button" onClick={onBack} aria-label="Voltar" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#0a84ff] text-white shadow-[0_6px_16px_rgba(10,132,255,0.38)] ring-4 ring-[#0a84ff]/15 transition active:scale-90">
          <ChevronLeft className="h-6 w-6 stroke-[2.6]" />
        </button>
        <h2 className="text-xl font-semibold">Relatórios de vendas</h2>
      </div>
      <button type="button" onClick={onBack} aria-label="Voltar para Financeiro" className="mb-4 hidden items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground xl:inline-flex">
        <ArrowLeft className="h-4 w-4" /> Financeiro
      </button>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-[13px] bg-primary/10 text-primary shadow-sm">
            <Wallet className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Financeiro</p>
            <h1 className="mt-0.5 text-[1.7rem] font-semibold leading-tight tracking-[-0.02em] text-foreground sm:text-3xl">Relatórios de vendas</h1>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Pedidos fechados da sua empresa, sem recusados, cancelados ou itens na lixeira.</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={downloadCsv} disabled={!summary.details.length || isPending}>
          <ArrowDownToLine className="h-4 w-4" /> Exportar CSV
        </Button>
      </header>

      <div className="mt-7 flex flex-wrap items-end gap-3 border-y border-border py-4">
        <div className="w-44">
          <label className="mb-1 block text-xs font-medium text-muted-foreground">Período da emissão</label>
          <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
            <SelectTrigger aria-label="Período da emissão"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="month">Este mês</SelectItem><SelectItem value="quarter">Este trimestre</SelectItem>
              <SelectItem value="year">Este ano</SelectItem><SelectItem value="all">Todo período</SelectItem>
              <SelectItem value="custom">Personalizado</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {period === "custom" && <>
          <div><label htmlFor="finance-from" className="mb-1 block text-xs font-medium text-muted-foreground">De</label><Input id="finance-from" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></div>
          <div><label htmlFor="finance-to" className="mb-1 block text-xs font-medium text-muted-foreground">Até</label><Input id="finance-to" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></div>
        </>}
        <div className="w-40">
          <label className="mb-1 block text-xs font-medium text-muted-foreground">Origem</label>
          <Select value={origin} onValueChange={setOrigin}>
            <SelectTrigger aria-label="Origem"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todas</SelectItem><SelectItem value="CRM">CRM</SelectItem><SelectItem value="STORE">Loja virtual</SelectItem></SelectContent>
          </Select>
        </div>
      </div>

      {error ? <div role="alert" className="py-12 text-sm text-destructive">Não foi possível carregar os relatórios. <Button variant="outline" size="sm" onClick={() => refetch()}>Tentar novamente</Button></div>
        : isPending ? <div role="status" className="py-16 text-center text-sm text-muted-foreground">Carregando relatórios...</div>
          : <>
            <div className="grid grid-cols-1 gap-x-5 border-b border-border min-[480px]:grid-cols-2 md:grid-cols-4 md:gap-x-8">
              <Stat title="Vendas fechadas" value={brl.format(summary.revenue)} detail={`${filtered.length} pedidos`} icon={ArrowUpRight} />
              <Stat title="Ticket médio" value={brl.format(summary.averageTicket)} detail="Por pedido fechado" icon={Receipt} />
              <Stat title="Custo conhecido" value={brl.format(summary.knownCost)} detail="Pelos custos atuais dos produtos" icon={Wallet} />
              <Stat title="Lucro bruto estimado" value={summary.missingCostLines ? "Incompleto" : brl.format(summary.estimatedProfit)} detail={summary.missingCostLines ? `${summary.missingCostLines} itens sem custo cadastrado` : "Venda menos custo dos produtos"} icon={TrendingUp} />
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Valores por data de emissão, não pela data de fechamento. O lucro usa o custo atual dos produtos e não inclui frete, taxas ou despesas; sem custo em todos os itens, não é exibido como total.</p>
            {summary.missingCostLines > 0 && (
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                Para ver o lucro, cadastre o <strong className="font-medium text-foreground">valor de compra</strong> dos produtos — individualmente no cadastro do produto ou em massa pela{" "}
                <Link to="/app/$slug/produtos/cadastrar" params={{ slug }} className="font-medium text-primary underline underline-offset-2">importação de planilha</Link>{" "}
                (coluna "custo").
              </p>
            )}

            {!filtered.length ? <div className="border-b border-border py-20 text-center"><CalendarDays className="mx-auto mb-3 h-8 w-8 text-muted-foreground" /><p className="font-medium">Nenhum pedido fechado neste período</p><p className="mt-1 text-sm text-muted-foreground">Escolha outro período ou origem para consultar as vendas.</p></div>
              : <>
                <section className="mt-10 grid min-w-0 gap-10 border-b border-border pb-10 lg:grid-cols-2" aria-label="Evolução financeira">
                  <div>
                    <h2 className="text-lg font-semibold">Vendas por mês</h2>
                    <p className="mt-1 text-xs text-muted-foreground">Receita de pedidos emitidos no período</p>
                    <div className="mt-6 space-y-4">{trend.map((row) => <div key={row.month} className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-3 text-xs sm:grid-cols-[5rem_minmax(0,1fr)_auto]">
                      <span className="capitalize text-muted-foreground">{monthLabel(row.month)}</span>
                      <progress className="h-3 w-full overflow-hidden rounded-sm accent-primary" value={row.revenue} max={maxRevenue} aria-label={`Vendas em ${monthLabel(row.month)}`} />
                      <span className="font-medium tabular-nums">{brl.format(row.revenue)}</span>
                    </div>)}</div>
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold">Recebimentos previstos</h2>
                    <p className="mt-1 text-xs text-muted-foreground">Parcelas estimadas conforme os prazos dos pedidos</p>
                    <div className="mt-5 max-h-72 divide-y divide-border overflow-auto">{schedule.map((entry) => <div key={entry.month} className="flex items-center justify-between gap-3 py-3 text-sm">
                      <span className="capitalize text-muted-foreground">{monthLabel(entry.month)} <span className="text-xs">· {entry.count} {entry.count === 1 ? "parcela" : "parcelas"}</span></span>
                      <span className="font-medium tabular-nums">{brl.format(entry.amount)}</span>
                    </div>)}</div>
                    <p className="mt-3 text-xs text-muted-foreground">Previsão, não saldo em caixa. O sistema não registra pagamentos recebidos nem inadimplência.</p>
                  </div>
                </section>
                <section className="mt-10" aria-label="Vendas detalhadas">
                  <div className="flex items-baseline justify-between gap-2"><h2 className="text-lg font-semibold">Vendas detalhadas</h2><span className="text-xs text-muted-foreground">{filtered.length} pedidos</span></div>
                  <div className="mt-4 w-full max-w-full overflow-x-auto border-y border-border">
                    <table className="w-full min-w-[700px] text-left text-sm">
                      <thead className="bg-muted/40 text-xs text-muted-foreground"><tr><th className="px-3 py-3 font-medium">Pedido / Emissão</th><th className="px-3 py-3 font-medium">Cliente</th><th className="px-3 py-3 font-medium">Origem</th><th className="px-3 py-3 text-right font-medium">Venda</th><th className="px-3 py-3 text-right font-medium">Custo conhecido</th><th className="px-3 py-3 text-right font-medium">Lucro estimado</th></tr></thead>
                      <tbody className="divide-y divide-border">{summary.details.map(({ order, revenue, cost, profit, missingCostLines }) => <tr key={order.id}>
                        <td className="px-3 py-3"><span className="font-medium">#{order.number ?? "—"}</span><span className="block text-xs text-muted-foreground">{dateLabel(order.created_at)}</span></td>
                        <td className="max-w-56 truncate px-3 py-3">{order.customer_name || "—"}</td><td className="px-3 py-3 text-muted-foreground">{order.origin === "STORE" ? "Loja" : "CRM"}</td>
                        <td className="px-3 py-3 text-right font-medium tabular-nums">{brl.format(revenue)}</td><td className="px-3 py-3 text-right tabular-nums">{brl.format(cost)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{missingCostLines ? <span title={`${missingCostLines} itens sem custo`}>Incompleto</span> : brl.format(profit)}</td>
                      </tr>)}</tbody>
                    </table>
                  </div>
                </section>
              </>}
          </>}
    </div>
  );
}
