import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Loader2, Minus, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { StoreCartApi } from "@/hooks/use-store-cart";
import { formatBrl } from "@/lib/format";
import { validatePayment, buildPaymentSchedule, formatDueDate } from "@/lib/payment-rules";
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
  // Condições pretendidas pelo lojista: nº de parcelas e intervalo entre elas (dias).
  const [installmentsInput, setInstallmentsInput] = useState("1");
  const [intervalInput, setIntervalInput] = useState("30");
  const [minAlert, setMinAlert] = useState(false);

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

  const rawInstallments = Number(installmentsInput);
  const rawInterval = Number(intervalInput);
  const installmentsNum =
    Number.isFinite(rawInstallments) && rawInstallments >= 1 ? Math.floor(rawInstallments) : 1;
  const intervalNum = Number.isFinite(rawInterval) && rawInterval >= 0 ? Math.floor(rawInterval) : 0;
  const maxInstallments =
    paymentRules && paymentRules.min_installment_value > 0 && cart.total > 0
      ? Math.max(1, Math.floor(cart.total / paymentRules.min_installment_value))
      : null;
  // Convenção do CRM: para 1x o intervalo é o prazo de vencimento (regra
  // "Pagamento 1x"); para Nx é o intervalo entre parcelas (regra "Prazo máximo
  // parcelamentos"). A mesma validação usada no CRM é aplicada aqui.
  const paymentError = (() => {
    if (!Number.isFinite(rawInstallments) || rawInstallments < 1) return "Informe pelo menos 1 parcela.";
    if (!Number.isFinite(rawInterval) || rawInterval < 0) return "Informe o intervalo em dias (0 ou mais).";
    if (!paymentRules) return null;
    return validatePayment(paymentRules, {
      total: cart.hasUnpriced ? 0 : cart.total,
      installments: installmentsNum,
      interval_days: intervalNum,
    });
  })();
  const installmentValue =
    installmentsNum > 1 && !cart.hasUnpriced && cart.total > 0 ? cart.total / installmentsNum : null;
  const totalTermDays = installmentsNum * intervalNum;
  // Para 2x ou mais o intervalo entre parcelas precisa respeitar duas regras do
  // CRM: o "Limite máximo de intervalos" e o "Prazo máximo parcelamentos"
  // dividido pelo número de parcelas. Vale sempre o menor dos dois.
  const maxIntervalByRule =
    paymentRules && paymentRules.max_interval_days > 0 ? paymentRules.max_interval_days : null;
  const maxIntervalByTerm =
    paymentRules && installmentsNum > 1 && paymentRules.max_term_days > 0
      ? Math.max(1, Math.floor(paymentRules.max_term_days / installmentsNum))
      : null;
  const maxIntervalForRules = (() => {
    if (installmentsNum <= 1) return null;
    const limits = [maxIntervalByRule, maxIntervalByTerm].filter((v): v is number => v != null);
    return limits.length ? Math.min(...limits) : null;
  })();

  // Limites máximos aceitos nos campos, conforme as regras da distribuidora.
  const maxInstallmentsLimit = (() => {
    const limits: number[] = [];
    if (maxInstallments != null) limits.push(maxInstallments);
    if (paymentRules && paymentRules.max_term_days > 0) limits.push(paymentRules.max_term_days);
    return limits.length ? Math.max(1, Math.min(...limits)) : null;
  })();
  const maxIntervalLimit = (() => {
    if (!paymentRules) return null;
    if (installmentsNum <= 1) {
      return paymentRules.single_payment_max_days > 0 ? paymentRules.single_payment_max_days : null;
    }
    return maxIntervalForRules;
  })();

  // Ajusta os valores já digitados quando o limite diminui (mudança do total,
  // do nº de parcelas ou das regras carregadas).
  useEffect(() => {
    if (maxInstallmentsLimit == null || !Number.isFinite(rawInstallments)) return;
    if (rawInstallments > maxInstallmentsLimit) {
      setInstallmentsInput(String(maxInstallmentsLimit));
    } else if (rawInstallments < 1 && installmentsInput.trim() !== "") {
      setInstallmentsInput("1");
    }
  }, [maxInstallmentsLimit, rawInstallments, installmentsInput]);

  useEffect(() => {
    if (maxIntervalLimit == null || !Number.isFinite(rawInterval)) return;
    if (rawInterval > maxIntervalLimit) {
      setIntervalInput(String(maxIntervalLimit));
    }
  }, [maxIntervalLimit, rawInterval]);

  useEffect(() => {
    if (!belowMinimum) setMinAlert(false);
  }, [belowMinimum]);

  const handleCheckout = async () => {
    if (belowMinimum) {
      setMinAlert(true);
      toast.error(
        `Faltam ${BRL(shortfall)} para atingir o valor mínimo do pedido (${BRL(minOrderValue)}).`,
      );
      return;
    }
    if (paymentError) {
      toast.error(paymentError);
      return;
    }
    const result = await cart.checkout({
      name: isServer ? undefined : signedIn ? sessionName ?? undefined : name,
      phone: isServer ? null : signedIn ? null : phone,
      company: isServer ? null : signedIn ? null : company,
      notes: notes.trim() ? notes.trim() : null,
      installments: installmentsNum,
      interval_days: intervalNum,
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

          <div className="mt-4 rounded-lg border bg-muted/40 p-3">
            <p className="text-sm font-semibold">Condições de pagamento</p>
            {paymentRules &&
              (paymentRules.min_installment_value > 0 ||
                paymentRules.max_term_days > 0 ||
                paymentRules.single_payment_max_days > 0 ||
                paymentRules.max_interval_days > 0) && (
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
                  {paymentRules.max_interval_days > 0 && (
                    <li>
                      Parcelamento (2x ou mais): intervalo máximo de{" "}
                      <span className="font-medium text-foreground">
                        {paymentRules.max_interval_days} dias
                      </span>{" "}
                      entre parcelas
                    </li>
                  )}
                </ul>
              )}

            <div className="mt-3 grid grid-cols-2 gap-2">
              <div>
                <Label htmlFor="cart-installments" className="text-xs">
                  Parcelas desejadas
                </Label>
                <div className="relative">
                  <Input
                    id="cart-installments"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={maxInstallmentsLimit ?? undefined}
                    step={1}
                    placeholder="1"
                    value={installmentsInput}
                    disabled={cart.busy}
                    className={maxInstallmentsLimit != null ? "pr-16" : undefined}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v.trim() === "") {
                        setInstallmentsInput("");
                        return;
                      }
                      const n = Number(v);
                      if (!Number.isFinite(n)) return;
                      let next = Math.max(1, Math.floor(n));
                      if (maxInstallmentsLimit != null) next = Math.min(next, maxInstallmentsLimit);
                      setInstallmentsInput(String(next));
                    }}
                  />
                  {maxInstallmentsLimit != null && (
                    <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[11px] text-muted-foreground">
                      máx. {maxInstallmentsLimit}
                    </span>
                  )}
                </div>
              </div>
              <div>
                <Label htmlFor="cart-interval" className="text-xs">
                  {installmentsNum > 1 ? "Intervalo entre parcelas (dias)" : "Vencimento (dias)"}
                </Label>
                <div className="relative">
                  <Input
                    id="cart-interval"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={maxIntervalLimit ?? undefined}
                    step={1}
                    placeholder={installmentsNum > 1 ? "30" : "0"}
                    value={intervalInput}
                    disabled={cart.busy}
                    className={maxIntervalLimit != null ? "pr-16" : undefined}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v.trim() === "") {
                        setIntervalInput("");
                        return;
                      }
                      const n = Number(v);
                      if (!Number.isFinite(n)) return;
                      let next = Math.max(0, Math.floor(n));
                      if (maxIntervalLimit != null) next = Math.min(next, maxIntervalLimit);
                      setIntervalInput(String(next));
                    }}
                  />
                  {maxIntervalLimit != null && (
                    <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[11px] text-muted-foreground">
                      máx. {maxIntervalLimit}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {(installmentValue != null || installmentsNum > 1) && !cart.hasUnpriced && (
              <p className="mt-2 text-xs text-muted-foreground">
                {installmentsNum > 1 ? (
                  <>
                    <span className="font-medium text-foreground">{installmentsNum}x</span>
                    {installmentValue != null && (
                      <>
                        {" "}de <span className="font-medium text-foreground">{BRL(installmentValue)}</span>
                      </>
                    )}{" "}
                    a cada {intervalNum} dias (prazo total de {totalTermDays} dias).
                  </>
                ) : (
                  <>Pagamento único com vencimento em {intervalNum} dias.</>
                )}
              </p>
            )}

            {(() => {
              if (cart.hasUnpriced || cart.total <= 0 || paymentError) return null;
              const schedule = buildPaymentSchedule(cart.total, installmentsNum, intervalNum);
              if (!schedule.length) return null;
              return (
                <div className="mt-3">
                  <p className="text-xs font-semibold text-foreground">Vencimentos previstos</p>
                  <ul className="mt-1 space-y-1">
                    {schedule.map((entry) => (
                      <li
                        key={entry.index}
                        className="flex items-center justify-between gap-2 rounded border bg-background px-2 py-1 text-xs"
                      >
                        <span className="text-muted-foreground">
                          {installmentsNum > 1
                            ? `${entry.index}ª parcela`
                            : "Parcela única"}{" "}
                          · venc. {" "}
                          <span className="font-medium text-foreground">
                            {formatDueDate(entry.dueDate)}
                          </span>
                        </span>
                        <span className="font-medium text-foreground">{BRL(entry.value)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })()}

            {maxInstallments != null && paymentRules && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                Máximo de {maxInstallments}x para este pedido (valor mínimo por parcela de{" "}
                {BRL(paymentRules.min_installment_value)}).
              </p>
            )}
            {maxIntervalForRules != null && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                Intervalo máximo de {maxIntervalForRules} dias para {installmentsNum}x
                {maxIntervalByRule != null && maxIntervalByTerm != null
                  ? ` (limite de intervalos da distribuidora: ${maxIntervalByRule} dias; prazo total de ${paymentRules?.max_term_days} dias).`
                  : maxIntervalByTerm != null
                    ? ` (prazo total de ${paymentRules?.max_term_days} dias).`
                    : " (limite de intervalos da distribuidora)."}
              </p>
            )}
            {installmentsNum === 1 &&
              paymentRules &&
              paymentRules.single_payment_max_days > 0 && (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Para pagamento único (1x), o vencimento é de até {" "}
                  {paymentRules.single_payment_max_days} dias.
                </p>
              )}

            {paymentError && (
              <p className="mt-2 text-xs font-medium text-destructive" role="alert">
                {paymentError}
              </p>
            )}
            <p className="mt-2 text-[11px] text-muted-foreground">
              As condições finais são confirmadas pela distribuidora no pedido.
            </p>
          </div>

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
            disabled={cart.busy || blocked}
          >
            {cart.busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {isServer ? "Finalizar pedido" : "Concluir pedido"}
          </Button>
          {belowMinimum && minAlert && (
            <div
              role="alert"
              className="mt-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs font-medium text-destructive"
            >
              Não é possível concluir o pedido: faltam {BRL(shortfall)} para atingir o valor mínimo de{" "}
              {BRL(minOrderValue)}.
            </div>
          )}
          {belowMinimum && !minAlert && (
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
