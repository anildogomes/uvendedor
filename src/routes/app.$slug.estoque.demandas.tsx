import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { AccessDenied } from "@/components/access-denied";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { BellRing, ChevronRight, Loader2, CheckCircle2, XCircle } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/app/$slug/estoque/demandas")({
  head: () => ({ meta: [{ title: "Demandas — Uvendedor" }] }),
  component: DemandsPage,
});

type Demand = {
  id: string;
  product_id: string | null;
  product_name: string;
  requested_qty: number;
  source: "crm" | "store";
  requester_contact: string | null;
  status: "open" | "in_progress" | "done" | "dismissed";
  created_at: string;
};

function DemandsPage() {
  const { slug } = useParams({ from: "/app/$slug/estoque/demandas" });
  const { currentCompanyId, isOwner } = useAuth();
  const [items, setItems] = useState<Demand[] | null>(null);

  if (!isOwner) return <AccessDenied description="Apenas o gestor pode visualizar demandas de estoque." />;

  const load = async () => {
    if (!currentCompanyId) return;
    const { data, error } = await supabase
      .from("product_demands")
      .select("id, product_id, product_name, requested_qty, source, requester_contact, status, created_at")
      .eq("company_id", currentCompanyId)
      .order("created_at", { ascending: false });
    if (error) toast.error(error.message);
    setItems((data as Demand[]) ?? []);
  };

  useEffect(() => { load(); }, [currentCompanyId]);

  const setStatus = async (id: string, status: Demand["status"]) => {
    const { error } = await supabase.from("product_demands").update({ status }).eq("id", id);
    if (error) return toast.error(error.message);
    load();
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-8">
      <nav aria-label="breadcrumb" className="mb-3 flex items-center gap-1 text-xs text-muted-foreground">
        <Link to="/app/$slug/estoque" params={{ slug }} className="hover:text-foreground">Estoque</Link>
        <ChevronRight className="h-3 w-3" />
        <span className="text-foreground">Demandas</span>
      </nav>
      <div className="mb-6 flex items-center gap-3">
        <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <BellRing className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold">Demandas de produtos</h1>
          <p className="text-sm text-muted-foreground">Pedidos "Avise-me" para você priorizar compras com fornecedores.</p>
        </div>
      </div>

      {items === null ? (
        <div className="rounded-2xl border border-border bg-background p-12 text-center text-sm text-muted-foreground">
          <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" /> Carregando...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-background p-12 text-center text-sm text-muted-foreground">
          Nenhuma demanda registrada ainda.
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-background">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Produto</th>
                <th className="px-4 py-3">Qtd.</th>
                <th className="px-4 py-3">Origem</th>
                <th className="px-4 py-3">Contato</th>
                <th className="px-4 py-3">Data</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {items.map((d) => (
                <tr key={d.id} className="border-t border-border">
                  <td className="px-4 py-3 font-medium">{d.product_name}</td>
                  <td className="px-4 py-3">{d.requested_qty}</td>
                  <td className="px-4 py-3">
                    <Badge variant={d.source === "store" ? "secondary" : "outline"}>
                      {d.source === "store" ? "Loja virtual" : "CRM"}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{d.requester_contact ?? "—"}</td>
                  <td className="px-4 py-3 text-muted-foreground">{new Date(d.created_at).toLocaleDateString("pt-BR")}</td>
                  <td className="px-4 py-3">
                    <Badge
                      variant={d.status === "done" ? "default" : d.status === "dismissed" ? "outline" : "secondary"}
                    >
                      {d.status === "open" ? "Aberta" : d.status === "in_progress" ? "Em andamento" : d.status === "done" ? "Atendida" : "Descartada"}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      {d.status !== "done" && (
                        <Button size="sm" variant="ghost" onClick={() => setStatus(d.id, "done")} title="Marcar como atendida">
                          <CheckCircle2 className="h-4 w-4" />
                        </Button>
                      )}
                      {d.status !== "dismissed" && (
                        <Button size="sm" variant="ghost" onClick={() => setStatus(d.id, "dismissed")} title="Descartar">
                          <XCircle className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
