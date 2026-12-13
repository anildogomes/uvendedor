import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Ban,
  CheckCircle2,
  Loader2,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Search,
  Store,
  UserRound,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  listarDistribuidorLojistas,
  type DistribuidorLojistaRow,
  type LojistaVinculoStatus,
} from "@/lib/distribuidor-lojistas";
import {
  decidirSolicitacao,
  listarSolicitacoesUnificadas,
  SOLICITACAO_STATUS_LABEL,
  type SolicitacaoOrigem,
  type SolicitacaoStatus,
  type SolicitacaoUnificadaRow,
} from "@/lib/store-access-unified";
import { cn } from "@/lib/utils";

const STATUS_CLASS: Record<SolicitacaoStatus, string> = {
  pendente: "bg-amber-500/10 text-amber-700",
  aprovado: "bg-emerald-700/10 text-emerald-700",
  bloqueado: "bg-muted text-muted-foreground",
};

/** Rótulo curto da situação, no vocabulário da tela de gestão. */
const STATUS_LABEL: Record<SolicitacaoStatus, string> = {
  pendente: "Pendente",
  aprovado: "Ativo",
  bloqueado: "Sem acesso",
};

type FiltroStatus = "all" | SolicitacaoStatus;

const FILTROS: { value: FiltroStatus; label: string }[] = [
  { value: "pendente", label: "Pendentes" },
  { value: "aprovado", label: "Ativos" },
  { value: "bloqueado", label: "Sem acesso" },
  { value: "all", label: "Todos" },
];

function fmtDateTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function matches(row: SolicitacaoUnificadaRow, busca: string): boolean {
  if (!busca) return true;
  const alvo = busca.toLowerCase();
  return [row.nome_loja, row.razao_social, row.nome_fantasia, row.usuario_nome, row.usuario_email, row.cnpj, row.telefone]
    .filter(Boolean)
    .some((value) => String(value).toLowerCase().includes(alvo));
}

/**
 * Fila ÚNICA de lojistas da aba "Lojistas" do CRM (Personalizar loja).
 *
 * A fila unificada (`loja_listar_solicitacoes_unificadas`) já reúne os
 * pedidos por usuário (`distribuidor_lojistas`) e por CNPJ (`acessos_loja`)
 * em uma lista só, sem repetir o mesmo pedido. Por isso esta tela mostra
 * UM card por lojista, com toda a informação útil em um único bloco:
 * nome da loja, responsável, contato, CNPJ, data do pedido e a decisão.
 *
 * As ações são apenas de gestão de acesso: Autorizar / Recusar (pedido
 * pendente), Pausar acesso (lojista ativo) e Reativar acesso (lojista sem
 * acesso). Não há segunda lista de histórico: ela repetia as mesmas
 * pessoas da fila atual.
 */
