import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { CreditCard, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/app/$slug/orders")({
  head: () => ({ meta: [{ title: "Orçamentos — Uvendedor" }] }),
  component: QuotesPage,
});

interface QuoteRow {
  id: string;
  number: number | null;
  customer_name: string | null;
  total: number | string | null;
  status: string | null;
  created_at: string;
}

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Rascunho",
  SENT: "Enviado",
  APPROVED: "Aprovado",
  REJECTED: "Rejeitado",
  CONVERTED: "Convertido",
  CANCELED: "Cancelado",
};

function QuotesPage() {
  const { currentCompanyId } = useAuth();
  const { slug } = Route.useParams();
  const [rows, setRows] = useState<QuoteRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!currentCompanyId) return;
    let mounted = true;
    setLoading(true);
    supabase
      .from("quotes")
      .select("id, number, customer_name, total, status, created_at")
      .eq("company_id", currentCompanyId)
      .order("created_at", { ascending: false })
      .limit(200)
      .then(({ data }) => {
        if (!mounted) return;
        setRows((data as QuoteRow[]) ?? []);
        setLoading(false);
      });
    return () => { mounted = false; };
  }, [currentCompanyId]);

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
            <CreditCard className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold">Orçamentos</h1>
            <p className="text-sm text-muted-foreground">Pré-pedidos / consultas dos clientes.</p>
          </div>
        </div>
        <Button asChild>
          <Link to="/app/$slug/quotes/new" params={{ slug }}>
            <Plus className="mr-2 h-4 w-4" /> Novo orçamento
          </Link>
        </Button>
      </div>

      {loading ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Carregando...</p>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-background p-10 text-center text-sm text-muted-foreground">
          Nenhum orçamento ainda. Clique em <strong>Novo orçamento</strong> para começar.
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-background">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left">Nº</th>
                <th className="px-3 py-2 text-left">Cliente</th>
                <th className="px-3 py-2 text-left">Status</th>
                <th className="px-3 py-2 text-right">Total</th>
                <th className="px-3 py-2 text-left">Data</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-muted/30">
                  <td className="px-3 py-2 font-mono">#{r.number ?? "—"}</td>
                  <td className="px-3 py-2">{r.customer_name ?? "—"}</td>
                  <td className="px-3 py-2">
                    <span className="rounded-md bg-primary/10 px-2 py-0.5 text-xs text-primary">
                      {STATUS_LABELS[r.status ?? "DRAFT"] ?? r.status}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right font-medium">{brl.format(Number(r.total ?? 0))}</td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">
                    {new Date(r.created_at).toLocaleDateString("pt-BR")}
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
