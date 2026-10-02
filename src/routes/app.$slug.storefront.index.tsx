import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ExternalLink, Settings, ShoppingBag, Store } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { StoreProduct } from "@/lib/store-pagination";

export function StorefrontHub({ slug }: { slug: string }) {
  const { currentCompanyId } = useAuth();
  const [stats, setStats] = useState<{ sections: number; products: number } | null>(null);

  useEffect(() => {
    if (!currentCompanyId) return;
    supabase
      .from("storefront_sections")
      .select("id", { count: "exact", head: true })
      .eq("company_id", currentCompanyId)
      .then(({ count }) => {
        setStats((s) => ({ ...s!, sections: count ?? 0 }));
      });
    supabase
      .from("products")
      .select("id", { count: "exact", head: true })
      .eq("company_id", currentCompanyId)
      .eq("hidden", false)
      .then(({ count }) => {
        setStats((s) => ({ ...s!, products: count ?? 0 }));
      });
  }, [currentCompanyId]);

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex items-center gap-3">
        <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
          <Store className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold">Loja Virtual</h1>
          <p className="text-sm text-muted-foreground">Personalize e acompanhe sua loja pública.</p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="pt-4">
            <p className="text-2xl font-bold">{stats?.products ?? "—"}</p>
            <p className="text-xs text-muted-foreground">Produtos no catálogo</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-2xl font-bold">{stats?.sections ?? "—"}</p>
            <p className="text-xs text-muted-foreground">Seções na vitrine</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-2xl font-bold">/store/{slug}</p>
            <p className="text-xs text-muted-foreground">URL da sua loja</p>
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <a
          href={`/store/${slug}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-start gap-3 rounded-xl border border-border bg-background p-4 text-left transition hover:border-primary/50 hover:bg-accent/40"
        >
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <ShoppingBag className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="font-medium">Ver loja</p>
            <p className="text-xs text-muted-foreground">Acesse sua loja pública e compartilhe com clientes.</p>
          </div>
          <ExternalLink className="ml-auto h-4 w-4 shrink-0 text-muted-foreground" />
        </a>

        <Link
          to="/app/$slug/storefront/customize"
          params={{ slug }}
          className="flex items-start gap-3 rounded-xl border border-border bg-background p-4 text-left transition hover:border-primary/50 hover:bg-accent/40"
        >
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <Settings className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-medium">Personalizar</p>
            <p className="text-xs text-muted-foreground">Nome, cores, logo, seções e comportamento da loja.</p>
          </div>
        </Link>
      </div>
    </div>
  );
}

export const Route = createFileRoute("/app/$slug/storefront/")({
  head: () => ({ meta: [{ title: "Loja Virtual — Uvendedor" }] }),
  component: StorefrontIndexRoute,
});

function StorefrontIndexRoute() {
  const { slug } = Route.useParams();
  return <StorefrontHub slug={slug} />;
}
