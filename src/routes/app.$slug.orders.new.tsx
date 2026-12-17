import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Check, Plus, Search, Trash2, MessageCircle } from "lucide-react";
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
import { createQuote } from "@/lib/quotes.functions";
import { quoteDraft } from "@/lib/cart-storage";
import { brl as brlNumberFormat } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useProductsRealtime } from "@/hooks/use-products-realtime";
import { sharedProductSearch } from "@/lib/product-search.functions";
import { getQuotePricing, getQuoteProductPrices } from "@/lib/commercial-options.functions";

export const Route = createFileRoute("/app/$slug/orders/new")({
  head: () => ({ meta: [{ title: "Novo orçamento — Uvendedor" }] }),
  component: NewQuotePage,
});

const brl = brlNumberFormat;
const roundLocalPrice = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

interface Customer {
  id: string;
  name: string;
  document: string | null;
  phone: string | null;
  trade_name?: string | null;
  address?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  seller_name?: string | null;
  price_list_id?: string | null;
}
interface PriceList { id: string; name: string; is_default: boolean; adjustment_type: string; adjustment_percent: number }
interface Product { id: string; name: string; sku: string | null; price: number | string; brand?: string | null; category?: string | null; stock?: number | null; image_url?: string | null }
interface CartItem { product_id: string | null; product_name: string; product_sku: string | null; quantity: number; price: number; base_price: number; discount_pct: number }

const STEP_LABELS = ["Dados", "Itens", "Resumo"] as const;

