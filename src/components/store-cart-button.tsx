import { useState } from "react";
import { ShoppingCart } from "lucide-react";

import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { StoreCartPanel } from "@/components/store-cart-panel";
import type { StoreCartApi } from "@/hooks/use-store-cart";

type StoreCartButtonProps = {
  cart: StoreCartApi;
  slug: string;
  accent?: string;
  /** Rótulo visível (padrão: "Carrinho"). */
  label?: string;
};

/**
 * Formata o valor no padrão brasileiro.
 * O valor exibido aqui é o do CARRINHO da distribuidora (sem margem da loja).
 */
function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/**
 * ETAPA 5 — Ícone de carrinho com contador de itens.
 * O contador é a soma das quantidades do carrinho do usuário autenticado na
 * distribuidora acessada (cada distribuidora tem o seu próprio carrinho).
 *
 * Ao lado do ícone, no computador, aparece o VALOR do carrinho — sempre o
 * valor da distribuidora (preço base do produto no carrinho da distribuidora),
 * sem qualquer margem aplicada pela loja.
 */
export function StoreCartButton({ cart, slug, accent, label = "Carrinho" }: StoreCartButtonProps) {
  const [open, setOpen] = useState(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          className="relative inline-flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium"
          style={accent ? { backgroundColor: accent, color: "#fff" } : undefined}
          aria-label={`Abrir carrinho (${cart.count} ${cart.count === 1 ? "item" : "itens"})`}
        >
          <ShoppingCart className="h-4 w-4" />
          <span className="hidden sm:inline">{label}</span>
          {cart.count > 0 && (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1.5 text-xs font-semibold text-foreground">
              {cart.count > 99 ? "99+" : cart.count}
            </span>
          )}
          {/* Valor do carrinho (preço da distribuidora). */}
          <span className="hidden tabular-nums sm:inline" data-testid="store-cart-total">
            {cart.hasUnpriced ? "Sob consulta" : formatBRL(cart.total)}
          </span>
        </button>
      </SheetTrigger>
      <SheetContent className="flex w-full flex-col gap-4 sm:w-[min(26rem,100vw)] sm:max-w-[26rem]">
        <SheetHeader>
          <SheetTitle>Seu carrinho</SheetTitle>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto">
          <StoreCartPanel
            cart={cart}
            slug={slug}
            onCheckouted={() => setOpen(false)}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}
