import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/app/$slug/orders/$orderId")({
  head: () => ({ meta: [{ title: "Pedido — Uvendedor" }] }),
  component: OrderDetailPage,
});

interface OrderDetail {
  id: string;
  number: number | null;
  status: string;
  customer_name: string | null;
  total: number | string | null;
  discount: number | string | null;
  installments: number;
  interval_days: number;
  created_at: string;
  customer: { id: string; name: string | null; email: string | null; phone: string | null } | null;
  items: Array<{
    id: string;
    product_name: string;
    product_sku: string | null;
    quantity: number;
    price: number | string;
  }>;
}

const brl = (n: number | string | null | undefined) =>
  Number(n ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function OrderDetailPage() {
  const { slug, orderId } = useParams({ from: "/app/$slug/orders/$orderId" });
  const navigate = useNavigate();

  const query = useQuery({
    queryKey: ["order", orderId],
    queryFn: async (): Promise<OrderDetail> => {
      const { data, error } = await supabase
        .from("orders")
        .select(
          "id, number, status, customer_name, total, discount, installments, interval_days, created_at, customer:customers(id, name, email, phone), items:order_items(id, product_name, product_sku, quantity, price)",
        )
        .eq("id", orderId)
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Pedido não encontrado.");
      return data as unknown as OrderDetail;
    },
  });

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <Button
        variant="ghost"
        size="sm"
        className="mb-4 -ml-2"
        onClick={() => navigate({ to: "/app/$slug/orders", params: { slug } })}
      >
        <ArrowLeft className="mr-1 h-4 w-4" /> Voltar para pedidos
      </Button>

      {query.isLoading ? (
        <div className="flex items-center justify-center rounded-2xl border bg-card px-6 py-16 text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Carregando pedido...
        </div>
      ) : query.isError ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border bg-card px-6 py-16 text-center">
          <div className="mb-4 grid h-14 w-14 place-items-center rounded-xl bg-destructive/10 text-destructive">
            <AlertCircle className="h-6 w-6" />
          </div>
          <p className="text-base font-semibold">Não foi possível carregar o pedido</p>
          <p className="mt-1 text-sm text-muted-foreground">{(query.error as Error).message}</p>
          <Button variant="outline" className="mt-4" onClick={() => query.refetch()}>Tentar novamente</Button>
        </div>
      ) : query.data ? (
        <div className="space-y-4">
          <div className="rounded-2xl border bg-card p-5">
            <div className="flex items-start justify-between">
              <div>
                <p className="font-mono text-xs text-muted-foreground">#{query.data.number ?? "—"}</p>
                <h1 className="text-xl font-semibold">{query.data.customer_name ?? "Sem cliente"}</h1>
                <p className="text-xs text-muted-foreground">
                  {new Date(query.data.created_at).toLocaleString("pt-BR")}
                </p>
              </div>
              <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium">{query.data.status}</span>
            </div>
            {query.data.customer && (
              <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
                {query.data.customer.email && (
                  <p><span className="text-muted-foreground">E-mail:</span> {query.data.customer.email}</p>
                )}
                {query.data.customer.phone && (
                  <p><span className="text-muted-foreground">Telefone:</span> {query.data.customer.phone}</p>
                )}
              </div>
            )}
          </div>

          <div className="rounded-2xl border bg-card">
            <div className="border-b px-5 py-3 text-sm font-semibold">Itens</div>
            {query.data.items.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted-foreground">Nenhum item neste pedido.</p>
            ) : (
              <ul className="divide-y">
                {query.data.items.map((it) => (
                  <li key={it.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{it.product_name}</p>
                      {it.product_sku && (
                        <p className="text-xs text-muted-foreground">SKU {it.product_sku}</p>
                      )}
                    </div>
                    <div className="text-right">
                      <p>{it.quantity} × {brl(it.price)}</p>
                      <p className="text-xs text-muted-foreground">
                        {brl(Number(it.price) * it.quantity)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-2xl border bg-card p-5 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Desconto</span><span>{brl(query.data.discount)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Parcelas</span><span>{query.data.installments}× a cada {query.data.interval_days} dias</span></div>
            <div className="mt-3 flex justify-between border-t pt-3 text-base font-semibold">
              <span>Total</span><span>{brl(query.data.total)}</span>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
