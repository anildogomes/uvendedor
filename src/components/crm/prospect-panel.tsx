import { Loader2 } from "lucide-react";
import {
  ArrowDownRight,
  CheckCircle2,
  Flame,
  Handshake,
  MessageSquare,
  PhoneCall,
  TrendingUp,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  PROSPECT_ORIGIN_LABEL,
  PROSPECT_STATUS_LABEL,
  SELLER_TYPE_LABEL,
  fmtDate,
  fmtDateTime,
  maskPhone,
  type ProspectIndicators,
  type ProspectOverview,
} from "@/lib/crm-commercial";
import { cn } from "@/lib/utils";

/**
 * Painel de prospecções (ETAPA 5 — §1, §7 e §11).
 *
 * - Os indicadores são contagens reais do banco (respeitando empresa,
 *   vendedor e período) e são clicáveis: cada cartão filtra a listagem.
 * - A listagem é uma tabela profissional com todos os campos exigidos;
 *   no mobile vira cards, sem rolagem horizontal.
 */

function StageBadge({ status }: { status: string | null }) {
  const tone =
    status === "convertido"
      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
      : status === "perdido" || status === "sem_interesse"
        ? "border-red-200 bg-red-50 text-red-700"
        : status === "em_negociacao"
          ? "border-amber-200 bg-amber-50 text-amber-800"
          : "border-black/[0.08] bg-[#F8FAFC] text-slate-700";
  return (
    <Badge variant="outline" className={cn("text-[10px]", tone)}>
      {status ? (PROSPECT_STATUS_LABEL[status] ?? status) : "—"}
    </Badge>
  );
}