function NewQuotePage() {
  const { slug } = Route.useParams();
  const { currentCompanyId, currentMembership, isOwner } = useAuth();
  const navigate = useNavigate();
  const create = useServerFn(createQuote);
  const loadPricing = useServerFn(getQuotePricing);
  const loadProductPrices = useServerFn(getQuoteProductPrices);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [step]);


  // Etapa 1
  const [nextNumber, setNextNumber] = useState<number | null>(null);
  const [orderDate] = useState(() => new Date());
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerResults, setCustomerResults] = useState<Customer[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [priceLists, setPriceLists] = useState<PriceList[]>([]);
  const [priceListId, setPriceListId] = useState<string>("");
  const [priceOverrides, setPriceOverrides] = useState<Record<string, number>>({});
  const [pricingAllowsItemDiscount, setPricingAllowsItemDiscount] = useState(true);
  const [pricingAllowsOrderDiscount, setPricingAllowsOrderDiscount] = useState(true);
  const [newCustOpen, setNewCustOpen] = useState(false);
  const [newCust, setNewCust] = useState({ name: "", phone: "", document: "" });

  // Etapa 2
  const [productQuery, setProductQuery] = useState("");
  const [productResults, setProductResults] = useState<Product[]>([]);
  // Sequências de requisição: garantem que apenas a resposta mais recente
  // (a do último termo digitado) atualize a lista, evitando condições de corrida.
  const customerSearchSeq = useRef(0);
  const productSearchSeq = useRef(0);
  const [searching, setSearching] = useState(false);
  const [showOutOfStock, setShowOutOfStock] = useState(false);
  const [cart, setCart] = useState<CartItem[]>([]);

  // Etapa 3
  const [discount, setDiscount] = useState(0);
  const [discountType, setDiscountType] = useState<"percent" | "currency">("currency");
  const [installments, setInstallments] = useState(1);
  const [intervalDays, setIntervalDays] = useState(30);
  
  const [notes, setNotes] = useState("");
  const [expectedDelivery, setExpectedDelivery] = useState("");
  const [saving, setSaving] = useState(false);

  // Regras de pagamento
  const [paymentRules, setPaymentRules] = useState<{
    min_installment_value: number;
    max_term_days: number;
    single_payment_max_days: number;
    max_interval_days: number;
  } | null>(null);


  useEffect(() => {
    if (!currentCompanyId) return;
    supabase.rpc("next_quote_number", { _company: currentCompanyId }).then(({ data, error }) => {
      if (error) {
        console.error("[orders/new] falha ao gerar o número do orçamento:", error.message);
        toast.error("Não foi possível obter o número do orçamento.");
        return;
      }
      if (data != null) setNextNumber(Number(data));
    });
    const draft = quoteDraft.get(currentCompanyId);
    if (draft.length > 0) {
      setCart((prev) => {
        if (prev.length > 0) return prev;
        return draft.map((d) => ({
          product_id: d.product_id,
          product_name: d.name,
          product_sku: d.sku ?? null,
          quantity: d.qty,
          price: d.price,
          base_price: d.price,
          discount_pct: 0,
        }));
      });
    }
  }, [currentCompanyId]);

  useEffect(() => {
    if (!currentCompanyId) return;
    const q = customerQuery.trim();
    if (q.length < 2) { setCustomerResults([]); return; }
    const safe = q.replace(/[,()]/g, " ");
    const t = setTimeout(() => {
      customerSearchSeq.current += 1;
      const seq = customerSearchSeq.current;
      supabase
        .from("customers")
        .select("id, name, document, phone, trade_name, address, neighborhood, city, seller_name, price_list_id")
        .eq("company_id", currentCompanyId)
        .or(
          [
            `name.ilike.%${safe}%`,
            `trade_name.ilike.%${safe}%`,
            `document.ilike.%${safe}%`,
            `address.ilike.%${safe}%`,
            `neighborhood.ilike.%${safe}%`,
            `city.ilike.%${safe}%`,
            `seller_name.ilike.%${safe}%`,
          ].join(","),
        )
        .order("name")
        .limit(20)
        .then(({ data, error }) => {
          // Só a última requisição (por ordem de digitação) pode atualizar a
          // lista: respostas desatrasadas sobrescreviam resultados novos.
          if (seq !== customerSearchSeq.current) return;
          if (error) {
            console.error("[orders/new] falha ao buscar clientes:", error.message);
            setCustomerResults([]);
            return;
          }
          setCustomerResults((data as Customer[]) ?? []);
        });
    }, 250);
    return () => clearTimeout(t);
  }, [customerQuery, currentCompanyId]);

  // O servidor escolhe a lista autorizada. Vendedores e gerentes não podem trocar
  // por uma redução arbitrária; apenas o proprietário tem essa escolha.
  useEffect(() => {
    if (!currentCompanyId) return;
    let cancelled = false;
    void loadPricing({ data: { companyId: currentCompanyId, customerId: customer?.id ?? null } })
      .then((result) => {
        if (cancelled) return;
        const list = result.priceLists.map((item) => ({ ...item, adjustment_percent: Number(item.adjustment_percent) }));
        setPriceLists(list);
        setPriceListId(result.selectedPriceListId ?? list.find((item) => item.is_default)?.id ?? "");
        setPricingAllowsItemDiscount(result.allowItemDiscount);
        setPricingAllowsOrderDiscount(result.allowOrderDiscount);
        setPaymentRules(result.paymentRules ? {
          min_installment_value: Number(result.paymentRules.min_installment_value) || 0,
          max_term_days: Number(result.paymentRules.max_term_days) || 0,
          single_payment_max_days: Number(result.paymentRules.single_payment_max_days) || 0,
          max_interval_days: Number((result.paymentRules as { max_interval_days?: number }).max_interval_days) || 0,
        } : null);
      })
      .catch(() => {
        if (!cancelled) toast.error("Não foi possível carregar os preços autorizados.");
      });
    return () => { cancelled = true; };
  }, [currentCompanyId, customer?.id, loadPricing]);


  const productsTick = useProductsRealtime(currentCompanyId);

  // Usa sharedProductSearch — mesma lógica da loja virtual: busca por nome, SKU, marca, categoria, descrição e conversões
  useEffect(() => {
    if (!currentCompanyId) return;
    const q = productQuery.trim();
    if (q.length < 2) { setProductResults([]); setSearching(false); return; }
    setSearching(true);
    const t = setTimeout(async () => {
      productSearchSeq.current += 1;
      const seq = productSearchSeq.current;
      try {
        const results = await sharedProductSearch(currentCompanyId, q, {
          hideHidden: true,
          stockFilter: showOutOfStock ? "all" : "available",
        });
        if (seq !== productSearchSeq.current) return;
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
      } catch (error) {
        console.error("[orders/new] falha ao buscar produtos:", error);
        if (seq === productSearchSeq.current) {
          setProductResults([]);
          toast.error("Não foi possível buscar os produtos.");
        }
      } finally {
        if (seq === productSearchSeq.current) setSearching(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [productQuery, currentCompanyId, showOutOfStock, productsTick]);

  // Chave estável dos produtos precificados (mesmo conjunto => mesma chave),
  // usada tanto no corpo do efeito quanto nas dependências.
  const pricingProductKey = useMemo(() => Array.from(new Set([
    ...productResults.map((product) => product.id),
    ...cart.map((item) => item.product_id).filter((id): id is string => Boolean(id)),
  ])).sort().join("|"), [productResults, cart]);
  const pricingProductIds = useMemo(
    () => (pricingProductKey ? pricingProductKey.split("|") : []),
    [pricingProductKey],
  );

  useEffect(() => {
    if (!currentCompanyId || pricingProductIds.length === 0) {
      setPriceOverrides({});
      return;
    }
    let cancelled = false;
    void loadProductPrices({ data: {
      companyId: currentCompanyId,
      customerId: customer?.id ?? null,
      priceListId: priceListId || null,
      productIds: pricingProductIds,
    } }).then((result) => {
      if (!cancelled) setPriceOverrides(result.prices);
    }).catch(() => {
      if (!cancelled) setPriceOverrides({});
    });
    return () => { cancelled = true; };
  }, [currentCompanyId, customer?.id, priceListId, pricingProductKey, pricingProductIds, loadProductPrices]);


  const itemNet = (i: CartItem) => i.quantity * i.price * (1 - (i.discount_pct || 0) / 100);
  const subtotal = useMemo(() => cart.reduce((s, i) => s + itemNet(i), 0), [cart]);
  const hasItemDiscount = useMemo(() => cart.some((i) => (i.discount_pct || 0) > 0), [cart]);
  const orderDiscount = Math.min(Math.max(0, discount), subtotal);
  const orderDiscountPercent = subtotal > 0 ? (orderDiscount / subtotal) * 100 : 0;
  const total = Math.max(0, subtotal - orderDiscount);
  const perInstallment = installments > 0 ? total / installments : 0;

  // Regras de pagamento — limites
  const maxInstallments = useMemo(() => {
    if (!paymentRules || paymentRules.min_installment_value <= 0 || total <= 0) return 99;
    return Math.max(1, Math.floor(total / paymentRules.min_installment_value));
  }, [paymentRules, total]);

  // Intervalo máximo permitido conforme regras (1x usa single_payment_max_days;
  // 2x+ usa o menor entre max_interval_days e max_term/installments)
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

  // Mantém intervalo sempre dentro do limite quando muda nº de parcelas
  useEffect(() => {
    if (intervalDays > maxIntervalDays) setIntervalDays(maxIntervalDays);
  }, [maxIntervalDays, intervalDays]);

  const paymentError = useMemo(() => {
    if (!paymentRules) return null;
    if (installments > 1 && installments > maxInstallments) {
      return `Máximo de ${maxInstallments}x (valor mínimo por parcela: ${brl.format(paymentRules.min_installment_value)}).`;
    }
    return null;
  }, [paymentRules, installments, maxInstallments]);

  // Datas de vencimento das parcelas
  const dueDates = useMemo(() => {
    const dates: Date[] = [];
    for (let i = 1; i <= installments; i++) {
      const d = new Date(orderDate);
      d.setDate(d.getDate() + intervalDays * i);
      dates.push(d);
    }
    return dates;
  }, [orderDate, installments, intervalDays]);


  const selectedList = useMemo(() => priceLists.find((p) => p.id === priceListId) ?? null, [priceLists, priceListId]);
  const priceMultiplier = useMemo(() => {
    if (!selectedList || !selectedList.adjustment_percent) return 1;
    const pct = Number(selectedList.adjustment_percent) / 100;
    return selectedList.adjustment_type === "DECREASE" ? 1 - pct : 1 + pct;
  }, [selectedList]);

  const priceFor = (base: number, productId?: string | null) => {
    const override = productId ? priceOverrides[productId] : undefined;
    if (override !== undefined) return override;
    return isOwner ? Math.round((Math.max(0, base * priceMultiplier) + Number.EPSILON) * 100) / 100 : roundLocalPrice(base);
  };

  const isDefaultList = !selectedList || !!selectedList?.is_default;
  const isReductionList = selectedList?.adjustment_type === "DECREASE" && Number(selectedList?.adjustment_percent) > 0;
  const canApplyDiscounts = isOwner || currentMembership?.is_manager === true;
  const allowItemDiscount = canApplyDiscounts && (isOwner ? isDefaultList && !isReductionList : pricingAllowsItemDiscount);
  const allowOrderDiscount = canApplyDiscounts && (isOwner ? !isReductionList : pricingAllowsOrderDiscount);

  // Reprecifica itens do carrinho quando troca a lista de preço
  useEffect(() => {
    setCart((prev) => prev.map((i) => ({
      ...i,
      price: priceFor(i.base_price, i.product_id),
      discount_pct: allowItemDiscount ? i.discount_pct : 0,
    })));
    if (!allowOrderDiscount) setDiscount(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priceMultiplier, priceOverrides, allowItemDiscount, allowOrderDiscount]);

  const setItemDiscount = (idx: number, pct: number) => {
    const clamped = Math.max(0, Math.min(100, pct));
    setCart((prev) => prev.map((x, k) => k === idx ? { ...x, discount_pct: clamped } : x));
    if (clamped > 0) setDiscount(0);
  };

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
    const monetaryDiscount = discountType === "percent"
      ? subtotal > 0 ? (Math.min(safe, 100) / 100) * subtotal : 0
      : Math.min(safe, subtotal);
    setDiscount(monetaryDiscount);
    if (monetaryDiscount > 0) {
      setCart((prev) => prev.map((x) => x.discount_pct ? { ...x, discount_pct: 0 } : x));
    }
  };

  const addProduct = (p: Product, qty = 1) => {
    const base = Number(p.price);
    const authorizedPrice = priceFor(base, p.id);
    setCart((prev) => {
      const found = prev.find((i) => i.product_id === p.id);
      if (found) return prev.map((i) => i.product_id === p.id ? { ...i, quantity: i.quantity + qty } : i);
      return [...prev, { product_id: p.id, product_name: p.name, product_sku: p.sku, quantity: qty, price: authorizedPrice, base_price: base, discount_pct: 0 }];
    });
    toast.success(`${p.name} adicionado`);
  };

  const createQuickCustomer = async () => {
    if (!currentCompanyId) return;
    if (!newCust.name.trim()) return toast.error("Informe o nome.");
    const { data, error } = await supabase
      .from("customers")
      .insert({
        company_id: currentCompanyId,
        name: newCust.name.trim(),
        phone: newCust.phone.trim() || null,
        document: newCust.document.trim() || null,
      })
      .select("id, name, document, phone")
      .single();
    if (error) return toast.error(error.message);
    setCustomer(data as Customer);
    setNewCustOpen(false);
    setNewCust({ name: "", phone: "", document: "" });
    toast.success("Cliente criado.");
  };

  const canNext = (step === 1 && !!customer) || (step === 2 && cart.length > 0);

  const closeAndBack = () => {
    navigate({ to: "/app/$slug/orders", params: { slug } });
  };

  const handleConfirm = async () => {
    if (!currentCompanyId || !customer || cart.length === 0) return;
    setSaving(true);
    try {
      const res = await create({
        data: {
          company_id: currentCompanyId,
          customer_id: customer.id,
          customer_name: customer.name,
          price_list_id: priceListId || null,
          discount: orderDiscount,
          installments,
          interval_days: intervalDays,
          
          notes: notes.trim() || null,
          expected_delivery: expectedDelivery || null,
          items: cart.map((i) => ({
            product_id: i.product_id,
            product_name: i.product_name,
            product_sku: i.product_sku,
            quantity: i.quantity,
            price: i.price * (1 - (i.discount_pct || 0) / 100),
            discount_pct: i.discount_pct || 0,
          })),
        },
      });
      toast.success(`Orçamento #${res.number} criado.`);
      if (currentCompanyId) quoteDraft.clear(currentCompanyId);
      // No celular/tablet a página de Vendas abre no menu de atalhos; sinalizamos
      // para ela abrir direto a lista de orçamentos, já mostrando o novo item.
      try {
        sessionStorage.setItem("uv:orders-open-list", "1");
      } catch {
        /* armazenamento indisponível: segue o fluxo normal */
      }
      navigate({ to: "/app/$slug/orders", params: { slug } });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const buildSummaryText = () => {
    const lines = [
      `*Orçamento${nextNumber ? " #" + nextNumber : ""}*`,
      `Cliente: ${customer?.name ?? "—"}`,
      `Data: ${orderDate.toLocaleDateString("pt-BR")}`,
      "",
      "*Itens:*",
      ...cart.map((i) => `• ${i.quantity}x ${i.product_name} — ${brl.format(i.quantity * i.price)}`),
      "",
      `Subtotal: ${brl.format(subtotal)}`,
      `Desconto${discountType === "percent" ? ` (${orderDiscountPercent.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%)` : ""}: ${brl.format(orderDiscount)}`,
      `*Total: ${brl.format(total)}*`,
      `${installments}x de ${brl.format(perInstallment)} a cada ${intervalDays} dias`,
      "",
      "*Vencimentos:*",
      ...dueDates.map((d, idx) => `${idx + 1}ª — ${d.toLocaleDateString("pt-BR")}: ${brl.format(perInstallment)}`),
    ];
    if (expectedDelivery) lines.push("", `Previsão de entrega: ${new Date(expectedDelivery).toLocaleDateString("pt-BR")}`);
    
    if (notes.trim()) lines.push("", `Observações: ${notes.trim()}`);
    return lines.join("\n");
  };

  const downloadPdf = async () => {
    // jsPDF só é baixado quando o usuário realmente exporta o orçamento.
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF();
    const text = buildSummaryText().replace(/\*/g, "");
    doc.setFontSize(11);
    doc.text(text.split("\n"), 14, 18);
    doc.save(`orcamento${nextNumber ? "-" + nextNumber : ""}.pdf`);
  };

  const sendWhatsapp = async () => {
    if (!customer) return toast.error("Selecione um cliente.");
    await downloadPdf();
    const phone = (customer.phone ?? "").replace(/\D/g, "");
    const url = `https://wa.me/${phone}?text=${encodeURIComponent(buildSummaryText())}`;
    window.open(url, "_blank", "noopener");
    toast.success("PDF baixado. Anexe-o no WhatsApp aberto.");
  };

  return (
    <div className="flex min-h-[80vh] flex-col bg-background">
      <header className="space-y-2 border-b border-border bg-background px-4 pb-3 pt-4 sm:px-6 sm:pt-5">
        <Link
          to="/app/$slug/orders"
          params={{ slug }}
          aria-label="Voltar para Vendas"
          className="hidden items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground lg:inline-flex"
        >
          <ArrowLeft className="h-4 w-4" /> Vendas
        </Link>
        <div className="flex items-center gap-3">
          <Link
            to="/app/$slug/orders"
            params={{ slug }}
            aria-label="Voltar para Vendas"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#0a84ff] text-white shadow-[0_6px_16px_rgba(10,132,255,0.38)] ring-4 ring-[#0a84ff]/15 transition active:scale-90 lg:hidden"
          >
            <ArrowLeft className="h-6 w-6 stroke-[2.6]" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-[19px] font-semibold tracking-[-0.02em] sm:text-xl">Novo orçamento</h1>
            <p className="text-xs text-muted-foreground sm:text-sm">
              Etapa {step} de 3 — {STEP_LABELS[step - 1]}
            </p>
          </div>
        </div>
      </header>

        {/* Progresso compacto (mobile) */}
        <div className="mx-auto flex w-full max-w-4xl items-center gap-1.5 px-4 pb-3 sm:hidden">
          {STEP_LABELS.map((_, idx) => {
            const n = (idx + 1) as 1 | 2 | 3;
            const reached = step >= n;
            return (
              <div
                key={idx}
                className={cn(
                  "h-1.5 flex-1 rounded-full transition-colors",
                  reached ? "bg-emerald-600" : "bg-muted",
                )}
              />
            );
          })}
        </div>

        {/* Stepper em pílulas (desktop) */}
        <div className="mx-auto hidden w-full max-w-4xl items-center gap-2 px-6 pb-4 sm:flex">
          {STEP_LABELS.map((label, idx) => {
            const n = (idx + 1) as 1 | 2 | 3;
            const active = step === n;
            const done = step > n;
            return (
              <div key={label} className="flex flex-1 items-center gap-2">
                <div
                  className={cn(
                    "flex items-center gap-2 rounded-full px-3 py-1.5 text-sm transition-colors",
                    active && "bg-emerald-600 text-white",
                    done && "bg-emerald-100 text-emerald-700",
                    !active && !done && "bg-muted text-muted-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "grid h-5 w-5 place-items-center rounded-full text-xs font-bold",
                      active && "bg-white/20 text-white",
                      done && "bg-emerald-600 text-white",
                      !active && !done && "bg-background text-muted-foreground",
                    )}
                  >
                    {done ? <Check className="h-3 w-3" /> : n}
                  </span>
                  <span className="font-medium">{label}</span>
                </div>
                {n < 3 && <div className="h-px flex-1 bg-border" />}
              </div>
            );
          })}
        </div>

        <div ref={scrollRef} className="mx-auto w-full max-w-4xl flex-1 px-4 py-4 sm:px-6">

          {/* Etapa 1 */}
          {step === 1 && (
            <div className="space-y-4 rounded-[18px] border border-black/[0.06] bg-white/90 p-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
              <div>
                <Label className="mb-1.5 block text-sm">Cliente</Label>
                {customer ? (
                  <div className="flex items-start justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{customer.name}</p>
                      {customer.trade_name && (
                        <p className="text-xs text-muted-foreground">Fantasia: {customer.trade_name}</p>
                      )}
                      <p className="text-xs text-muted-foreground">
                        {[customer.document, customer.phone].filter(Boolean).join(" • ") || "—"}
                      </p>
                      {(customer.address || customer.neighborhood || customer.city) && (
                        <p className="text-xs text-muted-foreground">
                          {[customer.address, customer.neighborhood, customer.city].filter(Boolean).join(", ")}
                        </p>
                      )}
                      {customer.seller_name && (
                        <p className="text-xs text-muted-foreground">Vendedor: {customer.seller_name}</p>
                      )}
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => setCustomer(null)}>Trocar</Button>
                  </div>
                ) : (
                  <div className="relative">
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          value={customerQuery}
                          onChange={(e) => setCustomerQuery(e.target.value)}
                          placeholder="Buscar por razão social, fantasia, CNPJ, endereço, bairro, cidade ou vendedor"
                          className="bg-background pl-9"
                        />
                      </div>
                      <Button variant="outline" size="sm" onClick={() => setNewCustOpen(true)}>
                        <Plus className="mr-1 h-4 w-4" /> Novo
                      </Button>
                    </div>
                    {customerResults.length > 0 && (
                      <ul className="absolute left-0 right-0 z-20 mt-1 max-h-72 overflow-y-auto rounded-lg border border-border bg-popover shadow-md">
                        {customerResults.map((c) => (
                          <li key={c.id}>
                            <button
                              onClick={() => { setCustomer(c); setCustomerQuery(""); setCustomerResults([]); }}
                              className="block w-full px-3 py-2 text-left text-sm hover:bg-muted"
                            >
                              <p className="font-medium">{c.name}</p>
                              {c.trade_name && (
                                <p className="text-xs text-muted-foreground">Fantasia: {c.trade_name}</p>
                              )}
                              <p className="text-xs text-muted-foreground">
                                {[c.document, c.phone].filter(Boolean).join(" • ") || "—"}
                              </p>
                              {(c.address || c.neighborhood || c.city) && (
                                <p className="text-xs text-muted-foreground">
                                  {[c.address, c.neighborhood, c.city].filter(Boolean).join(", ")}
                                </p>
                              )}
                              {c.seller_name && (
                                <p className="text-xs text-muted-foreground">Vendedor: {c.seller_name}</p>
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label className="mb-1.5 block text-sm">Nº orçamento</Label>
                  <Input value={nextNumber ?? ""} disabled className="bg-background" />
                </div>
                <div>
                  <Label className="mb-1.5 block text-sm">Data</Label>
                  <Input value={orderDate.toLocaleDateString("pt-BR")} disabled className="bg-background" />
                </div>
                <div>
                  <Label className="mb-1.5 block text-sm">Lista de preço</Label>
                  {isOwner ? (
                    <select
                      value={priceListId}
                      onChange={(e) => setPriceListId(e.target.value)}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <option value="">Padrão</option>
                      {priceLists.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}{p.is_default ? " (padrão)" : ""}
                          {p.adjustment_percent ? ` · ${p.adjustment_type === "DECREASE" ? "−" : "+"}${Number(p.adjustment_percent)}%` : ""}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input value="Definida pelo proprietário" disabled className="bg-background opacity-70" />
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Etapa 2 */}
          {step === 2 && (
            <>
            <div className="space-y-4 rounded-[18px] border border-black/[0.06] bg-white/90 p-4 pb-20 shadow-[0_1px_8px_rgba(0,0,0,0.04)] md:pb-4">

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                    placeholder="Buscar por nome, SKU, marca ou categoria..."
                    className="bg-background pl-9"
                  />
                </div>
                <label className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={showOutOfStock}
                    onChange={(e) => setShowOutOfStock(e.target.checked)}
                    className="h-4 w-4 rounded border-border"
                  />
                  Incluir esgotados
                </label>
              </div>

              {productQuery.trim().length < 2 ? (
                <p className="rounded-lg border border-dashed border-border bg-background p-6 text-center text-sm text-muted-foreground">
                  Digite ao menos 2 caracteres para buscar produtos.
                </p>
              ) : productResults.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border bg-background p-6 text-center text-sm text-muted-foreground">
                  Nenhum produto encontrado{!showOutOfStock ? " em estoque. Marque \"Incluir esgotados\" para ver itens em falta." : "."}
                </p>
              ) : (
                <>
                  {selectedList && (
                    <p className="text-xs text-muted-foreground">
                      Preços exibidos conforme a lista <span className="font-medium text-foreground">{selectedList.name}</span>
                      {selectedList.adjustment_percent ? ` (${selectedList.adjustment_type === "DECREASE" ? "−" : "+"}${Number(selectedList.adjustment_percent)}%)` : ""}.
                    </p>
                  )}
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
                </>
              )}


              {cart.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border bg-background p-6 text-center text-sm text-muted-foreground">
                  Adicione produtos ao orçamento.
                </p>
              ) : (
                <div className="overflow-hidden rounded-lg border border-border bg-background">
                  {/* Lista em cards (mobile) */}
                  <ul className="divide-y divide-border md:hidden">
                    {cart.map((i, idx) => (
                      <li key={idx} className="space-y-3 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="line-clamp-2 text-sm font-medium leading-snug">{i.product_name}</p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {i.product_sku ?? "—"} · Unit. {brl.format(i.price)}
                            </p>
                          </div>
                          <button
                            aria-label="Remover item"
                            onClick={() => setCart((prev) => prev.filter((_, k) => k !== idx))}
                            className="shrink-0 rounded-md p-2 text-destructive hover:bg-destructive/10"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                        <div className="grid grid-cols-3 gap-3">
                          <div>
                            <Label className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Qtd</Label>
                            <NumberInput
                              integer
                              min={1}
                              emptyValue={1}
                              value={i.quantity}
                              onValueChange={(v) => setCart((prev) => prev.map((x, k) => k === idx ? { ...x, quantity: Math.max(1, v) } : x))}
                              className="h-11 text-center text-base"
                            />
                          </div>
                          <div>
                            <Label className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Desc. %</Label>
                            <NumberInput
                              min={0}
                              max={100}
                              emptyValue={0}
                              value={i.discount_pct || 0}
                              disabled={!allowItemDiscount}
                              onValueChange={(v) => setItemDiscount(idx, v)}
                              className="h-11 text-right text-base"
                            />
                          </div>
                          <div>
                            <Label className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Subtotal</Label>
                            <div className="flex h-11 items-center justify-end text-sm font-semibold">
                              {brl.format(itemNet(i))}
                            </div>
                          </div>
                        </div>
                      </li>

                    ))}
                    <li className="flex items-center justify-between bg-muted/40 px-3 py-2">
                      <span className="text-sm font-medium">Subtotal</span>
                      <span className="text-sm font-bold">{brl.format(subtotal)}</span>
                    </li>
                  </ul>

                  {/* Tabela (desktop) */}
                  <table className="hidden w-full text-sm md:table">
                    <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-2 py-2 text-left">Produto</th>
                        <th className="w-20 px-2 py-2 text-center">Qtd</th>
                        <th className="w-28 px-2 py-2 text-right">Preço</th>
                        <th className="w-24 px-2 py-2 text-right">Desc. %</th>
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
                          <td className="px-2 py-2 text-right">{brl.format(i.price)}</td>
                          <td className="px-2 py-2">
                            <NumberInput
                              min={0}
                              max={100}
                              emptyValue={0}
                              value={i.discount_pct || 0}
                              disabled={!allowItemDiscount}
                              title={allowItemDiscount ? "Desconto por item" : "Disponível apenas na lista padrão sem redução."}
                              onValueChange={(v) => setItemDiscount(idx, v)}
                              className="h-8 text-right"
                            />
                          </td>
                          <td className="px-2 py-2 text-right font-medium">{brl.format(itemNet(i))}</td>
                          <td className="px-2 py-2">
                            <button onClick={() => setCart((prev) => prev.filter((_, k) => k !== idx))} className="text-destructive hover:opacity-70">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-muted/30">
                        <td colSpan={4} className="px-2 py-2 text-right text-sm font-medium">Subtotal</td>
                        <td className="px-2 py-2 text-right text-sm font-bold">{brl.format(subtotal)}</td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>



            {cart.length > 0 && (
              <div className="z-10 mt-3 rounded-xl border border-border bg-background/95 px-4 py-2.5 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] backdrop-blur supports-[backdrop-filter]:bg-background/80 md:hidden">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      {cart.reduce((acc, i) => acc + i.quantity, 0)} {cart.reduce((acc, i) => acc + i.quantity, 0) === 1 ? "item" : "itens"}
                    </p>
                    <p className="truncate text-base font-bold text-foreground">{brl.format(subtotal)}</p>
                  </div>
                  <Button
                    size="sm"
                    disabled={!canNext}
                    onClick={() => setStep(3)}
                    className="shrink-0 bg-emerald-600 hover:bg-emerald-700"
                  >
                    Revisar
                  </Button>
                </div>
              </div>
            )}
            </>
          )}


          {/* Etapa 3 */}
          {step === 3 && (
            <div className="space-y-4 rounded-xl border border-border bg-muted/20 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label className="mb-1.5 block text-sm">Desconto no orçamento</Label>
                  <div className="mb-2 grid grid-cols-2 rounded-lg bg-muted p-1">
                    <button
                      type="button"
                      onClick={() => changeDiscountType("percent")}
                      disabled={!allowOrderDiscount}
                      className={cn(
                        "rounded-md px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                        discountType === "percent" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Percentual (%)
                    </button>
                    <button
                      type="button"
                      onClick={() => changeDiscountType("currency")}
                      disabled={!allowOrderDiscount}
                      className={cn(
                        "rounded-md px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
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
                      className="bg-background text-right"
                      disabled={!allowOrderDiscount}
                      title={allowOrderDiscount ? "" : "Lista com redução não permite desconto no pedido."}
                      onValueChange={setOrderDiscount}
                    />
                  <p className="mt-1 text-xs text-muted-foreground">
                    {discountType === "percent"
                      ? `Equivale a ${brl.format(orderDiscount)}.`
                      : subtotal > 0 ? `Equivale a ${orderDiscountPercent.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%.` : "Informe o subtotal para calcular o percentual."}
                  </p>
                  {!allowOrderDiscount && (
                    <p className="mt-1 text-xs text-muted-foreground">Lista com redução: descontos bloqueados.</p>
                  )}
                  {allowOrderDiscount && hasItemDiscount && orderDiscount === 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">Há descontos por item. Ao preencher aqui, eles serão anulados.</p>
                  )}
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
                  <Input type="date" value={expectedDelivery}
                    onChange={(e) => setExpectedDelivery(e.target.value)} className="bg-background" />
                </div>
              </div>

              <div>
                <Label className="mb-1.5 block text-sm">Observações</Label>
                <Textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value.slice(0, 2000))}
                  placeholder="Anotações internas, condições especiais, etc."
                  rows={3}
                  className="bg-background"
                />
              </div>

              {paymentError && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {paymentError}
                </div>
              )}

              <div className="grid gap-3 md:grid-cols-2">
                <div className="flex flex-col rounded-lg border border-border bg-background p-4 text-sm">
                  <p className="mb-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Resumo</p>
                  <div className="flex justify-between py-0.5"><span className="text-muted-foreground">Subtotal</span><span className="font-medium">{brl.format(subtotal)}</span></div>
                  <div className="flex justify-between py-0.5"><span className="text-muted-foreground">Desconto{discountType === "percent" ? ` (${orderDiscountPercent.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%)` : ""}</span><span className="font-medium">− {brl.format(orderDiscount)}</span></div>
                  <div className="mt-2 flex items-baseline justify-between border-t border-border pt-2">
                    <span className="text-sm font-semibold">Total</span>
                    <span className="text-lg font-bold text-emerald-700">{brl.format(total)}</span>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {installments}x de <strong className="text-foreground">{brl.format(perInstallment)}</strong> a cada {intervalDays} dias
                  </p>
                </div>

                <div className="flex flex-col rounded-lg border border-border bg-background p-4 text-sm">
                  <p className="mb-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Vencimentos</p>
                  <ul className="space-y-1.5">
                    {dueDates.map((d, idx) => (
                      <li key={idx} className="flex items-center justify-between gap-3">
                        <span className="text-muted-foreground">{idx + 1}ª parcela</span>
                        <span className="text-right">
                          <span className="block font-medium text-foreground">{d.toLocaleDateString("pt-BR")}</span>
                          <span className="block text-xs text-muted-foreground">{brl.format(perInstallment)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>



            </div>
          )}
        </div>

        <div className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-20 mx-auto flex w-full max-w-4xl flex-col-reverse gap-2 border-t border-border bg-background/95 px-4 py-3 backdrop-blur-xl sm:flex-row sm:px-6 sm:py-4 xl:bottom-0">
          {step < 3 ? (
            <>
              <Button
                disabled={!canNext}
                onClick={() => setStep((s) => (s + 1) as 1 | 2 | 3)}
                className="flex-1 bg-emerald-600 hover:bg-emerald-700"
              >
                Continuar
              </Button>
              <Button variant="ghost" onClick={step === 1 ? closeAndBack : () => setStep((s) => (s - 1) as 1 | 2 | 3)} className="flex-1">
                {step === 1 ? "Cancelar" : "Voltar"}
              </Button>
            </>
          ) : (
            <>
              <Button
                onClick={handleConfirm}
                disabled={saving || cart.length === 0 || !!paymentError}

                className="flex-1 bg-emerald-600 hover:bg-emerald-700"
              >
                <Check className="mr-2 h-4 w-4" /> {saving ? "Salvando..." : "Salvar"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={sendWhatsapp}
                disabled={cart.length === 0 || !customer}
                className="flex-1 border-emerald-600 text-emerald-700 hover:bg-emerald-50"
              >
                <MessageCircle className="mr-2 h-4 w-4" /> Compartilhar
              </Button>
              <Button variant="ghost" onClick={() => setStep(2)} className="flex-1">Voltar</Button>
            </>
          )}
        </div>

        {/* Novo cliente rápido */}
        <Dialog open={newCustOpen} onOpenChange={setNewCustOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader><DialogTitle>Novo cliente rápido</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div>
                <Label className="text-xs">Nome *</Label>
                <Input value={newCust.name} onChange={(e) => setNewCust({ ...newCust, name: e.target.value })} />
              </div>
              <div>
                <Label className="text-xs">Telefone</Label>
                <Input value={newCust.phone} onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })} />
              </div>
              <div>
                <Label className="text-xs">Documento</Label>
                <Input value={newCust.document} onChange={(e) => setNewCust({ ...newCust, document: e.target.value })} />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setNewCustOpen(false)}>Cancelar</Button>
              <Button onClick={createQuickCustomer}>Criar</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
  );
}
