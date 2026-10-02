import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ExternalLink,
  Settings,
  ShoppingBag,
  Store,
  LayoutGrid,
  Palette,
  Eye,
  TrendingUp,
  Package,
  Layers,
  ArrowRight,
  ChevronRight,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { StoreProduct } from "@/lib/store-pagination";

export function StorefrontHub({ slug }: { slug: string }) {
  const { currentCompanyId } = useAuth();
  const [stats, setStats] = useState<{ sections: number; products: number } | null>(null);
  const [storeInfo, setStoreInfo] = useState<{ name: string; logo_url: string | null; primary_color: string | null } | null>(null);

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
    supabase
      .from("companies")
      .select("name, logo_url, primary_color")
      .eq("id", currentCompanyId)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setStoreInfo(data);
      });
  }, [currentCompanyId]);

  const primaryColor = storeInfo?.primary_color || "#EE4D2D";

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      {/* Header */}
      <div className="mb-8">
        <div className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Link
            to="/app/$slug/contacts"
            params={{ slug }}
            className="hover:text-foreground transition-colors"
          >
            Cadastros
          </Link>
          <ChevronRight className="h-3 w-3" />
          <span className="text-foreground">Loja Virtual</span>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <div
            className="flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-sm"
            style={{ backgroundColor: primaryColor }}
          >
            <Store className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Loja Virtual</h1>
            <p className="text-sm text-muted-foreground">
              Personalize e acompanhe sua loja pública.
            </p>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="mb-8 grid grid-cols-3 gap-3">
        <div className="rounded-2xl border bg-gradient-to-br from-primary/5 to-primary/10 p-4">
          <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-primary/15">
            <Package className="h-4 w-4 text-primary" />
          </div>
          <p className="text-2xl font-bold">{stats?.products ?? "—"}</p>
          <p className="text-xs text-muted-foreground">Produtos</p>
        </div>
        <div className="rounded-2xl border bg-gradient-to-br from-emerald-50 to-emerald-100/50 p-4 dark:from-emerald-950/30 dark:to-emerald-900/20">
          <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15">
            <Layers className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold">{stats?.sections ?? "—"}</p>
          <p className="text-xs text-muted-foreground">Seções</p>
        </div>
        <div className="rounded-2xl border bg-gradient-to-br from-amber-50 to-amber-100/50 p-4 dark:from-amber-950/30 dark:to-amber-900/20">
          <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15">
            <TrendingUp className="h-4 w-4 text-amber-600" />
          </div>
          <p className="text-sm font-bold tracking-tight">/{slug}</p>
          <p className="text-xs text-muted-foreground">URL</p>
        </div>
      </div>

      {/* Preview Card */}
      <div className="mb-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-muted-foreground">Prévia da loja</h2>
          <a
            href={`/store/${slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-xs text-primary hover:underline"
          >
            <Eye className="h-3 w-3" /> Ver loja
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
        <div className="overflow-hidden rounded-2xl border bg-gradient-to-br from-slate-50 to-slate-100 p-6 dark:from-slate-900 dark:to-slate-800">
          <div className="mx-auto max-w-sm rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900">
            <div className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              {storeInfo?.logo_url ? (
                <div className="h-8 w-8 overflow-hidden rounded-lg">
                  <img
                    src={storeInfo.logo_url}
                    alt="Logo"
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : (
                <div
                  className="flex h-8 w-8 items-center justify-center rounded-lg"
                  style={{ backgroundColor: primaryColor }}
                >
                  <Store className="h-4 w-4 text-white" />
                </div>
              )}
              <div>
                <p className="text-sm font-semibold">{storeInfo?.name || "Sua Loja"}</p>
                <p className="text-[10px] text-muted-foreground">/store/{slug}</p>
              </div>
            </div>
            <div className="space-y-2">
              <div className="h-16 rounded-lg bg-gradient-to-r from-slate-100 to-slate-50 dark:from-slate-800 dark:to-slate-700" />
              <div className="flex gap-2">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-20 flex-1 rounded-lg bg-gradient-to-b from-slate-100 to-slate-50 dark:from-slate-800 dark:to-slate-700"
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Actions */}
      <div className="mb-6">
        <h2 className="mb-3 text-sm font-semibold text-muted-foreground">Ações</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <a
            href={`/store/${slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="group relative overflow-hidden rounded-2xl border bg-background p-5 text-left transition-all hover:border-primary/30 hover:shadow-md hover:shadow-primary/5"
          >
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 transition-transform group-hover:scale-110">
              <ShoppingBag className="h-5 w-5 text-primary" />
            </div>
            <p className="mb-1 font-semibold">Ver loja</p>
            <p className="text-xs text-muted-foreground">
              Acesse sua loja pública e compartilhe com clientes.
            </p>
            <ArrowRight className="absolute bottom-4 right-4 h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
          </a>

          <Link
            to="/app/$slug/storefront/customize"
            params={{ slug }}
            className="group relative overflow-hidden rounded-2xl border bg-background p-5 text-left transition-all hover:border-primary/30 hover:shadow-md hover:shadow-primary/5"
          >
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 transition-transform group-hover:scale-110 dark:border-slate-700 dark:bg-slate-800">
              <Settings className="h-5 w-5 text-slate-600 dark:text-slate-400" />
            </div>
            <p className="mb-1 font-semibold">Personalizar</p>
            <p className="text-xs text-muted-foreground">
              Nome, cores, logo, seções e comportamento.
            </p>
            <ArrowRight className="absolute bottom-4 right-4 h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
          </Link>
        </div>
      </div>

      {/* Quick Settings */}
      <div>
        <h2 className="mb-3 text-sm font-semibold text-muted-foreground">Configurações</h2>
        <div className="grid gap-2 sm:grid-cols-3">
          <Link
            to="/app/$slug/storefront/customize"
            params={{ slug }}
            search={{ tab: "identity" }}
            className="flex items-center gap-3 rounded-xl border bg-background px-4 py-3 text-left transition-all hover:border-primary/30 hover:bg-accent/40"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/30 dark:text-blue-400">
              <Store className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs font-semibold">Identidade</p>
              <p className="text-[10px] text-muted-foreground">Nome, logo e WhatsApp</p>
            </div>
          </Link>
          <Link
            to="/app/$slug/storefront/customize"
            params={{ slug }}
            search={{ tab: "behavior" }}
            className="flex items-center gap-3 rounded-xl border bg-background px-4 py-3 text-left transition-all hover:border-primary/30 hover:bg-accent/40"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-50 text-purple-600 dark:bg-purple-950/30 dark:text-purple-400">
              <LayoutGrid className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs font-semibold">Comportamento</p>
              <p className="text-[10px] text-muted-foreground">Preços e estoque</p>
            </div>
          </Link>
          <Link
            to="/app/$slug/storefront/customize"
            params={{ slug }}
            search={{ tab: "sections" }}
            className="flex items-center gap-3 rounded-xl border bg-background px-4 py-3 text-left transition-all hover:border-primary/30 hover:bg-accent/40"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-400">
              <Layers className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs font-semibold">Seções</p>
              <p className="text-[10px] text-muted-foreground">Organizar vitrine</p>
            </div>
          </Link>
        </div>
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
