import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { History } from "lucide-react";

type AuditRow = {
  id: string;
  user_id: string;
  user_name: string;
  action: string;
  entity_type: string;
  entity_name: string;
  created_at: string;
};

export function AuditLogSection({ companyId }: { companyId: string | null }) {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 30;

  useEffect(() => {
    if (!companyId) { setLoading(false); return; }
    setLoading(true);
    supabase
      .from("audit_log")
      .select("id, user_id, user_name, action, entity_type, entity_name, created_at")
      .eq("company_id", companyId)
      .order("created_at", { ascending: false })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1)
      .then(({ data, error }) => {
        if (error) { console.error(error); setRows([]); }
        else setRows((data as AuditRow[]) ?? []);
        setLoading(false);
      });
  }, [companyId, page]);

  function formatAction(action: string) {
    const parts = action.split(".");
    const verb = parts.length >= 2 ? parts[parts.length - 1] : action;
    const verbMap: Record<string, string> = {
      INSERT: "criou",
      UPDATE: "atualizou",
      DELETE: "excluiu",
      LOGIN: "entrou",
      LOGOUT: "saiu",
    };
    const entityMap: Record<string, string> = {
      products: "produto",
      customers: "cliente",
      orders: "pedido",
      quotes: "orçamento",
      brands: "marca",
      profiles: "perfil",
      service_interactions: "atendimento",
      product_demands: "demanda",
    };
    const entity = parts.length >= 2 ? entityMap[parts[0].toLowerCase()] ?? parts[0] : null;
    const mapped = verbMap[verb.toUpperCase()] ?? verb;
    if (entity) return { verb: mapped, entity };
    return { verb: mapped, entity: null };
  }

  function formatTime(dateStr: string) {
    const d = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    const diffH = Math.floor(diffMs / 3600000);
    const diffD = Math.floor(diffMs / 86400000);
    if (diffMin < 1) return "agora";
    if (diffMin < 60) return `${diffMin}min`;
    if (diffH < 24) return `${diffH}h`;
    if (diffD < 7) return `${diffD}d`;
    return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  }

  const grouped = rows.reduce<Record<string, AuditRow[]>>((acc, row) => {
    const key = row.user_id || "unknown";
    if (!acc[key]) acc[key] = [];
    acc[key].push(row);
    return acc;
  }, {});

  const userIds = Object.keys(grouped);

  return (
    <section className="rounded-2xl border border-border bg-background p-6 shadow-sm">
      <div className="flex items-start gap-3">
        <History className="mt-0.5 h-5 w-5 text-primary" />
        <div>
          <h2 className="text-base font-semibold">Histórico de Uso</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Registro de ações realizadas por usuários na empresa. Dados mantidos por até 7 dias.
          </p>
        </div>
      </div>

      <div className="mt-5">
        {loading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
          </div>
        ) : rows.length === 0 ? (
          <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
            Nenhum registro de uso ainda.
          </p>
        ) : (
          <>
            <div className="space-y-3">
              {userIds.map((userId) => {
                const userRows = grouped[userId];
                const firstRow = userRows[0];
                const userName = firstRow.user_name || "Usuário";
                const initials = userName.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2);
                const totalActions = userRows.length;

                return (
                  <div key={userId} className="rounded-xl border bg-card shadow-sm overflow-hidden">
                    <div className="flex items-center gap-3 px-4 py-3 border-b bg-muted/30">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary text-sm font-bold">
                        {initials}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">{userName}</p>
                        <p className="text-xs text-muted-foreground">{totalActions} ação{totalActions !== 1 ? "ões" : ""}</p>
                      </div>
                      <span className="text-xs text-muted-foreground shrink-0">
                        {formatTime(firstRow.created_at)}
                      </span>
                    </div>

                    <div className="divide-y">
                      {userRows.map((r) => {
                        const { verb, entity } = formatAction(r.action);
                        return (
                          <div key={r.id} className="flex items-start gap-3 px-4 py-2.5 hover:bg-muted/20 transition-colors">
                            <div className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" />
                            <div className="flex-1 min-w-0">
                              <p className="text-sm text-foreground">
                                <span className="font-medium">{verb}</span>
                                {entity ? <span> {entity}</span> : null}
                                {r.entity_name ? (
                                  <span className="text-muted-foreground"> "{r.entity_name}"</span>
                                ) : null}
                              </p>
                              {r.entity_type && (
                                <p className="text-xs text-muted-foreground capitalize mt-0.5">{r.entity_type?.toLowerCase()}</p>
                              )}
                            </div>
                            <span className="text-xs text-muted-foreground shrink-0 mt-1.5">
                              {new Date(r.created_at).toLocaleString("pt-BR", {
                                day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
                              })}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {rows.length >= PAGE_SIZE && (
              <div className="mt-4 flex justify-center">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setPage((p) => p + 1)}
                  className="gap-2"
                >
                  <Loader2 className="h-3 w-3" /> Ver mais
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
