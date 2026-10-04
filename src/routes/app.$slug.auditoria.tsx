import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowLeft, ImageIcon, PlusCircle, Pencil, Trash2, Loader2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { AccessDenied } from "@/components/access-denied";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/app/$slug/auditoria")({
  head: () => ({
    meta: [
      { title: "Auditoria de usuários — Uvendedor" },
      { name: "description", content: "Acompanhe o que cada usuário fez no sistema: imagens enviadas, cadastros, edições e exclusões." },
      { property: "og:title", content: "Auditoria de usuários — Uvendedor" },
      { property: "og:description", content: "Acompanhe as imagens enviadas e as ações dos usuários no CRM." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuditPage,
});

type Period = "today" | "yesterday" | "7d" | "30d" | "90d";
const PERIODS: Record<Period, string> = {
  today: "Hoje", yesterday: "Ontem", "7d": "7 dias", "30d": "30 dias", "90d": "90 dias",
};

interface SummaryRow {
  user_id: string; user_name: string; images: number; creates: number;
  updates: number; deletes: number; total: number; last_at: string;
}
interface FeedRow {
  id: string; user_id: string; user_name: string; action: string;
  entity_type: string | null; entity_name: string | null; created_at: string;
}

function range(p: Period): { from: Date; to: Date } {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const to = new Date(Date.now() + 60_000);
  if (p === "today") return { from: start, to };
  if (p === "yesterday") return { from: new Date(start.getTime() - 86_400_000), to: start };
  const days = p === "7d" ? 7 : p === "30d" ? 30 : 90;
  return { from: new Date(start.getTime() - (days - 1) * 86_400_000), to };
}

const ACTION_LABEL: Record<string, string> = {
  "product.image.upload": "enviou imagem",
  INSERT: "cadastrou", UPDATE: "editou", DELETE: "excluiu",
  "order.submit": "enviou pedido", "product.demand.create": "registrou demanda",
};
const ENTITY_LABEL: Record<string, string> = {
  products: "produto", product: "produto", customers: "cliente", quotes: "pedido/orçamento",
  orders: "pedido", product_demands: "demanda",
};

function AuditPage() {
  const { isOwner, currentCompanyId } = useAuth();
  const { slug } = useParams({ from: "/app/$slug/auditoria" });
  const [period, setPeriod] = useState<Period>("today");
  const [userFilter, setUserFilter] = useState<string | null>(null);
  const [onlyImages, setOnlyImages] = useState(false);
  const [summary, setSummary] = useState<SummaryRow[]>([]);
  const [feed, setFeed] = useState<FeedRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!currentCompanyId || !isOwner) return;
    const { from, to } = range(period);
    let alive = true;
    setLoading(true);
    Promise.all([
      supabase.rpc("company_activity_summary" as never, { _company: currentCompanyId, _from: from.toISOString(), _to: to.toISOString() } as never),
      supabase.rpc("company_activity_feed" as never, {
        _company: currentCompanyId, _from: from.toISOString(), _to: to.toISOString(),
        _user: userFilter, _only_images: onlyImages, _limit: 300,
      } as never),
    ]).then(([s, f]) => {
      if (!alive) return;
      const err = (s as { error: { message: string } | null }).error ?? (f as { error: { message: string } | null }).error;
      setError(err ? "Não foi possível carregar a auditoria." : null);
      const rows = ((s as { data: SummaryRow[] | null }).data ?? []).map((r) => ({
        ...r, images: Number(r.images), creates: Number(r.creates), updates: Number(r.updates),
        deletes: Number(r.deletes), total: Number(r.total),
      }));
      setSummary(rows.sort((a, b) => b.images - a.images || b.total - a.total));
      setFeed((f as { data: FeedRow[] | null }).data ?? []);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [currentCompanyId, isOwner, period, userFilter, onlyImages]);

  const totals = useMemo(() => summary.reduce(
    (acc, r) => ({ images: acc.images + r.images, creates: acc.creates + r.creates, updates: acc.updates + r.updates, deletes: acc.deletes + r.deletes }),
    { images: 0, creates: 0, updates: 0, deletes: 0 },
  ), [summary]);

  if (!isOwner) return <AccessDenied description="Apenas o gestor pode ver a auditoria de usuários." />;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      <Button asChild variant="ghost" size="sm" className="gap-2">
        <Link to="/app/$slug/team" params={{ slug }}><ArrowLeft className="h-4 w-4" /> Usuários</Link>
      </Button>
      <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Activity className="h-6 w-6 text-primary" /> Auditoria de usuários
          </h1>
          <p className="text-sm text-muted-foreground">Veja quanto cada pessoa produziu e o que fez no sistema.</p>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Período">
          {(Object.keys(PERIODS) as Period[]).map((p) => (
            <button
              key={p} type="button" onClick={() => setPeriod(p)}
              className={cn("rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                period === p ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted")}
            >{PERIODS[p]}</button>
          ))}
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi icon={ImageIcon} label="Imagens enviadas" value={totals.images} accent />
        <Kpi icon={PlusCircle} label="Cadastros" value={totals.creates} />
        <Kpi icon={Pencil} label="Edições" value={totals.updates} />
        <Kpi icon={Trash2} label="Exclusões" value={totals.deletes} />
      </div>

      {error && <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}

      <section className="rounded-xl border bg-card shadow-sm">
        <div className="border-b p-4">
          <h2 className="font-semibold">Produtividade por usuário</h2>
          <p className="text-xs text-muted-foreground">Clique em um usuário para ver só as ações dele.</p>
        </div>
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carregando…</div>
        ) : summary.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Nenhuma atividade registrada neste período.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Usuário</th>
                  <th className="px-4 py-2.5 text-right font-medium">Imagens</th>
                  <th className="px-4 py-2.5 text-right font-medium">Cadastros</th>
                  <th className="px-4 py-2.5 text-right font-medium">Edições</th>
                  <th className="px-4 py-2.5 text-right font-medium">Exclusões</th>
                  <th className="px-4 py-2.5 font-medium">Última ação</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((r) => (
                  <tr
                    key={r.user_id}
                    onClick={() => setUserFilter((u) => (u === r.user_id ? null : r.user_id))}
                    className={cn("cursor-pointer border-t transition-colors hover:bg-muted/30", userFilter === r.user_id && "bg-primary/5")}
                  >
                    <td className="px-4 py-2.5 font-medium">{r.user_name}</td>
                    <td className="px-4 py-2.5 text-right font-semibold text-primary">{r.images}</td>
                    <td className="px-4 py-2.5 text-right">{r.creates}</td>
                    <td className="px-4 py-2.5 text-right">{r.updates}</td>
                    <td className="px-4 py-2.5 text-right">{r.deletes}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{new Date(r.last_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-xl border bg-card shadow-sm">
        <div className="flex flex-col gap-2 border-b p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold">Linha do tempo</h2>
            <p className="text-xs text-muted-foreground">
              {userFilter ? `Filtrando: ${summary.find((s) => s.user_id === userFilter)?.user_name ?? "usuário"}` : "Todos os usuários"} · últimas 300 ações
            </p>
          </div>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={onlyImages} onChange={(e) => setOnlyImages(e.target.checked)} />
              Só imagens
            </label>
            {userFilter && (
              <button type="button" onClick={() => setUserFilter(null)} className="text-xs text-primary underline">Ver todos</button>
            )}
          </div>
        </div>
        {!loading && feed.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">Sem ações para mostrar.</p>
        ) : (
          <ul className="divide-y">
            {feed.map((f) => (
              <li key={f.id} className="flex items-start gap-3 px-4 py-2.5 text-sm">
                <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", f.action === "product.image.upload" ? "bg-primary" : "bg-muted-foreground/40")} />
                <p className="min-w-0 flex-1">
                  <span className="font-medium">{f.user_name}</span>{" "}
                  {ACTION_LABEL[f.action] ?? f.action}{" "}
                  {f.action !== "product.image.upload" && f.entity_type ? `${ENTITY_LABEL[f.entity_type] ?? f.entity_type} ` : ""}
                  {f.entity_name && <span className="text-muted-foreground">“{f.entity_name}”</span>}
                </p>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {new Date(f.created_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-xs text-muted-foreground">
        Envios de imagem ficam guardados por 90 dias; as demais ações, por 7 dias.
      </p>
    </div>
  );
}

function Kpi({ icon: Icon, label, value, accent }: { icon: typeof Activity; label: string; value: number; accent?: boolean }) {
  return (
    <div className={cn("rounded-xl border bg-card p-4 shadow-sm", accent && "ring-1 ring-primary/30")}>
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <Icon className="h-4 w-4 text-primary" />
      </div>
      <p className="mt-2 text-2xl font-bold">{value}</p>
    </div>
  );
}