function FollowUpBadge({ row }: { row: ProspectOverview }) {
  if (!row.next_contact_at_view) {
    return (
      <Badge variant="outline" className="border-black/[0.08] bg-white text-[10px] text-slate-500">
        Sem próximo contato
      </Badge>
    );
  }
  if (row.follow_up_status === "vencido") {
    return (
      <Badge variant="outline" className="border-red-200 bg-red-50 text-[10px] text-red-700">
        Retorno vencido
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-[10px] text-emerald-800">
      Agendado
    </Badge>
  );
}

export function ProspectPanel({
  rows,
  count,
  loading,
  timeZone,
  indicators,
  indicatorsLoading,
  onOpen,
  onFilterStage,
}: {
  rows: ProspectOverview[];
  count: number;
  loading: boolean;
  timeZone: string;
  indicators: ProspectIndicators;
  indicatorsLoading: boolean;
  onOpen: (row: ProspectOverview) => void;
  onFilterStage: (stage: string) => void;
}) {
  const cards = [
    {
      key: "novo",
      label: "Novos prospects",
      value: indicators.novos,
      icon: Flame,
      tone: "text-[#ff9f0a]",
      stage: "novo",
    },
    {
      key: "primeiro_contato",
      label: "Primeiro contato",
      value: indicators.primeiroContato,
      icon: PhoneCall,
      tone: "text-[#0a84ff]",
      stage: "primeiro_contato",
    },
    {
      key: "em_negociacao",
      label: "Em negociação",
      value: indicators.emNegociacao,
      icon: TrendingUp,
      tone: "text-[#5e5ce6]",
      stage: "em_negociacao",
    },
    {
      key: "aguardando_retorno",
      label: "Aguardando retorno",
      value: indicators.aguardandoRetorno,
      icon: MessageSquare,
      tone: "text-amber-600",
      stage: "aguardando_retorno",
    },
    {
      key: "convertido",
      label: "Convertidos em clientes",
      value: indicators.convertidos,
      icon: CheckCircle2,
      tone: "text-emerald-700",
      stage: "convertido",
    },
    {
      key: "perdidos",
      label: "Perdidos / sem interesse",
      value: indicators.perdidos,
      icon: XCircle,
      tone: "text-red-600",
      stage: "perdidas",
    },
  ];

  return (
    <div className="space-y-4">
      {/* ---------- §1 — Indicadores do funil (clicáveis) ---------- */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => onFilterStage(card.stage)}
              className="rounded-xl border border-black/[0.06] bg-white p-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-emerald-600/40"
            >
              <span className="flex items-center gap-2">
                <Icon className={cn("h-4 w-4", card.tone)} />
                <span className="truncate text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  {card.label}
                </span>
              </span>
              <span className="mt-1 block text-2xl font-semibold tabular-nums text-slate-900">
                {indicatorsLoading ? "—" : card.value}
              </span>
            </button>
          );
        })}
      </div>

      {/* ---------- §11 — Painel do funil ---------- */}
      <div className="rounded-xl border border-black/[0.06] bg-white p-3">
        <div className="mb-2 flex items-center gap-2">
          <Handshake className="h-4 w-4 text-emerald-700" />
          <h3 className="text-sm font-semibold text-slate-900">Painel do funil</h3>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <p className="text-[11px] uppercase tracking-wide text-slate-500">Em andamento</p>
            <p className="text-xl font-semibold tabular-nums text-slate-900">
              {indicatorsLoading ? "—" : indicators.emAndamento}
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wide text-slate-500">Com retorno vencido</p>
            <p className="text-xl font-semibold tabular-nums text-red-600">
              {indicatorsLoading ? "—" : indicators.retornoVencido}
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wide text-slate-500">Taxa de conversão</p>
            <p className="text-xl font-semibold tabular-nums text-emerald-700">
              {indicatorsLoading ? "—" : `${indicators.taxaConversao}%`}
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wide text-slate-500">Oportunidades encerradas</p>
            <p className="text-xl font-semibold tabular-nums text-slate-900">
              {indicatorsLoading ? "—" : indicators.oportunidadesEncerradas}
            </p>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          Taxa de conversão = convertidos ÷ (convertidos + perdidos) no período selecionado.
          Prospects em andamento não entram no denominador.
        </p>
      </div>

      {/* ---------- §7 — Listagem ---------- */}
      <p className="text-xs text-muted-foreground">
        {loading ? "Carregando..." : `${count} prospecção(ões)`}
      </p>

      {loading ? (
        <p className="flex items-center gap-2 rounded-xl border border-black/[0.06] bg-white p-4 text-xs text-slate-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando prospecções...
        </p>
      ) : rows.length ? (
        <>
          {/* Mobile: cards */}
          <ul className="space-y-2 md:hidden">
            {rows.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  onClick={() => onOpen(row)}
                  className="w-full rounded-xl border border-black/[0.06] bg-white px-3 py-2.5 text-left transition hover:border-emerald-600/40"
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium text-slate-800">
                      {row.company_name}
                    </span>
                    <StageBadge status={row.status} />
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-slate-500">
                    {[row.contact_name, maskPhone(row.phone), row.city, row.owner_name]
                      .filter(Boolean)
                      .join(" · ") || "—"}
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-1.5">
                    <FollowUpBadge row={row} />
                    <Badge variant="outline" className="text-[10px]">
                      {row.seller_type_resolved
                        ? (SELLER_TYPE_LABEL[row.seller_type_resolved] ?? row.seller_type_resolved)
                        : "—"}
                    </Badge>
                    <Badge variant="outline" className="text-[10px]">
                      {row.origin ? (PROSPECT_ORIGIN_LABEL[row.origin] ?? row.origin) : "—"}
                    </Badge>
                  </span>
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    Último contato: {fmtDateTime(row.last_contact_at, timeZone)} · Próximo:{" "}
                    {row.next_contact_at_view ? fmtDateTime(row.next_contact_at_view, timeZone) : "—"}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {/* Desktop: tabela profissional */}
          <div className="hidden overflow-x-auto rounded-xl border border-black/[0.06] bg-white md:block">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-black/[0.06] text-[10px] uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2 font-medium">Empresa</th>
                  <th className="px-3 py-2 font-medium">Responsável</th>
                  <th className="px-3 py-2 font-medium">Telefone</th>
                  <th className="px-3 py-2 font-medium">Cidade</th>
                  <th className="px-3 py-2 font-medium">Vendedor</th>
                  <th className="px-3 py-2 font-medium">Tipo</th>
                  <th className="px-3 py-2 font-medium">Origem</th>
                  <th className="px-3 py-2 font-medium">Etapa atual</th>
                  <th className="px-3 py-2 font-medium">Último contato</th>
                  <th className="px-3 py-2 font-medium">Próximo contato</th>
                  <th className="px-3 py-2 font-medium">Follow-up</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => onOpen(row)}
                    className="cursor-pointer border-b border-black/[0.04] transition last:border-b-0 hover:bg-black/[0.02]"
                  >
                    <td className="max-w-[200px] truncate px-3 py-2 font-medium text-slate-800">
                      {row.company_name}
                    </td>
                    <td className="max-w-[160px] truncate px-3 py-2 text-slate-700">
                      {row.contact_name || "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                      {row.phone ? maskPhone(row.phone) : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-700">{row.city || "—"}</td>
                    <td className="max-w-[150px] truncate px-3 py-2 text-slate-700">
                      {row.owner_name || "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                      {row.seller_type_resolved
                        ? (SELLER_TYPE_LABEL[row.seller_type_resolved] ?? row.seller_type_resolved)
                        : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                      {row.origin ? (PROSPECT_ORIGIN_LABEL[row.origin] ?? row.origin) : "—"}
                    </td>
                    <td className="px-3 py-2">
                      <StageBadge status={row.status} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                      {row.last_contact_at ? fmtDate(row.last_contact_at, timeZone) : "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                      {row.next_contact_at_view ? fmtDate(row.next_contact_at_view, timeZone) : "—"}
                    </td>
                    <td className="px-3 py-2">
                      <FollowUpBadge row={row} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="rounded-xl border border-black/[0.06] bg-white p-4 text-xs text-slate-500">
          Nenhuma prospecção encontrada para os filtros selecionados. Use “+ Nova Prospecção” para
          cadastrar.
        </p>
      )}
    </div>
  );
}
