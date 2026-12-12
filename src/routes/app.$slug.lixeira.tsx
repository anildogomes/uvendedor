import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, RotateCcw, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/app/$slug/lixeira")({
  head: () => ({ meta: [{ title: "Lixeira — Uvendedor" }] }),
  component: TrashPage,
});

interface TrashRow {
  id: string;
  number: number | null;
  customer_name: string | null;
  total: number | string | null;
  status: string | null;
  origin: string | null;
  created_at: string;
  deleted_at: string | null;
  quote_items?: { id: string }[];
}

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Rascunho",
  SENT: "Enviado",
  APPROVED: "Aprovado",
  CONVERTED: "Fechado",
  REJECTED: "Recusado",
  CANCELED: "Cancelado",
};

function formatDate(s: string | null): string {
  if (!s) return "—";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString("pt-BR");
}

function TrashPage() {
  const { currentCompanyId, isOwner } = useAuth();
  const { slug } = Route.useParams();
  const [rows, setRows] = useState<TrashRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingPurge, setPendingPurge] = useState<TrashRow | null>(null);

  const load = () => {
    if (!currentCompanyId) return;
    setLoading(true);
    supabase
      .from("quotes")
      .select("id, number, customer_name, total, status, origin, created_at, deleted_at, quote_items(id)")
      .eq("company_id", currentCompanyId)
      .not("deleted_at", "is", null)
      .order("deleted_at", { ascending: false })
      .limit(500)
      .then(({ data, error }) => {
        if (error) {
          console.error("[lixeira] falha ao carregar os itens excluídos:", error.message);
          setLoading(false);
          toast.error("Não foi possível carregar a lixeira.");
          return;
        }
        setRows((data as unknown as TrashRow[]) ?? []);
        setLoading(false);
      });
  };

  useEffect(load, [currentCompanyId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        (r.customer_name ?? "").toLowerCase().includes(q) ||
        String(r.number ?? "").includes(q),
    );
  }, [rows, query]);

  const handleRestore = async (r: TrashRow) => {
    setBusyId(r.id);
    const { error } = await supabase
      .from("quotes")
      .update({ deleted_at: null })
      .eq("id", r.id);
    setBusyId(null);
    if (error) {
      toast.error("Não foi possível recuperar.", { description: error.message });
      return;
    }
    toast.success(`Pedido #${r.number ?? ""} recuperado.`);
    setRows((rs) => rs.filter((x) => x.id !== r.id));
  };

  const handlePurge = async () => {
    if (!pendingPurge) return;
    if (!isOwner) {
      setPendingPurge(null);
      toast.error("Apenas o dono da empresa pode excluir definitivamente.");
      return;
    }
    const id = pendingPurge.id;
    setPendingPurge(null);
    setBusyId(id);
    const { error } = await supabase.from("quotes").delete().eq("id", id);
    setBusyId(null);
    if (error) {
      toast.error("Não foi possível excluir definitivamente.", {
        description: isOwner ? error.message : "Apenas o dono da empresa pode excluir definitivamente.",
      });
      return;
    }
    toast.success("Pedido excluído definitivamente.");
    setRows((rs) => rs.filter((x) => x.id !== id));
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <Link
        to="/app/$slug/orders"
        params={{ slug }}
        aria-label="Voltar para Vendas"
        className="mb-3 hidden items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground lg:inline-flex"
      >
        <ArrowLeft className="h-4 w-4" /> Vendas
      </Link>
      <div className="mb-4 flex items-center gap-3">
        <Link
          to="/app/$slug/orders"
          params={{ slug }}
          aria-label="Voltar"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#0a84ff] text-white shadow-[0_6px_16px_rgba(10,132,255,0.4)] transition active:scale-95 active:bg-[#0071e3] lg:hidden"
        >
          <ArrowLeft className="h-6 w-6 stroke-[2.5]" />
        </Link>
        <h1 className="text-2xl font-bold tracking-tight">Lixeira</h1>
      </div>
      <p className="mb-4 text-sm text-muted-foreground">
        Orçamentos e pedidos excluídos ficam aqui. Você pode recuperá-los ou excluí-los
        definitivamente{isOwner ? "" : " (apenas o dono pode excluir definitivamente)"}.
      </p>

      <div className="relative mb-4 max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar por cliente ou número..."
          className="pl-9"
        />
      </div>

      {loading ? (
        <p className="rounded-xl border border-dashed border-border bg-background py-16 text-center text-sm text-muted-foreground">
          Carregando...
        </p>
      ) : filtered.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border bg-background py-16 text-center text-sm text-muted-foreground">
          {query ? "Nenhum item encontrado na lixeira." : "A lixeira está vazia."}
        </p>
      ) : (
        <ul className="space-y-2">
          {filtered.map((r) => (
            <li
              key={r.id}
              className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  #{r.number ?? "—"} · {r.customer_name ?? "—"}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {STATUS_LABELS[r.status ?? ""] ?? r.status ?? "—"} · {r.quote_items?.length ?? 0}{" "}
                  item(ns) · {brl.format(Number(r.total ?? 0))} · criado em {formatDate(r.created_at)} ·
                  excluído em {formatDate(r.deleted_at)}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busyId === r.id}
                  onClick={() => void handleRestore(r)}
                >
                  <RotateCcw className="mr-1 h-4 w-4" /> Recuperar
                </Button>
                {isOwner && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    disabled={busyId === r.id}
                    onClick={() => setPendingPurge(r)}
                  >
                    <Trash2 className="mr-1 h-4 w-4" /> Excluir definitivamente
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <AlertDialog open={!!pendingPurge} onOpenChange={(o) => !o && setPendingPurge(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir definitivamente?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação não pode ser desfeita. O pedido #{pendingPurge?.number ?? ""} de{" "}
              {pendingPurge?.customer_name ?? ""} e todos os seus itens serão removidos
              permanentemente do sistema.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                void handlePurge();
              }}
            >
              Excluir definitivamente
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
