import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  ClipboardList,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  UserRound,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { usePermission, PERMISSIONS } from "@/hooks/use-permission";
import { supabase } from "@/integrations/supabase/client";
import { AccessDenied } from "@/components/access-denied";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DistribuidorLojistasTable } from "@/components/distribuidor-lojistas-table";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/$slug/solicitacoes")({
  head: () => ({
    meta: [
      { title: "Solicitações de acesso — Uvendedor" },
      {
        name: "description",
        content: "Analise e decida os pedidos de acesso dos lojistas à sua loja virtual.",
      },
    ],
  }),
  component: AccessRequestsPage,
});

type LinkStatus = "pending" | "approved" | "rejected" | "blocked";
type DecisionAction = "approve" | "reject" | "block" | "reactivate";

interface AccessRequestRow {
  link_id: string;
  customer_profile_id: string;
  customer_name: string;
  customer_email: string;
  customer_company: string;
  customer_phone: string;
  customer_document: string;
  status: LinkStatus;
  requested_at: string;
  approved_at: string | null;
  rejected_at: string | null;
  blocked_at: string | null;
  decided_at: string | null;
  decision_reason: string | null;
  linked_customer_id: string | null;
  linked_customer_name: string | null;
  attempts: number;
  history_count: number;
  total_count: number;
}

interface HistoryRow {
  id: string;
  previous_status: string | null;
  new_status: string;
  reason: string | null;
  customer_name: string;
  customer_email: string;
  decided_by_name: string | null;
  created_at: string;
}

const PAGE_SIZE = 25;

const STATUS_LABEL: Record<LinkStatus, string> = {
  pending: "Aguardando aprovação",
  approved: "Aprovado",
  rejected: "Rejeitado",
  blocked: "Bloqueado",
};

const STATUS_CLASS: Record<LinkStatus, string> = {
  pending: "bg-amber-500/10 text-amber-700",
  approved: "bg-emerald-700/10 text-emerald-700",
  rejected: "bg-destructive/10 text-destructive",
  blocked: "bg-muted text-muted-foreground",
};

const ACTION_LABEL: Record<DecisionAction, string> = {
  approve: "Aprovar",
  reject: "Rejeitar",
  block: "Bloquear",
  reactivate: "Reativar",
};

/** Ações disponíveis para cada situação do vínculo (o banco revalida tudo). */
function actionsFor(status: LinkStatus): DecisionAction[] {
  switch (status) {
    case "pending":
      return ["approve", "reject", "block"];
    case "rejected":
      return ["approve", "block"];
    case "approved":
      return ["block"];
    case "blocked":
      return ["reactivate"];
    default:
      return [];
  }
}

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

