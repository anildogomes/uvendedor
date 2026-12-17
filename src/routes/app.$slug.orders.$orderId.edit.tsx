import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Check, Loader2, PackageSearch, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { ProductCard } from "@/components/product-card";
import { updateQuote } from "@/lib/quotes-update.functions";
import { validatePayment } from "@/lib/payment-rules";
import { useProductsRealtime } from "@/hooks/use-products-realtime";
import { sharedProductSearch } from "@/lib/product-search.functions";
import { getQuoteEditDetails, getQuoteProductPrices } from "@/lib/commercial-options.functions";
import { cn } from "@/lib/utils";
import { brl as brlNumberFormat } from "@/lib/format";


export const Route = createFileRoute("/app/$slug/orders/$orderId/edit")({
  head: () => ({ meta: [{ title: "Editar orçamento — Uvendedor" }] }),
  component: EditQuotePage,
});

const brl = brlNumberFormat;

interface Product { id: string; name: string; sku: string | null; price: number | string; brand?: string | null; category?: string | null; stock?: number | null; image_url?: string | null }
interface PriceList { id: string; name: string; is_default: boolean; adjustment_type: string; adjustment_percent: number | string }
interface CartItem { product_id: string | null; product_name: string; product_sku: string | null; quantity: number; price: number; basePrice: number; discountPct: number }

