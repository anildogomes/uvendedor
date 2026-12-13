import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Ban, Loader2, RefreshCw, Search, Store, UserRound } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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

/**
 * Tabela "Lojistas / Solicitações de Acesso" do CRM da distribuidora.
 *
 * Esta é a ÚNICA fila de solicitações do CRM: a RPC
 * `loja_listar_solicitacoes_unificadas` junta os vínculos por usuário
 * (`distribuidor_lojistas`) e os pedidos por CNPJ (`acessos_loja`) em uma
 * lista só, sem repetir o que é o mesmo pedido. Permite filtrar por status
 * e aprovar/bloquear em um clique — a decisão é gravada no BACKEND
 * (RPC `loja_decidir_solicitacao`), que valida a permissão de quem está
 * mirando e propaga a decisão para as duas tabelas.
 *
 * Se a migration da fila unificada ainda não estiver aplicada no banco,
 * a tabela cai para a listagem antiga (só `distribuidor_lojistas`).
 */
export function DistribuidorLojistasTable({ companyId }: { companyId: string }) {
  const [rows, setRows] = useState<SolicitacaoUnificadaRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<"all" | SolicitacaoStatus>("pendente");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    const result = await listarSolicitacoesUnificadas(supabase, {
      distribuidorId: companyId,
      status: statusFilter === "all" ? null : statusFilter,
      busca: debouncedSearch || null,
    });
    if (result.indisponivel) {
      // Migration da fila unificada ainda não aplicada: usa a listagem
      // antiga (somente vínculos por usuário) para não deixar a aba vazia.
      const fallback = await listarDistribuidorLojistas(supabase, {
        distribuidorId: companyId,
        status: statusFilter === "all" ? null : (statusFilter as LojistaVinculoStatus),
        busca: debouncedSearch || null,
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
  }, [companyId, statusFilter, debouncedSearch]);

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
    toast.success(
      status === "aprovado"
        ? `Acesso aprovado para ${row.nome_loja || row.usuario_nome || "o lojista"}.`
        : `Acesso bloqueado para ${row.nome_loja || row.usuario_nome || "o lojista"}.`,
    );
    await load();
  };

  const pendingCount = useMemo(() => rows.filter((row) => row.status === "pendente").length, [rows]);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="space-y-1 text-sm font-medium">
          Situação
          <Select
            value={statusFilter}
            onValueChange={(value) => setStatusFilter(value as "all" | SolicitacaoStatus)}
          >
            <SelectTrigger aria-label="Filtrar lojistas por situação">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              <SelectItem value="pendente">Aguardando aprovação</SelectItem>
              <SelectItem value="aprovado">Aprovados</SelectItem>
              <SelectItem value="bloqueado">Bloqueados</SelectItem>
            </SelectContent>
          </Select>
        </label>

        <label className="space-y-1 text-sm font-medium lg:col-span-2">
          Buscar lojista
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Nome da loja, responsável, e-mail ou CNPJ"
            />
          </div>
        </label>
      </div>

      {unavailable && (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800">
          A lista de lojistas ainda não está disponível neste ambiente. A estrutura de dados
          (migration) precisa ser aplicada no banco para a aba funcionar.
        </p>
      )}

      <section className="rounded-xl border bg-card shadow-sm">
        <div className="flex flex-col gap-2 border-b p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold">Lojistas / Solicitações de acesso</h2>
            <p className="text-xs text-muted-foreground">
              {rows.length} {rows.length === 1 ? "lojista" : "lojistas"} ·{" "}
              {pendingCount} {pendingCount === 1 ? "aguardando" : "aguardando"} aprovação
            </p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Atualizar
          </Button>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
          </div>
        ) : rows.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">
            Nenhum lojista encontrado para estes filtros.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Loja</th>
                  <th className="px-4 py-2.5 font-medium">Contato</th>
                  <th className="px-4 py-2.5 font-medium">CNPJ</th>
                  <th className="px-4 py-2.5 font-medium">Solicitado em</th>
                  <th className="px-4 py-2.5 font-medium">Situação</th>
                  <th className="px-4 py-2.5 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-t align-top transition-colors hover:bg-muted/30">
                    <td className="px-4 py-2.5">
                      <p className="flex items-center gap-1.5 font-medium">
                        <Store className="h-3.5 w-3.5 text-muted-foreground" />
                        {row.nome_loja || "Loja sem nome"}
                      </p>
                      {row.razao_social && row.razao_social !== row.nome_loja && (
                        <p className="text-xs text-muted-foreground">{row.razao_social}</p>
                      )}
                      {row.usuario_nome && (
                        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <UserRound className="h-3 w-3" />
                          {row.usuario_nome}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      <p>{row.usuario_email || "—"}</p>
                      {row.telefone && <p className="text-muted-foreground">{row.telefone}</p>}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-muted-foreground">{row.cnpj || "—"}</td>
                    <td className="px-4 py-2.5 text-xs text-muted-foreground">
                      {fmtDateTime(row.criado_em)}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={cn(
                          "inline-flex rounded-full px-2 py-0.5 text-xs font-medium",
                          STATUS_CLASS[row.status] ?? "bg-muted text-muted-foreground",
                        )}
                      >
                        {SOLICITACAO_STATUS_LABEL[row.status] ?? row.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {row.status !== "aprovado" ? (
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
                            Aprovar
                          </Button>
                        ) : null}
                        {row.status !== "bloqueado" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={actingId === row.id}
                            onClick={() => void decide(row, "bloqueado")}
                          >
                            <Ban className="h-4 w-4" />
                            Bloquear
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