function AccessRequestsPage() {
  const { slug } = useParams({ from: "/app/$slug/solicitacoes" });
  const { currentCompanyId, isOwner, loading: authLoading } = useAuth();
  const { allowed: canManage, ready: permReady } = usePermission(PERMISSIONS.MANAGE_ACCESS_REQUESTS);

  const [rows, setRows] = useState<AccessRequestRow[]>([]);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState<"all" | LinkStatus>("pending");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Diálogo de decisão (justificativa obrigatória em reject/block/reactivate).
  const [dialog, setDialog] = useState<{
    action: DecisionAction;
    row: AccessRequestRow;
  } | null>(null);
  const [reason, setReason] = useState("");
  const [acting, setActing] = useState(false);

  // Histórico do vínculo selecionado.
  const [historyFor, setHistoryFor] = useState<AccessRequestRow | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Aba ativa: "lojistas" (vínculos da distribuidora) ou "pedidos"
  // (fila legada de solicitações de acesso).
  const [tab, setTab] = useState<"lojistas" | "pedidos">("lojistas");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(0);
  }, [statusFilter, debouncedSearch]);

  const load = useCallback(async () => {
    if (!currentCompanyId) return;
    setLoading(true);
    setError(null);
    const { data, error: rpcError } = await supabase.rpc("b2b_list_access_requests", {
      p_company_id: currentCompanyId,
      p_status: statusFilter === "all" ? null : statusFilter,
      p_search: debouncedSearch || null,
      p_limit: PAGE_SIZE,
      p_offset: page * PAGE_SIZE,
    });
    if (rpcError) {
      setError("Não foi possível carregar as solicitações de acesso.");
      setRows([]);
      setLoading(false);
      return;
    }
    const list = (data ?? []) as AccessRequestRow[];
    setRows(list);
    setTotal(Number(list[0]?.total_count ?? list.length));
    setLoading(false);
  }, [currentCompanyId, statusFilter, debouncedSearch, page]);

  useEffect(() => {
    if (!currentCompanyId) return;
    if (tab !== "pedidos") return;
    if (!isOwner && !permReady) return;
    if (!isOwner && !canManage) return;
    void load();
  }, [currentCompanyId, isOwner, canManage, permReady, load, tab]);

  const openHistory = useCallback(async (row: AccessRequestRow) => {
    setHistoryFor(row);
    setHistoryLoading(true);
    const { data, error: rpcError } = await supabase.rpc("b2b_access_request_history", {
      p_link_id: row.link_id,
    });
    if (rpcError) {
      toast.error("Não foi possível carregar o histórico.");
      setHistory([]);
    } else {
      setHistory((data ?? []) as HistoryRow[]);
    }
    setHistoryLoading(false);
  }, []);

  const confirmDecision = useCallback(async () => {
    if (!dialog) return;
    const trimmed = reason.trim();
    const needsReason = dialog.action !== "approve";
    if (needsReason && !trimmed) {
      toast.error("Informe a justificativa.");
      return;
    }
    setActing(true);
    const { error: rpcError } = await supabase.rpc("b2b_update_distributor_access", {
      p_link_id: dialog.row.link_id,
      p_action: dialog.action,
      p_reason: trimmed || null,
    });
    setActing(false);
    if (rpcError) {
      toast.error(rpcError.message);
      return;
    }
    const messages: Record<DecisionAction, string> = {
      approve: "Acesso aprovado! O lojista já pode comprar na sua loja.",
      reject: "Solicitação rejeitada.",
      block: "Acesso bloqueado nesta distribuidora.",
      reactivate: "Lojista reativado — a solicitação voltou para a fila de aprovação.",
    };
    toast.success(messages[dialog.action]);
    setDialog(null);
    setReason("");
    await load();
  }, [dialog, reason, load]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const pendingCount = useMemo(
    () => rows.filter((row) => row.status === "pending").length,
    [rows],
  );

  if (authLoading || !permReady) {
    return <div className="p-6 text-sm text-muted-foreground">Carregando...</div>;
  }

  if (!isOwner && !canManage) {
    return (
      <AccessDenied description="Você não tem permissão para gerenciar as solicitações de acesso da sua loja. Peça ao gestor para liberar a permissão “Gerenciar solicitações de acesso de lojistas” em Usuários → Lista de Permissão." />
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      <Button asChild variant="ghost" size="sm" className="gap-2">
        <Link to="/app/$slug/storefront" params={{ slug }}>
          <ArrowLeft className="h-4 w-4" /> Personalizar loja
        </Link>
      </Button>

      <Tabs value={tab} onValueChange={(value) => setTab(value as "lojistas" | "pedidos")}>
        <TabsList className="grid w-full grid-cols-2 sm:w-auto sm:inline-flex">
          <TabsTrigger value="lojistas">Lojistas / Solicitações de Acesso</TabsTrigger>
          <TabsTrigger value="pedidos">Pedidos de acesso</TabsTrigger>
        </TabsList>

        <TabsContent value="lojistas" className="mt-4">
          {currentCompanyId ? (
            <DistribuidorLojistasTable companyId={currentCompanyId} />
          ) : (
            <p className="text-sm text-muted-foreground">Carregando a empresa…</p>
          )}
        </TabsContent>

        <TabsContent value="pedidos" className="mt-4 space-y-6">
      <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <ClipboardList className="h-6 w-6 text-primary" /> Solicitações de acesso
          </h1>
          <p className="text-sm text-muted-foreground">
            Analise os pedidos de acesso dos lojistas à sua loja virtual. A liberação é sempre
            manual e vale apenas para a sua distribuidora.
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Atualizar
        </Button>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Filtros das solicitações">
        <label className="space-y-1 text-sm font-medium">
          Situação
          <Select
            value={statusFilter}
            onValueChange={(value) => setStatusFilter(value as "all" | LinkStatus)}
          >
            <SelectTrigger aria-label="Filtrar por situação">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas</SelectItem>
              <SelectItem value="pending">Aguardando aprovação</SelectItem>
              <SelectItem value="approved">Aprovadas</SelectItem>
              <SelectItem value="rejected">Rejeitadas</SelectItem>
              <SelectItem value="blocked">Bloqueadas</SelectItem>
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
              placeholder="Nome, e-mail, empresa, documento ou telefone"
            />
          </div>
        </label>
      </div>

      {error && (
        <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      )}

      <section className="rounded-xl border bg-card shadow-sm">
        <div className="flex flex-col gap-2 border-b p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold">Pedidos de acesso</h2>
            <p className="text-xs text-muted-foreground">
              {total} {total === 1 ? "registro" : "registros"} ·{" "}
              {pendingCount} {pendingCount === 1 ? "aguardando" : "aguardando"} aprovação nesta página
            </p>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
          </div>
        ) : rows.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">
            Nenhuma solicitação encontrada para estes filtros.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Lojista</th>
                  <th className="px-4 py-2.5 font-medium">Contato</th>
                  <th className="px-4 py-2.5 font-medium">Solicitado em</th>
                  <th className="px-4 py-2.5 font-medium">Situação</th>
                  <th className="px-4 py-2.5 font-medium">Histórico</th>
                  <th className="px-4 py-2.5 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.link_id} className="border-t align-top transition-colors hover:bg-muted/30">
                    <td className="px-4 py-2.5">
                      <p className="flex items-center gap-1.5 font-medium">
                        <UserRound className="h-3.5 w-3.5 text-muted-foreground" />
                        {row.customer_name || "Lojista sem nome"}
                      </p>
                      {row.customer_company && (
                        <p className="text-xs text-muted-foreground">{row.customer_company}</p>
                      )}
                      {row.customer_document && (
                        <p className="text-xs text-muted-foreground">
                          Doc. {row.customer_document}
                        </p>
                      )}
                      {row.attempts > 1 && (
                        <p className="text-xs text-muted-foreground">
                          {row.attempts}ª solicitação
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="text-xs">{row.customer_email || "—"}</p>
                      {row.customer_phone && (
                        <p className="text-xs text-muted-foreground">{row.customer_phone}</p>
                      )}
                      {row.linked_customer_name && (
                        <p className="text-xs text-muted-foreground">
                          Cadastro: {row.linked_customer_name}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-muted-foreground">
                      {fmtDateTime(row.requested_at)}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={cn(
                          "inline-flex rounded-full px-2 py-0.5 text-xs font-medium",
                          STATUS_CLASS[row.status],
                        )}
                      >
                        {STATUS_LABEL[row.status]}
                      </span>
                      {row.decision_reason && (
                        <p className="mt-1 max-w-[240px] text-xs text-muted-foreground">
                          {row.decision_reason}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => void openHistory(row)}
                      >
                        <History className="h-4 w-4" />
                        {row.history_count}
                      </Button>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {actionsFor(row.status).map((action) => (
                          <Button
                            key={action}
                            type="button"
                            size="sm"
                            variant={
                              action === "approve"
                                ? "default"
                                : action === "reactivate"
                                  ? "outline"
                                  : "ghost"
                            }
                            onClick={() => {
                              setDialog({ action, row });
                              setReason("");
                            }}
                          >
                            {action === "approve" && <CheckCircle2 className="h-4 w-4" />}
                            {action === "reject" && <XCircle className="h-4 w-4" />}
                            {action === "block" && <Ban className="h-4 w-4" />}
                            {action === "reactivate" && <RotateCcw className="h-4 w-4" />}
                            {ACTION_LABEL[action]}
                          </Button>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            Página {page + 1} de {totalPages}
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={page === 0}
              onClick={() => setPage((value) => Math.max(0, value - 1))}
            >
              Anterior
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={page + 1 >= totalPages}
              onClick={() => setPage((value) => value + 1)}
            >
              Próxima
            </Button>
          </div>
        </div>
      )}

        </TabsContent>
      </Tabs>

      {/* Diálogo de decisão — a justificativa é obrigatória em reject/block/reactivate. */}
      <Dialog open={!!dialog} onOpenChange={(open) => { if (!open) setDialog(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {dialog ? ACTION_LABEL[dialog.action] : "Decisão"} —{" "}
              {dialog?.row.customer_name || "lojista"}
            </DialogTitle>
            <DialogDescription>
              {dialog?.action === "approve" &&
                "O lojista passa a ter acesso à sua loja e aos seus preços. A decisão vale apenas para esta distribuidora."}
              {dialog?.action === "reject" &&
                "A solicitação será recusada. O lojista pode solicitar novamente depois — o histórico é preservado."}
              {dialog?.action === "block" &&
                "O acesso do lojista será bloqueado nesta distribuidora. A reativação volta para a fila de aprovação."}
              {dialog?.action === "reactivate" &&
                "O lojista será reativado e voltará para a fila — a aprovação continua sendo manual."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label htmlFor="access-reason">
              Justificativa {dialog?.action !== "approve" && "(obrigatória)"}
            </Label>
            <Textarea
              id="access-reason"
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={
                dialog?.action === "approve"
                  ? "Opcional — registre o motivo da aprovação."
                  : "Explique ao lojista o motivo desta decisão."
              }
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialog(null)}>
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={acting}
              onClick={() => void confirmDecision()}
            >
              {acting && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Histórico do vínculo */}
      <Dialog open={!!historyFor} onOpenChange={(open) => { if (!open) setHistoryFor(null); }}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Histórico do relacionamento</DialogTitle>
            <DialogDescription>
              {historyFor?.customer_name || "Lojista"}
              {historyFor?.customer_email ? ` — ${historyFor.customer_email}` : ""}
            </DialogDescription>
          </DialogHeader>

          {historyLoading ? (
            <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando histórico…
            </div>
          ) : history.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">Sem registros de histórico.</p>
          ) : (
            <ul className="divide-y">
              {history.map((item) => (
                <li key={item.id} className="flex flex-col gap-1 py-2.5 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {item.previous_status ? `${item.previous_status} → ` : ""}
                      {item.new_status}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {fmtDateTime(item.created_at)}
                    </span>
                    {item.decided_by_name && (
                      <span className="text-xs text-muted-foreground">
                        por {item.decided_by_name}
                      </span>
                    )}
                  </div>
                  {item.reason && (
                    <p className="text-xs text-muted-foreground">Motivo: {item.reason}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