export function DistribuidorLojistasTable({ companyId }: { companyId: string }) {
  const [rows, setRows] = useState<SolicitacaoUnificadaRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<FiltroStatus>("pendente");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    // Carrega a fila inteira (sem filtro de situação) para que os contadores
    // das abas e a busca sejam consistentes sem refazer a consulta.
    const result = await listarSolicitacoesUnificadas(supabase, {
      distribuidorId: companyId,
      status: null,
      busca: null,
    });
    if (result.indisponivel) {
      // Migration da fila unificada ainda não aplicada: usa a listagem
      // antiga (somente vínculos por usuário) para não deixar a aba vazia.
      const fallback = await listarDistribuidorLojistas(supabase, {
        distribuidorId: companyId,
        status: null,
        busca: null,
      });
      setRows(
        fallback.rows.map((row: DistribuidorLojistaRow) => ({
          id: row.id,
          origem: "vinculo" as SolicitacaoOrigem,
          usuario_id: row.usuario_id,
          nome_loja: row.nome_loja,
          razao_social: row.razao_social ?? null,
          nome_fantasia: row.nome_fantasia ?? null,
          cnpj: row.cnpj,
          telefone: row.telefone,
          status: row.status,
          status_bruto: row.status,
          criado_em: row.created_at,
          usuario_nome: row.usuario_nome,
          usuario_email: row.usuario_email,
          total_count: row.total_count,
        })),
      );
      setUnavailable(fallback.indisponivel);
      setLoading(false);
      return;
    }
    setRows(result.rows);
    setUnavailable(result.indisponivel);
    setLoading(false);
  }, [companyId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Atualização automática: um pedido novo (loja virtual privada) precisa
  // aparecer na lista sem que o gestor precise recarregar a página.
  // Realtime (postgres_changes) traz o evento na hora; o polling de 20 s é
  // a rede de segurança quando o realtime não está disponível.
  useEffect(() => {
    if (!companyId) return;
    const channel = supabase
      .channel(`distribuidor-lojistas-${companyId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "distribuidor_lojistas",
          filter: `distribuidor_id=eq.${companyId}`,
        },
        () => {
          void load();
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [companyId, load]);

  useEffect(() => {
    if (!companyId) return;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void load();
    }, 20000);
    return () => clearInterval(timer);
  }, [companyId, load]);

  const decide = async (row: SolicitacaoUnificadaRow, status: SolicitacaoStatus) => {
    setActingId(row.id);
    const result = await decidirSolicitacao(supabase, {
      id: row.id,
      origem: row.origem,
      status,
    });
    setActingId(null);
    if (!result.ok) {
      toast.error(result.mensagem ?? "Não foi possível registrar a decisão.");
      return;
    }
    const nome = row.nome_loja || row.usuario_nome || "o lojista";
    toast.success(
      status === "aprovado"
        ? `Acesso autorizado para ${nome}.`
        : row.status === "aprovado"
          ? `Acesso pausado para ${nome}.`
          : `Pedido recusado para ${nome}.`,
    );
    await load();
  };

  const counts = useMemo(() => {
    const base = { pendente: 0, aprovado: 0, bloqueado: 0, all: rows.length };
    for (const row of rows) {
      if (row.status === "pendente") base.pendente += 1;
      else if (row.status === "aprovado") base.aprovado += 1;
      else if (row.status === "bloqueado") base.bloqueado += 1;
    }
    return base;
  }, [rows]);

  const visible = useMemo(
    () =>
      rows.filter(
        (row) =>
          (statusFilter === "all" || row.status === statusFilter) &&
          matches(row, debouncedSearch),
      ),
    [rows, statusFilter, debouncedSearch],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="flex flex-wrap gap-1.5"
          role="tablist"
          aria-label="Filtrar lojistas por situação"
        >
          {FILTROS.map((filtro) => {
            const ativo = statusFilter === filtro.value;
            return (
              <button
                key={filtro.value}
                type="button"
                role="tab"
                aria-selected={ativo}
                onClick={() => setStatusFilter(filtro.value)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition",
                  ativo
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-background text-muted-foreground hover:bg-muted/60",
                )}
              >
                {filtro.label}
                <span className={cn("rounded-full px-1.5 text-[11px] tabular-nums", ativo ? "bg-primary/15" : "bg-muted")}>
                  {counts[filtro.value]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar por loja, responsável, e-mail ou CNPJ"
              aria-label="Buscar lojista"
            />
          </div>
          <Button
            type="button"
            size="icon"
            variant="outline"
            onClick={() => void load()}
            disabled={loading}
            aria-label="Atualizar lista de lojistas"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      {unavailable && (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800">
          A lista de lojistas ainda não está disponível neste ambiente. A estrutura de dados
          (migration) precisa ser aplicada no banco para a aba funcionar.
        </p>
      )}

      {loading && rows.length === 0 ? (
        <div className="flex items-center gap-2 rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando lojistas…
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">
          {debouncedSearch
            ? "Nenhum lojista encontrado para esta busca."
            : statusFilter === "pendente"
              ? "Nenhum pedido de acesso aguardando decisão."
              : statusFilter === "aprovado"
                ? "Nenhum lojista com acesso ativo."
                : statusFilter === "bloqueado"
                  ? "Nenhum lojista sem acesso."
                  : "Nenhum lojista cadastrado."}
        </div>
      ) : (
        <ul className="grid gap-3">
          {visible.map((row) => {
            const titulo = row.nome_loja || row.nome_fantasia || row.usuario_nome || "Lojista sem nome";
            const subtitulo = row.razao_social && row.razao_social !== titulo ? row.razao_social : null;
            return (
              <li key={row.id} className="rounded-xl border bg-card p-4 shadow-sm">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                        <Store className="h-3.5 w-3.5" />
                      </span>
                      <p className="truncate font-medium">{titulo}</p>
                      <span
                        className={cn(
                          "inline-flex rounded-full px-2 py-0.5 text-xs font-medium",
                          STATUS_CLASS[row.status] ?? "bg-muted text-muted-foreground",
                        )}
                      >
                        {STATUS_LABEL[row.status] ?? SOLICITACAO_STATUS_LABEL[row.status] ?? row.status}
                      </span>
                    </div>
                    {subtitulo && (
                      <p className="truncate text-xs text-muted-foreground">{subtitulo}</p>
                    )}
                    <dl className="flex flex-wrap gap-x-5 gap-y-1 pt-1 text-xs text-muted-foreground">
                      {row.usuario_nome && (
                        <div className="flex items-center gap-1.5">
                          <UserRound className="h-3 w-3" />
                          <dd>{row.usuario_nome}</dd>
                        </div>
                      )}
                      {row.usuario_email && <div className="truncate">{row.usuario_email}</div>}
                      {row.telefone && <div>{row.telefone}</div>}
                      {row.cnpj && <div>CNPJ {row.cnpj}</div>}
                      <div>Solicitado em {fmtDateTime(row.criado_em)}</div>
                    </dl>
                  </div>

                  <div className="flex shrink-0 flex-wrap gap-1.5">
                    {row.status === "pendente" ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          disabled={actingId === row.id}
                          onClick={() => void decide(row, "aprovado")}
                        >
                          {actingId === row.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" />
                          )}
                          Autorizar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={actingId === row.id}
                          onClick={() => void decide(row, "bloqueado")}
                        >
                          <Ban className="h-4 w-4" />
                          Recusar
                        </Button>
                      </>
                    ) : null}
                    {row.status === "aprovado" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={actingId === row.id}
                        onClick={() => void decide(row, "bloqueado")}
                      >
                        <PauseCircle className="h-4 w-4" />
                        Pausar acesso
                      </Button>
                    ) : null}
                    {row.status === "bloqueado" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={actingId === row.id}
                        onClick={() => void decide(row, "aprovado")}
                      >
                        <PlayCircle className="h-4 w-4" />
                        Reativar acesso
                      </Button>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
