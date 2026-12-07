import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowDownUp,
  BarChart3,
  CalendarRange,
  Loader2,
  Target,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  ConditionRow,
  SegmentedControl,
  filterCardClass,
  filterTriggerClass,
} from "@/components/filter-panel-primitives";
import {
  CHANNEL_LABEL,
  CHANNEL_OPTIONS,
  EMPTY_GERENCIAL_FILTERS,
  EMPTY_MANAGEMENT_DASHBOARD,
  GERENCIAL_PERIODO_OPTIONS,
  PROSPECT_STATUS_LABEL,
  SELLER_TYPE_LABEL,
  fetchManagementDashboard,
  gerencialPeriodBounds,
  type GerencialFilters,
  type GerencialPeriodKey,
  type ManagementDashboard,
  type ManagementRankingRow,
  type Seller,
} from "@/lib/crm-commercial";
import { cn } from "@/lib/utils";

/**
 * Painel gerencial "Desempenho comercial" (ETAPA 6 — §3, §4, §5, §6 e §7).
 *
 * Todos os números vêm da agregação do banco (RPC
 * `crm_management_dashboard`): o front-end apenas apresenta, ordena e
 * filtra a leitura. Os filtros e o período atualizam indicadores,
 * ranking e gráficos de uma só vez.
 *
 * As fórmulas dos indicadores estão documentadas na tela (§5).
 */

const SITUACOES_GERENCIAIS = [
  { value: "todos", label: "Todas as situações" },
  { value: "pendente", label: "Pendentes" },
  { value: "vencido", label: "Vencidos" },
  { value: "concluido", label: "Concluídos" },
  { value: "cancelado", label: "Cancelados" },
];

const ETAPAS_GERENCIAIS = [
  { value: "todos", label: "Todas as etapas" },
  { value: "novo", label: PROSPECT_STATUS_LABEL.novo },
  { value: "primeiro_contato", label: PROSPECT_STATUS_LABEL.primeiro_contato },
  { value: "em_negociacao", label: PROSPECT_STATUS_LABEL.em_negociacao },
  { value: "aguardando_retorno", label: PROSPECT_STATUS_LABEL.aguardando_retorno },
  { value: "convertido", label: PROSPECT_STATUS_LABEL.convertido },
  { value: "perdidas", label: "Perdidas / sem interesse" },
];

const GRAFICO_DIA_CONFIG = {
  atendimentos: { label: "Atendimentos", color: "#0a84ff" },
  prospeccoes: { label: "Prospecções", color: "#059669" },
  conversoes: { label: "Conversões", color: "#7c3aed" },
} satisfies ChartConfig;

const GRAFICO_CANAL_CONFIG = {
  canal: { label: "Atendimentos" },
} satisfies ChartConfig;

const PALETA_CANAL = ["#0a84ff", "#059669", "#f59e0b", "#7c3aed", "#ef4444", "#64748b"];

const GRAFICO_VENCIDOS_CONFIG = {
  concluidos: { label: "Concluídos", color: "#059669" },
  vencidos: { label: "Vencidos", color: "#ef4444" },
} satisfies ChartConfig;

const GRAFICO_PRODUTIVIDADE_CONFIG = {
  atendimentos: { label: "Atendimentos", color: "#0a84ff" },
  followups: { label: "Follow-ups", color: "#059669" },
} satisfies ChartConfig;

type ColunaRanking = keyof Omit<ManagementRankingRow, "user_id" | "nome" | "tipo">;

const COLUNAS_RANKING: { key: ColunaRanking; label: string }[] = [
  { key: "atendimentos_realizados", label: "Atendimentos" },
  { key: "prospeccoes_realizadas", label: "Prospecções" },
  { key: "followups_realizados", label: "Follow-ups" },
  { key: "clientes_convertidos", label: "Convertidos" },
  { key: "oportunidades_perdidas", label: "Perdidas" },
  { key: "compromissos_vencidos", label: "Vencidos" },
  { key: "taxa_conversao", label: "Conversão" },
];

