import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowLeft, ClipboardList, LayoutDashboard } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { useStoreCart } from "@/hooks/use-store-cart";
import { StoreCartPanel } from "@/components/store-cart-panel";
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
import { Button } from "@/components/ui/button";

/**
 * ETAPA 5 — Página de carrinho (`/store/$slug/carrinho`).
 * O carrinho é o do usuário autenticado na distribuidora acessada; ao trocar
 * de distribuidora, a página carrega o carrinho correspondente (isolamento).
 */
export const Route = createFileRoute("/store/$slug/carrinho")({
  loader: async ({ params }) => {
    const { data: companyRow } = await supabase
      .from("companies")
      .select(
        "id, name, slug, logo_url, primary_color, accent_color, store_display_name, store_enabled, store_maintenance_message" as any,
      )
      .eq("slug", params.slug)
      .maybeSingle();

    const company = companyRow as unknown as {
      id: string;
      name: string;
      slug: string;
      logo_url: string | null;
      primary_color: string | null;
      accent_color: string | null;
      store_display_name: string | null;
      store_enabled?: boolean | null;
      store_maintenance_message?: string | null;
    } | null;

    if (!company) throw notFound();
    return { company };
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: `Carrinho — ${loaderData?.company.store_display_name || loaderData?.company.name}` },
      { name: "description", content: "Carrinho da sua compra." },
    ],
  }),
  notFoundComponent: () => (
    <div className="flex min-h-screen items-center justify-center text-muted-foreground">
      Loja não encontrada.
    </div>
  ),
  component: StoreCartPage,
});

function StoreCartPage() {
  const { company } = Route.useLoaderData() as {
    company: {
      id: string;
      name: string;
      slug: string;
      logo_url: string | null;
      primary_color: string | null;
      accent_color: string | null;
      store_display_name: string | null;
      store_enabled?: boolean | null;
      store_maintenance_message?: string | null;
    };
  };

  const cart = useStoreCart({ companyId: company.id, slug: company.slug });
  const [confirmation, setConfirmation] = useState<{ open: boolean; number?: number | null }>({
    open: false,
  });

  const displayName = company.store_display_name || company.name;
  const primary = company.primary_color || undefined;

  if (company.store_enabled === false) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-6 text-center">
        {company.logo_url && (
          <img
            src={company.logo_url}
            alt={displayName}
            className="mb-6 h-16 w-16 rounded-xl object-cover"
          />
        )}
        <h1
          className="text-2xl font-semibold tracking-tight sm:text-3xl"
          style={primary ? { color: primary } : undefined}
        >
          {displayName} está em manutenção
        </h1>
        <p className="mt-3 max-w-md text-muted-foreground">
          {company.store_maintenance_message?.trim() ||
            "Estamos atualizando nossa loja para melhor atendê-lo. Voltamos em breve!"}
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <header
        className="border-b"
        style={primary ? { backgroundColor: primary, color: "#fff" } : undefined}
      >
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            {company.logo_url && (
              <img
                src={company.logo_url}
                alt={displayName}
                className="h-10 w-10 shrink-0 rounded object-contain sm:h-12 sm:w-12"
              />
            )}
            <h1 className="truncate text-lg font-bold sm:text-xl">{displayName}</h1>
          </div>
          <div className="flex items-center gap-2">
            <Button
              asChild
              variant="ghost"
              size="sm"
              className={primary ? "text-white hover:bg-white/15" : undefined}
            >
              <Link to="/portal">
                <LayoutDashboard className="mr-1 h-4 w-4" />
                Meu portal
              </Link>
            </Button>
            <Button
              asChild
              variant="ghost"
              size="sm"
              className={primary ? "text-white hover:bg-white/15" : undefined}
            >
              <Link to="/portal/pedidos">
                <ClipboardList className="mr-1 h-4 w-4" />
                Meus pedidos
              </Link>
            </Button>
            <Button
              asChild
              variant="ghost"
              size="sm"
              className={primary ? "text-white hover:bg-white/15" : undefined}
            >
              <Link
                to="/store/$slug"
                params={{ slug: company.slug }}
                search={{ q: "", brand: "__all", stock: "all" }}
              >
                <ArrowLeft className="mr-1 h-4 w-4" />
                Voltar para a loja
              </Link>
            </Button>
          </div>
        </div>
      </header>

      {/* No computador o carrinho fica num painel estreito, encostado à
          direita — como uma gaveta lateral — em vez de ocupar a tela inteira.
          No celular continua ocupando a largura toda, do jeito de sempre. */}
      <main className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 sm:py-10 lg:mx-0 lg:ml-auto lg:max-w-[26rem] lg:px-0 lg:py-8 lg:pr-6">
        <div className="rounded-xl border bg-card p-4 shadow-sm sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">Meu carrinho</h2>
            {cart.count > 0 && (
              <span className="rounded-full bg-muted px-3 py-1 text-sm text-muted-foreground">
                {cart.count} {cart.count === 1 ? "item" : "itens"}
              </span>
            )}
          </div>

          <StoreCartPanel
            cart={cart}
            slug={company.slug}
            onCheckouted={(result) => setConfirmation({ open: true, number: result.number ?? null })}
          />
        </div>
      </main>

      <AlertDialog
        open={confirmation.open}
        onOpenChange={(open) => setConfirmation((c) => ({ ...c, open }))}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Pedido registrado com sucesso</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmation.number ? `Seu pedido #${confirmation.number} foi registrado. ` : ""}
              Um consultor entrará em contato para confirmar os detalhes e finalizar a compra.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Link to="/portal/pedidos">
                <ClipboardList className="mr-1 h-4 w-4" />
                Ver meus pedidos
              </Link>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Link
                to="/store/$slug"
                params={{ slug: company.slug }}
                search={{ q: "", brand: "__all", stock: "all" }}
              >
                Voltar para a loja
              </Link>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
