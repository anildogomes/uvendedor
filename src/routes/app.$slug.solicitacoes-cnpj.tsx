import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  ClipboardList,
  Loader2,
  Mail,
  MessageCircle,
  Phone,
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  decideStoreAccessRequest,
  fetchStoreAccessRequests,
  formatCnpjMask,
  formatPhone,
  STORE_ACCESS_STATUS_LABEL,
  whatsappLink,
  type StoreAccessRequest,
  type StoreAccessRequestFilter,
  type StoreAccessRequestStatus,
} from "@/lib/store-access-requests";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/$slug/solicitacoes-cnpj")({
  head: () => ({
    meta: [
      { title: "Solicitações de acesso — Uvendedor" },
      {
        name: "description",
        content: "Analise as solicitações de acesso por CNPJ à sua loja virtual.",
      },
    ],
  }),
  component: StoreAccessRequestsPage,
});

/** Filtros de situação, na ordem em que aparecem para o gestor. */
const FILTERS: Array<{ value: StoreAccessRequestFilter; label: string }> = [
  { value: "pendente", label: "Pendentes" },
  { value: "aprovado", label: "Aprovados" },
  { value: "recusado", label: "Recusados" },
  { value: "bloqueado", label: "Bloqueados" },
  { value: "todas", label: "Todas" },
];

const STATUS_CLASS: Record<StoreAccessRequestStatus, string> = {
  pendente: "bg-amber-500/10 text-amber-700",
  aprovado: "bg-emerald-700/10 text-emerald-700",
  recusado: "bg-destructive/10 text-destructive",
  bloqueado: "bg-muted text-muted-foreground",
};

/** Ações disponíveis para cada situação. */
function actionsFor(status: StoreAccessRequestStatus): StoreAccessRequestStatus[] {
  switch (status) {
    case "pendente":
      return ["aprovado", "recusado", "bloqueado"];
    case "aprovado":
      return ["bloqueado"];
    case "recusado":
    case "bloqueado":
      return ["pendente"];
    default:
      return [];
  }
}

const ACTION_LABEL: Record<StoreAccessRequestStatus, string> = {
  pendente: "Reativar",
  aprovado: "Aprovar",
  recusado: "Recusar",
  bloqueado: "Bloquear",
};

function fmtDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function fmtDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function StoreAccessRequestsPage() {
  const { slug } = useParams({ from: "/app/$slug/solicitacoes-cnpj" });
  const { currentCompanyId, isOwner, loading: authLoading } = useAuth();
  const { allowed: canManage, ready: permReady } = usePermission(PERMISSIONS.MANAGE_ACCESS_REQUESTS);

  const [rows, setRows] = useState<StoreAccessRequest[]>([]);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState<StoreAccessRequestFilter>("pendente");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    if (!currentCompanyId) return;
    setLoading(true);
    setError(null);
    const result = await fetchStoreAccessRequests(supabase, {
      companyId: currentCompanyId,
      status: statusFilter,
      search: debouncedSearch,
      limit: 100,
    });
    setRows(result.rows);
    setTotal(result.total);
    setError(result.error);
    setLoading(false);
  }, [currentCompanyId, statusFilter, debouncedSearch]);

  useEffect(() => {
    if (!currentCompanyId) return;
    if (!isOwner && !permReady) return;
    if (!isOwner && !canManage) return;
    void load();
  }, [currentCompanyId, isOwner, canManage, permReady, load]);

  const decide = useCallback(
    async (row: StoreAccessRequest, status: StoreAccessRequestStatus) => {
      setActingId(row.id);
      const result = await decideStoreAccessRequest(supabase, { id: row.id, status });
      setActingId(null);
      if (!result.ok) {
        toast.error(result.mensagem);
        return;
      }
      toast.success(result.mensagem);
      await load();
    },
    [load],
  );

  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const row of rows) {
      map[row.status] = (map[row.status] ?? 0) + 1;
    }
    return map;
  }, [rows]);

  if (authLoading || !permReady) {
    return <div className="p-6 text-sm text-muted-foreground">Carregando...</div>;
  }

  if (!isOwner && !canManage) {
    return (
      <AccessDenied description="Você não tem permissão para gerenciar as solicitações de acesso da sua loja. Peça ao gestor para liberar a permissão “Gerenciar solicitações de acesso de lojistas” em Usuários → Lista de Permissão." />
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 md:space-y-6 md:p-6">
      <Button asChild variant="ghost" size="sm" className="gap-2">
        <Link to="/app/$slug/storefront" params={{ slug }}>
          <ArrowLeft className="h-4 w-4" /> Personalizar loja
        </Link>
      </Button>

      <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight sm:text-2xl">
            <ClipboardList className="h-5 w-5 text-primary sm:h-6 sm:w-6" /> Solicitações de acesso
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Pedidos de acesso aos preços da sua loja virtual, feitos por CNPJ. A liberação é sempre
            manual e vale apenas para a sua distribuidora.
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Atualizar
        </Button>
      </header>

      {/* Filtros de situação (rolagem horizontal no mobile). */}
      <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
        <div className="flex w-max min-w-full gap-2">
          {FILTERS.map((filter) => {
            const active = statusFilter === filter.value;
            const count = filter.value === "todas" ? total : counts[filter.value];
            return (
              <button
                key={filter.value}
                type="button"
                onClick={() => setStatusFilter(filter.value)}
                aria-pressed={active}
                className={cn(
                  "shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium transition",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground",
                )}
              >
                {filter.label}
                {typeof count === "number" && count > 0 ? ` (${count})` : ""}
              </button>
            );
          })}
        </div>
      </div>

      {/* Busca por CNPJ, razão social ou contato. */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-9"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Buscar por CNPJ, razão social ou nome do contato"
          aria-label="Buscar solicitação por CNPJ ou nome"
        />
      </div>

      {error && (
        <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {loading ? (
        <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando solicitações...
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border bg-card p-8 text-center shadow-sm">
          <p className="text-sm text-muted-foreground">
            Nenhuma solicitação encontrada para estes filtros.
          </p>
        </div>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            {total} {total === 1 ? "solicitação" : "solicitações"}
          </p>
          {/* Grade de cards (mobile-first). */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map((row) => (
              <article
                key={row.id}
                className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-sm font-semibold tracking-tight">
                      {formatCnpjMask(row.cnpj)}
                    </p>
                    <p className="truncate text-sm text-muted-foreground">
                      {row.razao_social?.trim() || "Razão social não informada"}
                    </p>
                  </div>
                  <Badge
                    className={cn("shrink-0", STATUS_CLASS[row.status])}
                    variant="secondary"
                  >
                    {STORE_ACCESS_STATUS_LABEL[row.status]}
                  </Badge>
                </div>

                <dl className="space-y-1.5 text-sm">
                  <div className="flex items-start gap-2">
                    <dt className="sr-only">Contato</dt>
                    <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    <dd className="min-w-0 truncate">{row.nome_contato}</dd>
                  </div>
                  <div className="flex items-start gap-2">
                    <dt className="sr-only">E-mail</dt>
                    <Mail className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    <dd className="min-w-0 truncate">
                      <a
                        href={`mailto:${row.email}`}
                        className="hover:underline"
                      >
                        {row.email}
                      </a>
                    </dd>
                  </div>
                  <div className="flex items-start gap-2">
                    <dt className="sr-only">Telefone</dt>
                    <Phone className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    <dd className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="truncate">{formatPhone(row.telefone) || "—"}</span>
                      {whatsappLink(row.telefone) && (
                        <a
                          href={whatsappLink(row.telefone)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                        >
                          <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                        </a>
                      )}
                    </dd>
                  </div>
                </dl>

                <p className="text-xs text-muted-foreground">
                  Solicitada em {fmtDateTime(row.criado_em)}
                  {row.analisado_em ? ` · analisada em ${fmtDate(row.analisado_em)}` : ""}
                </p>

                <div className="mt-auto flex flex-wrap gap-2">
                  {actionsFor(row.status).map((action) => (
                    <Button
                      key={action}
                      type="button"
                      size="sm"
                      variant={
                        action === "aprovado"
                          ? "default"
                          : action === "pendente"
                            ? "outline"
                            : "ghost"
                      }
                      disabled={actingId === row.id}
                      onClick={() => void decide(row, action)}
                    >
                      {actingId === row.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : action === "aprovado" ? (
                        <CheckCircle2 className="h-4 w-4" />
                      ) : action === "recusado" ? (
                        <XCircle className="h-4 w-4" />
                      ) : action === "bloqueado" ? (
                        <Ban className="h-4 w-4" />
                      ) : (
                        <RotateCcw className="h-4 w-4" />
                      )}
                      {ACTION_LABEL[action]}
                    </Button>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
