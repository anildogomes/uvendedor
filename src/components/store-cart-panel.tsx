import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Loader2, Minus, Plus, Trash2 } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { StoreCartApi } from "@/hooks/use-store-cart";
import { formatBrl } from "@/lib/format";
import { getStorePaymentRules, type StorePaymentRules } from "@/lib/store-payment-rules.functions";

const BRL = formatBrl;

type StoreCartPanelProps = {
  cart: StoreCartApi;
  slug: string;
  /** Executado depois de uma finalização bem-sucedida. */
  onCheckouted?: (result: { number?: number | null }) => void;
  /** Exibe os dados do visitante (modo local). No modo servidor o pedido usa o
   *  perfil global do lojista e apenas as observações sãoinformadas. */
  showCustomerForm?: boolean;
  className?: string;
};

/**
 * ETAPA 5 — Conteúdo do carrinho: itens, quantidades, resumo financeiro e
 * botão de finalizar pedido. Usado tanto no painel lateral (Sheet) quanto na
 * página de carrinho (`/store/$slug/carrinho`).
 */
export function StoreCartPanel({
  cart,
  slug,
  onCheckouted,
  showCustomerForm = true,
  className,
}: StoreCartPanelProps) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [company, setCompany] = useState("");
  const [notes, setNotes] = useState("");
  // Lojista autenticado na loja (mesmo sem vínculo aprovado): os dados dele já
  // são conhecidos, então o carrinho pede apenas as observações.
  const [sessionName, setSessionName] = useState<string | null>(null);
  // Condições de pagamento padrão da distribuidora (CRM → Regras de Pagamento).
  const [paymentRules, setPaymentRules] = useState<StorePaymentRules | null>(null);

  useEffect(() => {
    let active = true;
    getStorePaymentRules({ data: { slug } })
      .then((rules) => {
        if (active) setPaymentRules(rules);
      })
      .catch(() => {
        if (active) setPaymentRules(null);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  useEffect(() => {
    let active = true;
    const readSession = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const user = data?.session?.user;
        if (!active) return;
        if (!user) {
          setSessionName(null);
          return;
        }
        const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
        const fullName =
          (typeof meta.full_name === "string" && meta.full_name.trim()) ||
          (typeof meta.name === "string" && meta.name.trim()) ||
          (typeof meta.razao_social === "string" && meta.razao_social.trim()) ||
          (typeof meta.nome_fantasia === "string" && meta.nome_fantasia.trim()) ||
          (user.email ?? "Cliente");
        setSessionName(fullName);
      } catch {
        if (active) setSessionName(null);
      }
    };
    void readSession();
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT") void readSession();
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const isServer = cart.mode === "server";
  const signedIn = Boolean(sessionName);
  const hasItems = cart.items.length > 0;
  const blocked = cart.items.some((item) => item.unavailable);
  // Valor mínimo do pedido conforme a regra padrão da distribuidora.
  const minOrderValue = paymentRules?.min_installment_value ?? 0;
  const shortfall =
    minOrderValue > 0 && !cart.hasUnpriced && cart.total < minOrderValue
      ? minOrderValue - cart.total
      : 0;
  const belowMinimum = shortfall > 0;

  const handleCheckout = async () => {
    const result = await cart.checkout({
      name: isServer ? undefined : signedIn ? sessionName ?? undefined : name,
      phone: isServer ? null : signedIn ? null : phone,
      company: isServer ? null : signedIn ? null : company,
      notes: notes.trim() ? notes.trim() : null,
    });
    if (!result.ok) return;
    setName("");
    setPhone("");
    setCompany("");
    setNotes("");
    onCheckouted?.(result);
  };

  return (
    <div className={className}>
      {!hasItems ? (
        <div className="rounded-lg border border-dashed p-6 text-center">
          <p className="text-sm text-muted-foreground">Seu carrinho está vazio.</p>
          <Button asChild variant="outline" className="mt-3">
            <Link to="/store/$slug" params={{ slug }} search={{ q: "", brand: "__all", stock: "available" }}>
              Ver produtos
            </Link>
          </Button>
        </div>
      ) : (
        <>
          <ul className="space-y-3">
            {cart.items.map((item) => (
              <li key={item.product_id} className="flex gap-3 rounded-lg border p-2">
                {item.image_url ? (
                  <img
                    src={item.image_url}
                    alt={item.name}
                    loading="lazy"
                    decoding="async"
                    className="h-14 w-14 shrink-0 rounded object-cover"
                  />
                ) : (
                  <div className="h-14 w-14 shrink-0 rounded bg-muted" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{item.name}</p>
                  {item.sku && <p className="truncate text-xs text-muted-foreground">Ref. {item.sku}</p>}
                  <p className="text-xs text-muted-foreground">
                    {item.price == null ? "Sob consulta" : `${BRL(item.price)} / un`}
                  </p>
                  {item.unavailable && (
                    <p className="mt-1 text-xs font-medium text-destructive">
                      Produto indisponível nesta distribuidora — remova para continuar.
                    </p>
                  )}
                  {item.stock != null && !item.unavailable && item.qty > item.stock && (
                    <p className="mt-1 text-xs font-medium text-destructive">
                      Estoque insuficiente ({item.stock} un.)
                    </p>
                  )}
                  <div className="mt-1 flex items-center gap-1">
                    <Button
                      size="icon"
                      variant="outline"
                      className="h-7 w-7"
                      aria-label="Diminuir quantidade"
                      disabled={cart.busy}
                      onClick={() => void cart.setQty(item.product_id, item.qty - 1)}
                    >
                      <Minus className="h-3 w-3" />
                    </Button>
                    <span className="w-8 text-center text-sm">{item.qty}</span>
                    <Button
                      size="icon"
                      variant="outline"
                      className="h-7 w-7"
                      aria-label="Aumentar quantidade"
                      disabled={cart.busy}
                      onClick={() => void cart.setQty(item.product_id, item.qty + 1)}
                    >
                      <Plus className="h-3 w-3" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="ml-auto h-7 w-7 text-destructive"
                      aria-label="Remover item"
                      disabled={cart.busy}
                      onClick={() => void cart.remove(item.product_id)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
                <div className="shrink-0 text-right text-sm font-semibold">
                  {item.price == null ? "Sob consulta" : BRL(item.price * item.qty)}
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-4 space-y-2 border-t pt-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Itens</span>
              <span className="font-medium">{cart.count}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Total estimado</span>
              <span className="text-lg font-semibold">
                {cart.hasUnpriced ? "Sob consulta" : BRL(cart.total)}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {isServer
                ? "Valores revalidados pela distribuidora no momento da finalização."
                : "Os valores são revalidados pela distribuidora no momento do envio."}
            </p>
            {belowMinimum && (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
                <p>
                  Faltam{" "}
                  <span className="font-semibold">{BRL(shortfall)}</span> para atingir o valor mínimo do
                  pedido de <span className="font-semibold">{BRL(minOrderValue)}</span>.
                </p>
              </div>
            )}
            {cart.hasUnpriced && (
              <p className="text-xs text-muted-foreground">
                Parte dos itens não tem preço publicado. Ao finalizar, nossa equipe confirma os valores.
              </p>
            )}
          </div>

          {paymentRules &&
            (paymentRules.min_installment_value > 0 ||
              paymentRules.max_term_days > 0 ||
              paymentRules.single_payment_max_days > 0) && (
              <div className="mt-4 rounded-lg border bg-muted/40 p-3">
                <p className="text-sm font-semibold">Condições de pagamento</p>
                <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                  {paymentRules.min_installment_value > 0 && (
                    <li>
                      Valor mínimo por parcela:{" "}
                      <span className="font-medium text-foreground">
                        {BRL(paymentRules.min_installment_value)}
                      </span>
                    </li>
                  )}
                  {paymentRules.single_payment_max_days > 0 && (
                    <li>
                      Pagamento à vista (1x): prazo de até{" "}
                      <span className="font-medium text-foreground">
                        {paymentRules.single_payment_max_days} dias
                      </span>
                    </li>
                  )}
                  {paymentRules.max_term_days > 0 && (
                    <li>
                      Parcelamento: prazo total de até{" "}
                      <span className="font-medium text-foreground">
                        {paymentRules.max_term_days} dias
                      </span>
                    </li>
                  )}
                </ul>
                <p className="mt-2 text-[11px] text-muted-foreground">
                  As condições finais são confirmadas pela distribuidora no pedido.
                </p>
              </div>
            )}

          {showCustomerForm && !isServer && !signedIn && (
            <div className="mt-4 space-y-2">
              <div>
                <Label htmlFor="cart-name">Nome *</Label>
                <Input
                  id="cart-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Seu nome"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor="cart-phone">Telefone</Label>
                  <Input
                    id="cart-phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="(00) 00000-0000"
                  />
                </div>
                <div>
                  <Label htmlFor="cart-company">Nome da empresa</Label>
                  <Input
                    id="cart-company"
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    placeholder="opcional"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="mt-3">
            <Label htmlFor="cart-notes">Observações</Label>
            <Textarea
              id="cart-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="opcional"
            />
          </div>

          <Button
            className="mt-4 w-full"
            onClick={() => void handleCheckout()}
            disabled={cart.busy || blocked || belowMinimum}
          >
            {cart.busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {isServer ? "Finalizar pedido" : "Concluir pedido"}
          </Button>
          {belowMinimum && (
            <p className="mt-2 text-xs text-amber-700">
              Adicione mais {BRL(shortfall)} em produtos para atingir o valor mínimo do pedido (
              {BRL(minOrderValue)}).
            </p>
          )}
          {blocked && (
            <p className="mt-2 text-xs text-destructive">
              Remova os itens indisponíveis para finalizar o pedido.
            </p>
          )}
        </>
      )}
    </div>
  );
}