function pct(value: number) {
  return `${Number(value ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
}

export function ManagementDashboardPanel({
  companyId,
  timeZone,
  sellers,
  canManage,
}: {
  companyId: string;
  timeZone: string;
  sellers: Seller[];
  canManage: boolean;
}) {
  const [period, setPeriod] = useState<GerencialPeriodKey>("mes_atual");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [filters, setFilters] = useState<GerencialFilters>(EMPTY_GERENCIAL_FILTERS);
  const [data, setData] = useState<ManagementDashboard>(EMPTY_MANAGEMENT_DASHBOARD);
  const [loading, setLoading] = useState(false);
  const [sortKey, setSortKey] = useState<ColunaRanking>("atendimentos_realizados");
  const [sortAsc, setSortAsc] = useState(false);

  const bounds = useMemo(
    () =>
      gerencialPeriodBounds(timeZone, period, new Date(), {
        start: customStart || null,
        end: customEnd || null,
      }),
    [timeZone, period, customStart, customEnd],
  );

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    try {
      const result = await fetchManagementDashboard({
        companyId,
        start: bounds.start,
        end: bounds.end,
        filters,
      });
      setData(result);
    } catch (err) {
      console.error("[CRM] Erro ao carregar o painel gerencial:", err);
    } finally {
      setLoading(false);
    }
  }, [companyId, bounds.start, bounds.end, filters]);

  useEffect(() => {
    void load();
  }, [load]);

  const ranking = useMemo(() => {
    const rows = [...(data.ranking ?? [])];
    rows.sort((a, b) => {
      const va = a[sortKey];
      const vb = b[sortKey];
      const diff = Number(va) - Number(vb);
      if (diff !== 0) return sortAsc ? diff : -diff;
      return a.nome.localeCompare(b.nome);
    });
    return rows;
  }, [data.ranking, sortKey, sortAsc]);

  function toggleSort(key: ColunaRanking) {
    if (key === sortKey) {
      setSortAsc((prev) => !prev);
      return;
    }
    setSortKey(key);
    setSortAsc(false);
  }

  const kpis = data.kpis;
  const qualidade = data.qualidade;

  const kpiCards = [
    { key: "atendimentos", label: "Atendimentos realizados", value: kpis.total_atendimentos },
    { key: "prospeccoes", label: "Prospecções", value: kpis.total_prospeccoes },
    { key: "convertidos", label: "Clientes convertidos", value: kpis.clientes_convertidos },
    { key: "perdidas", label: "Oportunidades perdidas", value: kpis.oportunidades_perdidas },
    { key: "vencidos", label: "Compromissos vencidos", value: kpis.compromissos_vencidos },
    { key: "fu_concluidos", label: "Follow-ups concluídos", value: kpis.followups_concluidos },
    { key: "fu_pendentes", label: "Follow-ups pendentes", value: kpis.followups_pendentes },
    { key: "taxa", label: "Taxa de conversão", value: pct(kpis.taxa_conversao), suffix: true },
  ];

  const canais = useMemo(
    () =>
      (data.series.atendimentos_por_canal ?? []).map((row) => ({
        canal: CHANNEL_LABEL[row.canal ?? ""] ?? row.canal ?? "Não informado",
        total: row.total,
      })),
    [data.series.atendimentos_por_canal],
  );

  const customizing = period === "personalizado";

  return (
    <div className="space-y-4">
      {/* ---------- §6 — filtros gerenciais ---------- */}
      <div className={`${filterCardClass} space-y-2`}>
        <div className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
          <ConditionRow id="gv-periodo" label="Período">
            <SegmentedControl
              ariaLabel="Período do painel gerencial"
              value={period}
              onChange={(v) => setPeriod(v)}
              options={GERENCIAL_PERIODO_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
            />
          </ConditionRow>

          <ConditionRow id="gv-vendedor" label="Vendedor">
            <Select
              value={filters.vendedor}
              onValueChange={(v) => setFilters((prev) => ({ ...prev, vendedor: v }))}
            >
              <SelectTrigger id="gv-vendedor" className={filterTriggerClass}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os vendedores</SelectItem>
                {sellers.map((s) => (
                  <SelectItem key={s.user_id} value={s.user_id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </ConditionRow>

          <ConditionRow id="gv-tipo" label="Tipo de vendedor">
            <Select
              value={filters.tipoVendedor}
              onValueChange={(v) => setFilters((prev) => ({ ...prev, tipoVendedor: v }))}
            >
              <SelectTrigger id="gv-tipo" className={filterTriggerClass}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos</SelectItem>
                <SelectItem value="interno">{SELLER_TYPE_LABEL.interno}</SelectItem>
                <SelectItem value="externo">{SELLER_TYPE_LABEL.externo}</SelectItem>
              </SelectContent>
            </Select>
          </ConditionRow>

          <ConditionRow id="gv-canal" label="Canal">
            <Select
              value={filters.canal}
              onValueChange={(v) => setFilters((prev) => ({ ...prev, canal: v }))}
            >
              <SelectTrigger id="gv-canal" className={filterTriggerClass}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os canais</SelectItem>
                {CHANNEL_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </ConditionRow>

          <ConditionRow id="gv-situacao" label="Situação dos compromissos">
            <Select
              value={filters.situacao}
              onValueChange={(v) => setFilters((prev) => ({ ...prev, situacao: v }))}
            >
              <SelectTrigger id="gv-situacao" className={filterTriggerClass}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SITUACOES_GERENCIAIS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </ConditionRow>

          <ConditionRow id="gv-etapa" label="Etapa da prospecção">
            <Select
              value={filters.etapa}
              onValueChange={(v) => setFilters((prev) => ({ ...prev, etapa: v }))}
            >
              <SelectTrigger id="gv-etapa" className={filterTriggerClass}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ETAPAS_GERENCIAIS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </ConditionRow>
        </div>

        {customizing ? (
          <div className="flex flex-col gap-2 border-t border-black/[0.06] pt-2 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="text-[11px] font-medium text-[#64748B]" htmlFor="gv-inicio">
                Início
              </label>
              <Input
                id="gv-inicio"
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className={cn(filterTriggerClass, "h-8 justify-start text-[12px] text-slate-800")}
              />
            </div>
            <div className="flex-1">
              <label className="text-[11px] font-medium text-[#64748B]" htmlFor="gv-fim">
                Fim
              </label>
              <Input
                id="gv-fim"
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className={cn(filterTriggerClass, "h-8 justify-start text-[12px] text-slate-800")}
              />
            </div>
            <p className="text-[11px] text-slate-500">
              {customStart && customEnd
                ? "Período personalizado aplicado aos indicadores, ao ranking e aos gráficos."
                : "Informe a data inicial e final para aplicar o período personalizado."}
            </p>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] pt-2">
          <span className="text-[11px] text-slate-500">
            {canManage
              ? "Visão completa da empresa, respeitando empresa, filtros e permissões."
              : "Sua visão está restrita aos seus próprios registros (validado no banco)."}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 text-[11px]"
            onClick={() => {
              setFilters(EMPTY_GERENCIAL_FILTERS);
              setPeriod("mes_atual");
              setCustomStart("");
              setCustomEnd("");
            }}
          >
            Limpar filtros
          </Button>
        </div>
      </div>

      {/* ---------- §3 — indicadores ---------- */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-4">
        {kpiCards.map((card) => (
          <div
            key={card.key}
            className="rounded-xl border border-black/[0.06] bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
          >
            <span className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-emerald-700" />
              <span className="truncate text-[11px] font-medium uppercase tracking-wide text-slate-500">
                {card.label}
              </span>
            </span>
            <span className="mt-1 block text-2xl font-semibold tabular-nums text-slate-900">
              {loading ? "—" : card.value}
            </span>
          </div>
        ))}
      </div>

      {/* ---------- §5 — indicadores de qualidade ---------- */}
      <div className="rounded-xl border border-black/[0.06] bg-white p-3">
        <div className="mb-2 flex items-center gap-2">
          <Target className="h-4 w-4 text-emerald-700" />
          <h3 className="text-sm font-semibold text-slate-900">Indicadores de qualidade</h3>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <p className="text-[11px] uppercase tracking-wide text-slate-500">
              Índice de cumprimento dos retornos
            </p>
            <p className="text-xl font-semibold tabular-nums text-emerald-700">
              {loading ? "—" : pct(qualidade.indice_cumprimento_retornos)}
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wide text-slate-500">Índice de conversão</p>
            <p className="text-xl font-semibold tabular-nums text-emerald-700">
              {loading ? "—" : pct(qualidade.indice_conversao)}
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wide text-slate-500">
              Índice de pendências vencidas
            </p>
            <p className="text-xl font-semibold tabular-nums text-red-600">
              {loading ? "—" : pct(qualidade.indice_pendencias_vencidas)}
            </p>
          </div>
        </div>
        <div className="mt-3 rounded-lg bg-black/[0.02] p-2 text-[11px] leading-relaxed text-slate-600">
          <p className="mb-1 font-medium text-slate-700">Fórmulas utilizadas</p>
          <p>
            <strong>Cumprimento dos retornos</strong> = follow-ups concluídos no prazo ÷ follow-ups
            concluídos no período ({qualidade.base_calculo.followups_concluidos_no_prazo} ÷{" "}
            {qualidade.base_calculo.followups_concluidos}).
          </p>
          <p>
            <strong>Conversão</strong> = clientes convertidos ÷ oportunidades encerradas
            (convertidos + perdidos) ({qualidade.base_calculo.oportunidades_encerradas} na base);
            prospects em andamento não entram no denominador.
          </p>
          <p>
            <strong>Pendências vencidas</strong> = compromissos vencidos ÷ compromissos do período
            ({qualidade.base_calculo.compromissos_vencidos} ÷{" "}
            {qualidade.base_calculo.compromissos_periodo}).
          </p>
          <p>
            Conversões e perdas são atribuídas ao <strong>responsável pela oportunidade</strong> —
            a conversão nunca é creditada a outro vendedor.
          </p>
        </div>
      </div>

      {/* ---------- §4 — ranking por vendedor ---------- */}
      <div className="rounded-xl border border-black/[0.06] bg-white p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-emerald-700" />
            <h3 className="text-sm font-semibold text-slate-900">Ranking por vendedor</h3>
          </div>
          <span className="flex items-center gap-1 text-[11px] text-slate-500">
            <ArrowDownUp className="h-3.5 w-3.5" />
            Ordenar por qualquer indicador
          </span>
        </div>

        {loading ? (
          <p className="flex items-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando ranking...
          </p>
        ) : ranking.length ? (
          <>
            {/* Mobile: cards */}
            <ul className="space-y-2 md:hidden">
              {ranking.map((row) => (
                <li key={row.user_id} className="rounded-xl border border-black/[0.06] bg-white p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-800">{row.nome}</span>
                    <Badge variant="outline" className="text-[10px]">
                      {SELLER_TYPE_LABEL[row.tipo] ?? row.tipo}
                    </Badge>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                    <span className="text-slate-500">Atendimentos</span>
                    <span className="text-right font-medium tabular-nums text-slate-800">
                      {row.atendimentos_realizados}
                    </span>
                    <span className="text-slate-500">Prospecções</span>
                    <span className="text-right font-medium tabular-nums text-slate-800">
                      {row.prospeccoes_realizadas}
                    </span>
                    <span className="text-slate-500">Follow-ups</span>
                    <span className="text-right font-medium tabular-nums text-slate-800">
                      {row.followups_realizados}
                    </span>
                    <span className="text-slate-500">Convertidos</span>
                    <span className="text-right font-medium tabular-nums text-slate-800">
                      {row.clientes_convertidos}
                    </span>
                    <span className="text-slate-500">Perdidas</span>
                    <span className="text-right font-medium tabular-nums text-slate-800">
                      {row.oportunidades_perdidas}
                    </span>
                    <span className="text-slate-500">Vencidos</span>
                    <span className="text-right font-medium tabular-nums text-red-600">
                      {row.compromissos_vencidos}
                    </span>
                    <span className="text-slate-500">Conversão</span>
                    <span className="text-right font-medium tabular-nums text-emerald-700">
                      {pct(row.taxa_conversao)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>

            {/* Desktop: tabela */}
            <div className="hidden overflow-x-auto rounded-xl border border-black/[0.06] md:block">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-black/[0.06] text-[10px] uppercase tracking-wide text-slate-500">
                    <th className="px-3 py-2 font-medium">Vendedor</th>
                    <th className="px-3 py-2 font-medium">Tipo</th>
                    {COLUNAS_RANKING.map((col) => (
                      <th key={col.key} className="px-3 py-2 font-medium">
                        <button
                          type="button"
                          onClick={() => toggleSort(col.key)}
                          className={cn(
                            "inline-flex items-center gap-1 uppercase tracking-wide transition hover:text-emerald-700",
                            sortKey === col.key && "text-emerald-700",
                          )}
                        >
                          {col.label}
                          {sortKey === col.key ? (
                            <ArrowDownUp className="h-3 w-3" />
                          ) : null}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ranking.map((row) => (
                    <tr
                      key={row.user_id}
                      className="border-b border-black/[0.04] transition last:border-b-0 hover:bg-black/[0.02]"
                    >
                      <td className="px-3 py-2 font-medium text-slate-800">{row.nome}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                        {SELLER_TYPE_LABEL[row.tipo] ?? row.tipo}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-slate-800">
                        {row.atendimentos_realizados}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-slate-800">
                        {row.prospeccoes_realizadas}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-slate-800">
                        {row.followups_realizados}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-slate-800">
                        {row.clientes_convertidos}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-slate-800">
                        {row.oportunidades_perdidas}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-red-600">
                        {row.compromissos_vencidos}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-emerald-700">
                        {pct(row.taxa_conversao)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="mt-2 text-[11px] text-slate-500">
              “Atendimentos realizados” conta atendimentos concluídos; “follow-ups realizados”
              conta retornos concluídos; “compromissos vencidos” conta agendamentos e retornos com
              horário ultrapassado e ainda pendentes. Um mesmo atendimento nunca é contabilizado em
              mais de uma categoria.
            </p>
          </>
        ) : (
          <p className="text-xs text-slate-500">
            Nenhum vendedor com movimentação no período selecionado.
          </p>
        )}
      </div>

      {/* ---------- §7 — gráficos gerenciais ---------- */}
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-black/[0.06] bg-white p-3">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Atendimentos por dia</h3>
          {data.series.atendimentos_por_dia?.length ? (
            <ChartContainer config={GRAFICO_DIA_CONFIG} className="aspect-auto h-[220px] w-full">
              <LineChart data={data.series.atendimentos_por_dia} margin={{ left: 4, right: 8, top: 8 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="dia" tickLine={false} axisLine={false} tickMargin={6} />
                <YAxis tickLine={false} axisLine={false} width={28} allowDecimals={false} />
                <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
                <ChartLegend content={<ChartLegendContent />} />
                <Line
                  type="monotone"
                  dataKey="total"
                  name="atendimentos"
                  stroke="var(--color-atendimentos)"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ChartContainer>
          ) : (
            <p className="text-xs text-slate-500">Sem atendimentos no período.</p>
          )}
        </div>

        <div className="rounded-xl border border-black/[0.06] bg-white p-3">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Prospecções por período</h3>
          {data.series.prospeccoes_por_dia?.length ? (
            <ChartContainer config={GRAFICO_DIA_CONFIG} className="aspect-auto h-[220px] w-full">
              <BarChart data={data.series.prospeccoes_por_dia} margin={{ left: 4, right: 8, top: 8 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="dia" tickLine={false} axisLine={false} tickMargin={6} />
                <YAxis tickLine={false} axisLine={false} width={28} allowDecimals={false} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <ChartLegend content={<ChartLegendContent />} />
                <Bar dataKey="total" name="prospeccoes" fill="var(--color-prospeccoes)" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ChartContainer>
          ) : (
            <p className="text-xs text-slate-500">Sem prospecções no período.</p>
          )}
        </div>

        <div className="rounded-xl border border-black/[0.06] bg-white p-3">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Conversões por período</h3>
          {data.series.conversoes_por_dia?.length ? (
            <ChartContainer config={GRAFICO_DIA_CONFIG} className="aspect-auto h-[220px] w-full">
              <BarChart data={data.series.conversoes_por_dia} margin={{ left: 4, right: 8, top: 8 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="dia" tickLine={false} axisLine={false} tickMargin={6} />
                <YAxis tickLine={false} axisLine={false} width={28} allowDecimals={false} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <ChartLegend content={<ChartLegendContent />} />
                <Bar dataKey="total" name="conversoes" fill="var(--color-conversoes)" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ChartContainer>
          ) : (
            <p className="text-xs text-slate-500">Sem conversões no período.</p>
          )}
        </div>

        <div className="rounded-xl border border-black/[0.06] bg-white p-3">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Atendimentos por canal</h3>
          {canais.length ? (
            <ChartContainer config={GRAFICO_CANAL_CONFIG} className="aspect-auto h-[220px] w-full">
              <PieChart>
                <ChartTooltip content={<ChartTooltipContent nameKey="canal" hideLabel />} />
                <ChartLegend content={<ChartLegendContent nameKey="canal" />} />
                <Pie
                  data={canais}
                  dataKey="total"
                  nameKey="canal"
                  innerRadius={45}
                  outerRadius={80}
                  paddingAngle={2}
                >
                  {canais.map((entry, index) => (
                    <Cell key={entry.canal} fill={PALETA_CANAL[index % PALETA_CANAL.length]} />
                  ))}
                </Pie>
              </PieChart>
            </ChartContainer>
          ) : (
            <p className="text-xs text-slate-500">Sem atendimentos no período.</p>
          )}
        </div>

        <div className="rounded-xl border border-black/[0.06] bg-white p-3">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Produtividade por vendedor</h3>
          {data.series.produtividade_por_vendedor?.length ? (
            <ChartContainer
              config={GRAFICO_PRODUTIVIDADE_CONFIG}
              className="aspect-auto h-[220px] w-full"
            >
              <BarChart
                data={data.series.produtividade_por_vendedor}
                margin={{ left: 4, right: 8, top: 8 }}
              >
                <CartesianGrid vertical={false} />
                <XAxis dataKey="nome" tickLine={false} axisLine={false} tickMargin={6} />
                <YAxis tickLine={false} axisLine={false} width={28} allowDecimals={false} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <ChartLegend content={<ChartLegendContent />} />
                <Bar dataKey="atendimentos" fill="var(--color-atendimentos)" radius={[3, 3, 0, 0]} />
                <Bar dataKey="followups" fill="var(--color-followups)" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ChartContainer>
          ) : (
            <p className="text-xs text-slate-500">Sem produtividade no período.</p>
          )}
        </div>

        <div className="rounded-xl border border-black/[0.06] bg-white p-3">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">
            Compromissos vencidos × concluídos
          </h3>
          {data.series.vencidos_versus_concluidos?.length ? (
            <ChartContainer config={GRAFICO_VENCIDOS_CONFIG} className="aspect-auto h-[220px] w-full">
              <BarChart
                data={data.series.vencidos_versus_concluidos}
                margin={{ left: 4, right: 8, top: 8 }}
              >
                <CartesianGrid vertical={false} />
                <XAxis dataKey="dia" tickLine={false} axisLine={false} tickMargin={6} />
                <YAxis tickLine={false} axisLine={false} width={28} allowDecimals={false} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <ChartLegend content={<ChartLegendContent />} />
                <Bar dataKey="concluidos" fill="var(--color-concluidos)" radius={[3, 3, 0, 0]} />
                <Bar dataKey="vencidos" fill="var(--color-vencidos)" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ChartContainer>
          ) : (
            <p className="text-xs text-slate-500">Sem compromissos no período.</p>
          )}
        </div>
      </div>

      <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
        <CalendarRange className="h-3.5 w-3.5" />
        Período aplicado: {new Date(bounds.start).toLocaleString("pt-BR")} até{" "}
        {new Date(bounds.end).toLocaleString("pt-BR")}. Todos os valores são agregados no banco, com
        paginação e filtros aplicados por empresa.
      </p>
    </div>
  );
}