function EditQuotePage() {
  const { slug, orderId } = Route.useParams();
  const { currentCompanyId } = useAuth();
  const navigate = useNavigate();
  const update = useServerFn(updateQuote);
  const loadDetails = useServerFn(getQuoteEditDetails);
  const loadProductPrices = useServerFn(getQuoteProductPrices);

  const [open, setOpen] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [quoteNumber, setQuoteNumber] = useState<number | null>(null);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [discount, setDiscount] = useState(0);
  const [discountType, setDiscountType] = useState<"percent" | "currency">("currency");
  const [installments, setInstallments] = useState(1);
  const [intervalDays, setIntervalDays] = useState(30);
  
  const [notes, setNotes] = useState("");
  const [expectedDelivery, setExpectedDelivery] = useState("");

  const [productQuery, setProductQuery] = useState("");
  const [productResults, setProductResults] = useState<Product[]>([]);
  const [showOutOfStock, setShowOutOfStock] = useState(false);
  const [searching, setSearching] = useState(false);
  const [selectedPriceList, setSelectedPriceList] = useState<PriceList | null>(null);
  const [canApplyDiscounts, setCanApplyDiscounts] = useState(false);
  const [allowItemDiscount, setAllowItemDiscount] = useState(false);
  const [allowOrderDiscount, setAllowOrderDiscount] = useState(false);
  const [priceOverrides, setPriceOverrides] = useState<Record<string, number>>({});

  const [paymentRules, setPaymentRules] = useState<{
    min_installment_value: number;
    max_term_days: number;
    single_payment_max_days: number;
    max_interval_days: number;
  } | null>(null);

  useEffect(() => {
    let mounted = true;
    void loadDetails({ data: { quoteId: orderId } }).then((result) => {
      if (!mounted) return;
      const data = result.quote;
      setQuoteNumber(data.number);
      setCustomerName(data.customer_name ?? "");
      setDiscount(Number(data.discount) || 0);
      setInstallments(Number(data.installments) || 1);
      setIntervalDays(Number(data.interval_days) || 30);
      setNotes(data.notes ?? "");
      setExpectedDelivery(data.expected_delivery ? String(data.expected_delivery).slice(0, 10) : "");
      setSelectedPriceList(result.selectedPriceList);
      setCanApplyDiscounts(result.canApplyDiscounts);
      setAllowItemDiscount(result.allowItemDiscount);
      setAllowOrderDiscount(result.allowOrderDiscount);
      setPaymentRules(result.paymentRules ? {
        min_installment_value: Number(result.paymentRules.min_installment_value) || 0,
        max_term_days: Number(result.paymentRules.max_term_days) || 0,
        single_payment_max_days: Number(result.paymentRules.single_payment_max_days) || 0,
        max_interval_days: Number((result.paymentRules as { max_interval_days?: number }).max_interval_days) || 0,
      } : null);
      setCart(result.items.map((item) => ({
        product_id: item.product_id,
        product_name: item.product_name,
        product_sku: item.product_sku,
        quantity: item.quantity,
        price: item.price,
        basePrice: item.base_price,
        discountPct: item.discount_pct,
      })));
      setLoading(false);
    }).catch((error: unknown) => {
      if (!mounted) return;
      toast.error(error instanceof Error ? error.message : "Orçamento não encontrado.");
      navigate({ to: "/app/$slug/orders", params: { slug } });
    });
    return () => { mounted = false; };
  }, [orderId, navigate, slug, loadDetails]);

  const productsTick = useProductsRealtime(currentCompanyId);

  // Usa sharedProductSearch — mesma lógica da loja virtual: busca por nome, SKU, marca, categoria, descrição e conversões
  useEffect(() => {
    if (!currentCompanyId) return;
    const q = productQuery.trim();
    if (q.length < 2) { setProductResults([]); setSearching(false); return; }
    setSearching(true);
    const t = setTimeout(async () => {
      const results = await sharedProductSearch(currentCompanyId, q, {
        hideHidden: true,
        stockFilter: showOutOfStock ? "all" : "available",
      });
      setProductResults(results.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        price: p.price,
        brand: p.brand,
        category: p.category,
        stock: p.stock,
        image_url: p.image_url,
      })));
      setSearching(false);
    }, 250);
    return () => clearTimeout(t);
  }, [productQuery, currentCompanyId, showOutOfStock, productsTick]);

  // Ids dos produtos buscados (identidade estável): evita refazer a consulta
  // de preços quando apenas a lista de resultados muda de forma equivalente.
  const pricingProductIds = useMemo(() => productResults.map((product) => product.id), [productResults]);
  useEffect(() => {
    if (!currentCompanyId || pricingProductIds.length === 0) {
      setPriceOverrides({});
      return;
    }
    let cancelled = false;
    void loadProductPrices({ data: {
      companyId: currentCompanyId,
      quoteId: orderId,
      productIds: pricingProductIds,
    } }).then((result) => {
      if (!cancelled) setPriceOverrides(result.prices);
    }).catch(() => {
      if (!cancelled) setPriceOverrides({});
    });
    return () => { cancelled = true; };
  }, [currentCompanyId, orderId, pricingProductIds, loadProductPrices]);


  const subtotal = useMemo(() => cart.reduce((s, i) => s + i.quantity * i.price, 0), [cart]);
  const orderDiscount = Math.min(Math.max(0, discount), subtotal);
  const orderDiscountPercent = subtotal > 0 ? (orderDiscount / subtotal) * 100 : 0;
  const total = Math.max(0, subtotal - orderDiscount);
  const perInstallment = installments > 0 ? total / installments : 0;

  const maxInstallments = useMemo(() => {
    if (!paymentRules || paymentRules.min_installment_value <= 0 || total <= 0) return 99;
    return Math.max(1, Math.floor(total / paymentRules.min_installment_value));
  }, [paymentRules, total]);

  const maxIntervalDays = useMemo(() => {
    if (!paymentRules) return 365;
    if (installments === 1) {
      return paymentRules.single_payment_max_days > 0 ? paymentRules.single_payment_max_days : 365;
    }
    const caps: number[] = [];
    if (paymentRules.max_term_days > 0) {
      caps.push(Math.max(1, Math.floor(paymentRules.max_term_days / installments)));
    }
    if (paymentRules.max_interval_days > 0) {
      caps.push(paymentRules.max_interval_days);
    }
    return caps.length > 0 ? Math.min(...caps) : 365;
  }, [paymentRules, installments]);

  useEffect(() => {
    if (intervalDays > maxIntervalDays) setIntervalDays(maxIntervalDays);
  }, [maxIntervalDays, intervalDays]);

  const paymentError = useMemo(
    () => validatePayment(paymentRules, { total, installments, interval_days: intervalDays }),
    [paymentRules, total, installments, intervalDays],
  );

  const paymentHint = useMemo(() => {
    if (!paymentRules) return null;
    const tips: string[] = [];
    if (paymentRules.min_installment_value > 0) tips.push(`Mínimo por parcela: ${brl.format(paymentRules.min_installment_value)}`);
    if (installments === 1 && paymentRules.single_payment_max_days > 0) tips.push(`Prazo máx. à vista: ${paymentRules.single_payment_max_days} dias`);
    if (installments > 1 && paymentRules.max_term_days > 0) tips.push(`Prazo total máx.: ${paymentRules.max_term_days} dias`);
    if (installments > 1 && paymentRules.max_interval_days > 0) tips.push(`Intervalo máx.: ${paymentRules.max_interval_days} dias`);
    return tips.length ? tips.join(" • ") : null;
  }, [paymentRules, installments]);



  const changeDiscountType = (type: "percent" | "currency") => {
    if (type === discountType) return;
    const converted = type === "percent"
      ? subtotal > 0 ? (Math.min(discount, subtotal) / subtotal) * 100 : 0
      : subtotal > 0 ? (Math.min(discount, subtotal) / 100) * subtotal : 0;
    setDiscount(converted);
    setDiscountType(type);
  };

  const setOrderDiscount = (value: number) => {
    const safe = Math.max(0, value);
    setDiscount(discountType === "percent"
      ? subtotal > 0 ? (Math.min(safe, 100) / 100) * subtotal : 0
      : Math.min(safe, subtotal));
  };

  const priceMultiplier = useMemo(() => {
    if (!selectedPriceList) return 1;
    const percent = Number(selectedPriceList.adjustment_percent) / 100;
    return selectedPriceList.adjustment_type === "DECREASE" ? 1 - percent : 1 + percent;
  }, [selectedPriceList]);
  const priceFor = (base: number, productId?: string) => {
    const override = productId ? priceOverrides[productId] : undefined;
    return override ?? Math.round((Math.max(0, base * priceMultiplier) + Number.EPSILON) * 100) / 100;
  };

  const addProduct = (p: Product, qty = 1) => {
    const basePrice = priceFor(Number(p.price), p.id);
    setCart((prev) => {
      const found = prev.find((i) => i.product_id === p.id);
      if (found) return prev.map((i) => i.product_id === p.id ? { ...i, quantity: i.quantity + qty } : i);
      return [...prev, { product_id: p.id, product_name: p.name, product_sku: p.sku, quantity: qty, price: basePrice, basePrice, discountPct: 0 }];
    });
    toast.success(`${p.name} adicionado`);
  };

  const closeAndBack = () => {
    setOpen(false);
    setTimeout(() => navigate({ to: "/app/$slug/orders", params: { slug } }), 120);
  };

  const handleSave = async () => {
    if (cart.length === 0) return toast.error("Adicione ao menos um item.");
    setSaving(true);
    try {
      await update({
        data: {
          id: orderId,
          discount: orderDiscount,
          installments,
          interval_days: intervalDays,
          
          notes: notes.trim() || null,
          expected_delivery: expectedDelivery || null,
          items: cart.map((item) => ({
            product_id: item.product_id,
            product_name: item.product_name,
            product_sku: item.product_sku,
            quantity: item.quantity,
            price: item.price,
            discount_pct: item.discountPct,
          })),
        },
      });
      toast.success("Orçamento atualizado.");
      navigate({ to: "/app/$slug/orders", params: { slug } });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) closeAndBack(); }}>
      <DialogContent className="flex h-[100dvh] w-screen max-w-none flex-col gap-0 rounded-none border-0 bg-[#f2f2f7]/95 p-0 backdrop-blur-xl sm:h-auto sm:max-h-[90vh] sm:max-w-4xl sm:rounded-[22px] sm:border sm:bg-background/95">
        <DialogHeader className="shrink-0 space-y-1 border-b border-black/[0.06] bg-white/75 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))] backdrop-blur-xl sm:px-6 sm:pt-5">
          <DialogTitle className="text-[19px] font-semibold tracking-[-0.02em] sm:text-xl">
            Editar orçamento {quoteNumber ? `#${quoteNumber}` : ""}
          </DialogTitle>
          <p className="truncate text-xs text-muted-foreground sm:text-sm">Cliente: {customerName || "—"}</p>
        </DialogHeader>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 pb-3 pt-3 sm:max-h-[65vh] sm:px-6 sm:pb-2">

          {loading ? (
            <p className="py-10 text-center text-sm text-muted-foreground">Carregando…</p>
          ) : (
            <>
              {/* Itens */}
              <div className="space-y-3 rounded-[18px] border border-black/[0.06] bg-white/90 p-3 shadow-[0_1px_8px_rgba(0,0,0,0.04)] sm:p-4">
                {/* Busca de produtos */}
                <div className="sticky top-0 z-10 -mx-3 -mt-3 space-y-2 rounded-t-xl border-b border-border bg-muted/60 px-3 py-3 backdrop-blur supports-[backdrop-filter]:bg-muted/40 sm:relative sm:top-auto sm:mx-0 sm:mt-0 sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                    <div className="relative flex-1">
                      {searching ? (
                        <Loader2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
                      ) : (
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      )}
                      <Input
                        value={productQuery}
                        onChange={(e) => setProductQuery(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Escape") setProductQuery(""); }}
                        placeholder="Buscar por nome, SKU, marca ou categoria..."
                        className="h-10 bg-background pl-9 pr-9"
                        autoComplete="off"
                        inputMode="search"
                      />
                      {productQuery && (
                        <button
                          type="button"
                          onClick={() => setProductQuery("")}
                          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                          aria-label="Limpar busca"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    <label className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground sm:text-sm">
                      <input
                        type="checkbox"
                        checked={showOutOfStock}
                        onChange={(e) => setShowOutOfStock(e.target.checked)}
                        className="h-4 w-4 rounded border-border"
                      />
                      Incluir esgotados
                    </label>
                  </div>

                  {productQuery.trim().length >= 2 && (
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>
                        {searching
                          ? "Buscando..."
                          : productResults.length === 0
                            ? "Nenhum resultado"
                            : `${productResults.length} resultado${productResults.length > 1 ? "s" : ""}${productResults.length === 50 ? " (refine para ver mais)" : ""}`}
                      </span>
                      {!searching && productResults.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setProductQuery("")}
                          className="font-medium text-primary hover:underline"
                        >
                          Fechar
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {productQuery.trim().length >= 2 && !searching && productResults.length === 0 && (
                  <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border bg-background p-6 text-center">
                    <PackageSearch className="h-8 w-8 text-muted-foreground" />
                    <p className="text-sm font-medium">Nenhum produto encontrado</p>
                    <p className="text-xs text-muted-foreground">
                      Tente outro termo{!showOutOfStock ? " ou marque \"Incluir esgotados\"" : ""}.
                    </p>
                  </div>
                )}

                {productQuery.trim().length >= 2 && productResults.length > 0 && (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
                    {productResults.map((p) => (
                      <ProductCard
                        key={p.id}
                        product={{ ...p, price: priceFor(Number(p.price), p.id) }}
                        mode="quote"
                        notifyCompanyId={currentCompanyId ?? undefined}
                        onAdd={(qty) => addProduct(p, qty)}
                        onNotify={async (qty, contact) => {
                          if (!currentCompanyId) return;
                          if (!contact?.customer_id) {
                            toast.error("Selecione o cliente interessado.");
                            return;
                          }
                          const { error } = await supabase.from("product_demands").insert({
                            company_id: currentCompanyId,
                            product_id: p.id,
                            product_name: p.name,
                            requested_qty: qty,
                            source: "crm",
                            requester_name: contact.name,
                            requester_whatsapp: contact.whatsapp || null,
                            requester_contact: contact.customer_id,
                          });
                          if (error) toast.error(error.message);
                          else toast.success(`Demanda registrada para ${contact.name}.`);
                        }}
                      />
                    ))}
                  </div>
                )}


                {cart.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border bg-background p-6 text-center text-sm text-muted-foreground">
                    Nenhum item no pedido.
                  </p>
                ) : (
                  <div className="overflow-hidden rounded-lg border border-border bg-background">
                    {/* Mobile: cards */}
                    <ul className="divide-y divide-border sm:hidden">
                      {cart.map((i, idx) => (
                        <li key={idx} className="space-y-2 p-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium">{i.product_name}</p>
                              <p className="truncate text-xs text-muted-foreground">{i.product_sku ?? "—"}</p>
                            </div>
                            <button
                              onClick={() => setCart((prev) => prev.filter((_, k) => k !== idx))}
                              className="shrink-0 rounded-md p-1.5 text-destructive hover:bg-destructive/10"
                              aria-label="Remover item"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <div>
                              <Label className="mb-1 block text-[10px] uppercase tracking-wide text-muted-foreground">Qtd</Label>
                              <NumberInput integer min={1} emptyValue={1} value={i.quantity}
                                onValueChange={(v) => setCart((prev) => prev.map((x, k) => k === idx ? { ...x, quantity: Math.max(1, v) } : x))}
                                className="h-9 text-center" />
                            </div>
                            <div>
                              <Label className="mb-1 block text-[10px] uppercase tracking-wide text-muted-foreground">Desc. %</Label>
                              <NumberInput min={0} max={100} emptyValue={0} value={i.discountPct}
                                disabled={!canApplyDiscounts || !allowItemDiscount}
                                onValueChange={(v) => {
                                  const pct = Math.min(100, Math.max(0, v));
                                  setCart((prev) => prev.map((x, k) => k === idx ? { ...x, discountPct: pct, price: +(x.basePrice * (1 - pct / 100)).toFixed(2) } : x));
                                }}
                                className="h-9 text-center" />
                            </div>
                            <div>
                              <Label className="mb-1 block text-[10px] uppercase tracking-wide text-muted-foreground">Preço</Label>
                              <div className="flex h-9 items-center justify-end rounded-md border border-input bg-muted/30 px-2 text-sm">
                                {i.discountPct > 0 ? (
                                  <div className="flex flex-col items-end leading-tight">
                                    <span className="text-[10px] text-muted-foreground line-through">{brl.format(i.basePrice)}</span>
                                    <span className="font-medium">{brl.format(i.price)}</span>
                                  </div>
                                ) : (
                                  <span>{brl.format(i.price)}</span>
                                )}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center justify-between border-t border-border pt-2 text-sm">
                            <span className="text-muted-foreground">Subtotal</span>
                            <span className="font-semibold">{brl.format(i.quantity * i.price)}</span>
                          </div>
                        </li>
                      ))}
                    </ul>

                    {/* Desktop/tablet: table */}
                    <table className="hidden w-full text-sm sm:table">
                      <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
                        <tr>
                          <th className="px-2 py-2 text-left">Produto</th>
                          <th className="w-20 px-2 py-2 text-center">Qtd</th>
                          <th className="w-24 px-2 py-2 text-right">Preço</th>
                          <th className="w-24 px-2 py-2 text-center">Desc. %</th>
                          <th className="w-28 px-2 py-2 text-right">Subtotal</th>
                          <th className="w-8" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {cart.map((i, idx) => (
                          <tr key={idx}>
                            <td className="px-2 py-2">
                              <p className="font-medium">{i.product_name}</p>
                              <p className="text-xs text-muted-foreground">{i.product_sku ?? "—"}</p>
                            </td>
                            <td className="px-2 py-2">
                              <NumberInput integer min={1} emptyValue={1} value={i.quantity}
                                onValueChange={(v) => setCart((prev) => prev.map((x, k) => k === idx ? { ...x, quantity: Math.max(1, v) } : x))}
                                className="h-8 text-center" />
                            </td>
                            <td className="px-2 py-2 text-right">
                              {i.discountPct > 0 ? (
                                <div className="flex flex-col items-end leading-tight">
                                  <span className="text-xs text-muted-foreground line-through">{brl.format(i.basePrice)}</span>
                                  <span className="font-medium">{brl.format(i.price)}</span>
                                </div>
                              ) : (
                                <span>{brl.format(i.price)}</span>
                              )}
                            </td>
                            <td className="px-2 py-2">
                              <NumberInput min={0} max={100} emptyValue={0} value={i.discountPct}
                                disabled={!canApplyDiscounts || !allowItemDiscount}
                                onValueChange={(v) => {
                                  const pct = Math.min(100, Math.max(0, v));
                                  setCart((prev) => prev.map((x, k) => k === idx ? { ...x, discountPct: pct, price: +(x.basePrice * (1 - pct / 100)).toFixed(2) } : x));
                                }}
                                className="h-8 text-center" />
                            </td>
                            <td className="px-2 py-2 text-right font-medium">{brl.format(i.quantity * i.price)}</td>
                            <td className="px-2 py-2">
                              <button onClick={() => setCart((prev) => prev.filter((_, k) => k !== idx))} className="text-destructive hover:opacity-70">
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

              </div>

              {/* Pagamento / extras */}
              <div className="space-y-4 rounded-[18px] border border-black/[0.06] bg-white/90 p-3 shadow-[0_1px_8px_rgba(0,0,0,0.04)] sm:p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label className="mb-1.5 block text-sm">Desconto no orçamento</Label>
                    <div className="mb-2 grid grid-cols-2 rounded-lg bg-muted p-1">
                      <button
                        type="button"
                        onClick={() => changeDiscountType("percent")}
                        disabled={!canApplyDiscounts || !allowOrderDiscount}
                        className={cn(
                          "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                          discountType === "percent" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        Percentual (%)
                      </button>
                      <button
                        type="button"
                        onClick={() => changeDiscountType("currency")}
                        disabled={!canApplyDiscounts || !allowOrderDiscount}
                        className={cn(
                          "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                          discountType === "currency" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        Valor (R$)
                      </button>
                    </div>
                    <NumberInput
                      min={0}
                      max={discountType === "percent" ? 100 : subtotal}
                      emptyValue={0}
                      value={discountType === "percent" ? orderDiscountPercent : orderDiscount}
                      className="bg-background"
                      disabled={!canApplyDiscounts || !allowOrderDiscount}
                      title={canApplyDiscounts && allowOrderDiscount ? "Desconto autorizado" : "Desconto não autorizado para este usuário ou lista"}
                      onValueChange={setOrderDiscount}
                    />
                    <p className="mt-1 text-xs text-muted-foreground">
                      {discountType === "percent"
                        ? `Equivale a ${brl.format(orderDiscount)}.`
                        : subtotal > 0 ? `Equivale a ${orderDiscountPercent.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%.` : "Informe o subtotal para calcular o percentual."}
                    </p>
                  </div>
                  <div>
                    <Label className="mb-1.5 block text-sm">
                      Nº de parcelas{paymentRules ? ` (máx ${maxInstallments}x)` : ""}
                    </Label>
                    <NumberInput integer min={1} max={maxInstallments} emptyValue={1} value={installments} className="bg-background"
                      onValueChange={(v) => setInstallments(Math.max(1, Math.min(maxInstallments, v)))} />
                  </div>
                  <div>
                    <Label className="mb-1.5 block text-sm">
                      Intervalo (dias){paymentRules ? ` (máx ${maxIntervalDays})` : ""}
                    </Label>
                    <NumberInput integer min={0} max={maxIntervalDays} emptyValue={0} value={intervalDays} className="bg-background"
                      onValueChange={(v) => setIntervalDays(Math.max(0, Math.min(maxIntervalDays, v)))} />
                  </div>

                  <div>
                    <Label className="mb-1.5 block text-sm">Previsão de entrega</Label>
                    <Input type="date" value={expectedDelivery} onChange={(e) => setExpectedDelivery(e.target.value)} className="bg-background" />
                  </div>
                </div>

                <div>
                  <Label className="mb-1.5 block text-sm">Observações</Label>
                  <Textarea value={notes} onChange={(e) => setNotes(e.target.value.slice(0, 2000))} rows={3} className="bg-background" />
                </div>

                <div className="rounded-lg border border-border bg-background p-3 text-sm">
                  <div className="flex justify-between"><span>Subtotal</span><span>{brl.format(subtotal)}</span></div>
                  <div className="flex justify-between"><span>Desconto{discountType === "percent" ? ` (${orderDiscountPercent.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%)` : ""}</span><span>− {brl.format(orderDiscount)}</span></div>
                  <div className="mt-1 flex justify-between border-t border-border pt-1 text-base font-bold">
                    <span>Total</span><span>{brl.format(total)}</span>
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {installments}x de <strong>{brl.format(perInstallment)}</strong> a cada {intervalDays} dias
                  </div>
                  {paymentHint && !paymentError && (
                    <p className="mt-2 text-xs text-muted-foreground">{paymentHint}</p>
                  )}
                  {paymentError && (
                    <p className="mt-2 rounded border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
                      <strong>Pagamento fora dos limites:</strong> {paymentError}
                    </p>
                  )}


                </div>
              </div>
            </>
          )}
        </div>

        <DialogFooter className="shrink-0 flex-col-reverse gap-2 border-t border-black/[0.06] bg-white/85 px-4 py-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] backdrop-blur-xl sm:flex-row sm:justify-stretch sm:px-6 sm:py-4">
          <Button variant="ghost" onClick={closeAndBack} className="w-full sm:flex-1">Cancelar</Button>
          <Button onClick={handleSave} disabled={saving || loading || cart.length === 0 || !!paymentError}
            className="w-full bg-emerald-600 hover:bg-emerald-700 sm:flex-1">
            <Check className="mr-2 h-4 w-4" />
            <span className="truncate">
              {saving ? "Salvando..." : `Salvar • ${brl.format(total)}`}
            </span>
          </Button>
        </DialogFooter>

      </DialogContent>
    </Dialog>
  );
}
