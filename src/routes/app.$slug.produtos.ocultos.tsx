import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, EyeOff, Eye, Package, Search } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AccessDenied } from "@/components/access-denied";
import { brl as brlNumberFormat } from "@/lib/format";

export const Route = createFileRoute("/app/$slug/produtos/ocultos")({
  head: () => ({ meta: [
    { title: "Produtos ocultos — Uvendedor" },
    { name: "description", content: "Gestão protegida dos produtos ocultos no catálogo Uvendedor." },
    { property: "og:title", content: "Produtos ocultos — Uvendedor" },
    { property: "og:description", content: "Gestão protegida dos produtos ocultos no catálogo Uvendedor." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: OcultosPage,
});

type HiddenProduct = {
  id: string;
  name: string;
  sku: string | null;
  brand: string | null;
  category: string | null;
  price: number | string;
  stock: number | null;
  image_url: string | null;
};

const brl = brlNumberFormat;

function OcultosPage() {
  const { slug } = useParams({ from: "/app/$slug/produtos/ocultos" });
  const { currentCompanyId, currentMembership, isOwner } = useAuth();
  const canManage = isOwner || currentMembership?.is_manager === true;
  const [items, setItems] = useState<HiddenProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    if (!currentCompanyId || !canManage) return;
    setLoading(true);
    const { data, error } = await supabase
      .from("products")
      .select("id, name, sku, brand, category, price, stock, image_url")
      .eq("company_id", currentCompanyId)
      .eq("hidden", true)
      .order("name");
    if (error) toast.error(error.message);
    setItems((data as HiddenProduct[]) ?? []);
    setLoading(false);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentCompanyId, canManage]);

  const unhide = async (id: string) => {
    if (!currentCompanyId || !canManage) return;
    const item = items.find((p) => p.id === id);
    setBusy(id);
    const { error } = await supabase
      .from("products")
      .update({ hidden: false })
      .eq("id", id)
      .eq("company_id", currentCompanyId);
    if (error) { setBusy(null); return toast.error(error.message); }
    setBusy(null);
    toast.success("Produto restaurado nas buscas.");
    setItems((prev) => prev.filter((p) => p.id !== id));
  };

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return items;
    return items.filter((p) =>
      [p.name, p.sku, p.brand, p.category]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term)),
    );
  }, [items, q]);

  if (!canManage) return <AccessDenied />;

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="mb-5 flex items-center gap-3 xl:hidden">
        <Link
          to="/app/$slug/produtos"
          params={{ slug }}
          aria-label="Voltar para Produtos"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#0a84ff] text-white shadow-[0_6px_16px_rgba(10,132,255,0.4)] transition active:scale-95 active:bg-[#0071e3]"
        >
          <ArrowLeft className="h-6 w-6 stroke-[2.5]" />
        </Link>
        <h1 className="text-[26px] font-bold leading-tight tracking-[-0.04em]">Produtos ocultos</h1>
      </div>
      <Link
        to="/app/$slug/produtos"
        params={{ slug }}
        className="mb-4 hidden items-center gap-1 text-sm text-muted-foreground hover:text-foreground xl:inline-flex"
      >
        <ArrowLeft className="h-4 w-4" /> Produtos
      </Link>

      <header className="mb-5 flex items-start gap-3">
        <div className="hidden h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary xl:grid">
          <EyeOff className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <h1 className="hidden text-xl font-semibold xl:block">Produtos Ocultos</h1>
          <p className="text-sm text-muted-foreground">
            Estes produtos não aparecem nas buscas do CRM nem na loja virtual. Clique em
            &quot;Mostrar novamente&quot; para restaurá-los.
          </p>
        </div>
      </header>

      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por nome, SKU, marca ou categoria"
          className="pl-9"
        />
      </div>

      {loading ? (
        <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          Carregando…
        </p>
      ) : filtered.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          {items.length === 0
            ? "Nenhum produto oculto. Você pode ocultar um produto pela sua página de detalhes."
            : "Nenhum produto oculto corresponde à busca."}
        </p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-background">
          {filtered.map((p) => (
            <li key={p.id} className="flex items-center gap-3 p-3 sm:p-4">
              <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-muted">
                {p.image_url ? (
                  <img src={p.image_url} alt={p.name} className="h-full w-full object-cover" />
                ) : (
                  <Package className="h-6 w-6 text-muted-foreground" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  {p.sku && (
                    <span className="rounded-sm bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-primary">
                      {p.sku}
                    </span>
                  )}
                  <Link
                    to="/app/$slug/produtos/$productId"
                    params={{ slug, productId: p.id }}
                    className="truncate text-sm font-medium hover:underline"
                  >
                    {p.name}
                  </Link>
                </div>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {[p.brand, p.category].filter(Boolean).join(" · ") || "—"}
                  {" · "}
                  {brl.format(Number(p.price))}
                  {p.stock != null ? ` · ${p.stock} un.` : ""}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => unhide(p.id)}
                disabled={busy === p.id || !canManage}
              >
                <Eye className="mr-2 h-4 w-4" />
                {busy === p.id ? "Restaurando…" : "Mostrar novamente"}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
