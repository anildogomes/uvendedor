import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, EyeOff, Eye, Package } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { usePermission, PERMISSIONS } from "@/hooks/use-permission";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { AccessDenied } from "@/components/access-denied";

export const Route = createFileRoute("/app/$slug/produtos/ocultos")({
  head: () => ({ meta: [{ title: "Produtos ocultos — Uvendedor" }] }),
  component: OcultosPage,
});

interface Row {
  id: string;
  name: string;
  sku: string | null;
  brand: string | null;
  price: number | string;
  image_url: string | null;
}

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function OcultosPage() {
  const { slug } = useParams({ from: "/app/$slug/produtos/ocultos" });
  const { currentCompanyId, isOwner } = useAuth();
  const { allowed: canHide, ready } = usePermission(PERMISSIONS.HIDE_PRODUCTS);
  const [rows, setRows] = useState<Row[] | null>(null);
  const allowed = isOwner || canHide;

  const load = async () => {
    if (!currentCompanyId) return;
    const { data, error } = await supabase
      .from("products")
      .select("id,name,sku,brand,price,image_url,hidden" as any)
      .eq("company_id", currentCompanyId)
      .eq("hidden" as never, true as never)
      .order("name")
      .limit(500);
    if (error) {
      // Coluna "hidden" ainda não existe no banco (migração pendente)
      const msg = (error.message || "").toLowerCase();
      if (msg.includes("hidden") || (error as any).code === "42703" || (error as any).code === "PGRST204") {
        setRows([]);
        return;
      }
      return toast.error(error.message);
    }
    setRows((data as unknown as Row[]) ?? []);
  };

  useEffect(() => { if (allowed) load(); }, [currentCompanyId, allowed]);

  const unhide = async (id: string) => {
    if (!currentCompanyId) return;
    const { error } = await supabase
      .from("products")
      .update({ hidden: false } as never)
      .eq("id", id)
      .eq("company_id", currentCompanyId);
    if (error) return toast.error(error.message);
    setRows((r) => (r ? r.filter((x) => x.id !== id) : r));
    toast.success("Produto visível novamente.");
  };

  if (ready && !allowed) return <AccessDenied />;

  return (
    <div className="mx-auto max-w-4xl px-3 py-6 sm:px-6">
      <Link to="/app/$slug/produtos" params={{ slug }} className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Produtos
      </Link>

      <div className="mb-6 flex items-center gap-3">
        <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <EyeOff className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold">Produtos ocultos</h1>
          <p className="text-sm text-muted-foreground">Itens escondidos da busca no CRM e da loja virtual.</p>
        </div>
      </div>

      {rows == null ? (
        <p className="text-sm text-muted-foreground">Carregando...</p>
      ) : rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          Nenhum produto oculto.
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-background">
          {rows.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-3 py-3">
              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md border bg-muted">
                {p.image_url ? (
                  <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                ) : (
                  <div className="grid h-full w-full place-items-center text-muted-foreground"><Package className="h-4 w-4" /></div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <Link to="/app/$slug/produtos/$productId" params={{ slug, productId: p.id }} className="block truncate text-sm font-medium hover:underline">
                  {p.name}
                </Link>
                <p className="truncate text-xs text-muted-foreground">
                  {[p.sku, p.brand].filter(Boolean).join(" · ") || "—"} · {brl.format(Number(p.price))}
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => unhide(p.id)}>
                <Eye className="mr-2 h-4 w-4" /> Mostrar
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
