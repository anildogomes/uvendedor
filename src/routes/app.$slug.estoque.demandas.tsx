import { createFileRoute, Link, useParams } from "@tanstack/react-router";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { BellRing, ChevronRight, Loader2, CheckCircle2, XCircle, MessageCircle, PackageCheck } from "lucide-react";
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

const onlyDigits = (s: string) => s.replace(/\D+/g, "");

function waLink(contact: string, message: string) {
  const digits = onlyDigits(contact);
  if (!digits) return null;
  const phone = digits.length <= 11 ? `55${digits}` : digits;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

function DemandsPage() {
  const { slug } = useParams({ from: "/app/$slug/estoque/demandas" });
  const { currentCompanyId } = useAuth();
  const [items, setItems] = useState<Demand[] | null>(null);
  const [stockByProduct, setStockByProduct] = useState<Record<string, number>>({});

  const load = async () => {
    if (!currentCompanyId) return;
    const { data, error } = await supabase
      .from("product_demands")
      .select("id, product_id, product_name, requested_qty, source, requester_contact, status, created_at")
      .eq("company_id", currentCompanyId)
      .order("created_at", { ascending: false });
    if (error) toast.error(error.message);
    const list = (data as Demand[]) ?? [];
    setItems(list);

    const productIds = Array.from(new Set(list.map((d) => d.product_id).filter(Boolean) as string[]));
    if (productIds.length) {
      const { data: prods } = await supabase
        .from("products")
        .select("id, stock")
        .in("id", productIds);
      const map: Record<string, number> = {};
      (prods ?? []).forEach((p: { id: string; stock: number | null }) => {
        map[p.id] = Number(p.stock ?? 0);
      });
      setStockByProduct(map);
    } else {
      setStockByProduct({});
    }
  };

  useEffect(() => { load(); }, [currentCompanyId]);

  const setStatus = async (id: string, status: Demand["status"]) => {
    const { error } = await supabase.from("product_demands").update({ status }).eq("id", id);
    if (error) return toast.error(error.message);
    load();
  };

  const available = useMemo(() => {
    if (!items) return [];
    return items.filter(
      (d) =>
        (d.status === "open" || d.status === "in_progress") &&
        d.product_id &&
        (stockByProduct[d.product_id] ?? 0) > 0,
    );
  }, [items, stockByProduct]);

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

      {available.length > 0 && (
        <section className="mb-8 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5">
          <div className="mb-3 flex items-center gap-2">
            <PackageCheck className="h-5 w-5 text-emerald-700" />
            <h2 className="text-base font-semibold text-emerald-900">Disponíveis para avisar</h2>
            <Badge variant="secondary" className="ml-1">{available.length}</Badge>
          </div>
          <p className="mb-4 text-sm text-emerald-900/80">
            Estoque foi reposto. Avise os clientes pelo WhatsApp que o produto já está disponível.
          </p>
          <div className="grid gap-2">
            {available.map((d) => {
              const msg = `Olá! O produto "${d.product_name}" que você pediu já está disponível. Posso reservar ${d.requested_qty} unidade(s) para você?`;
              const link = d.requester_contact ? waLink(d.requester_contact, msg) : null;
              return (
                <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-background px-3 py-2 text-sm">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{d.product_name}</div>
                    <div className="text-xs text-muted-foreground">
                      {d.requested_qty} un. · {d.requester_contact ?? "sem contato"} · {d.source === "store" ? "Loja virtual" : "CRM"}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {link ? (
                      <Button size="sm" asChild className="bg-emerald-600 hover:bg-emerald-700">
                        <a href={link} target="_blank" rel="noreferrer">
                          <MessageCircle className="mr-1 h-4 w-4" /> WhatsApp
                        </a>
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" disabled>Sem contato</Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setStatus(d.id, "done")}>
                      <CheckCircle2 className="mr-1 h-4 w-4" /> Atendida
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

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
                <th className="px-4 py-3">Estoque</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {items.map((d) => {
                const stock = d.product_id ? stockByProduct[d.product_id] ?? 0 : 0;
                return (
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
                      {stock > 0 ? (
                        <Badge className="bg-emerald-600 hover:bg-emerald-600">{stock} disp.</Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">Sem estoque</span>
                      )}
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
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
