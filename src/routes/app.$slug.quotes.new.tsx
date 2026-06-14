import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, ArrowRight, Check, Plus, Search, Trash2, User, Package, FileText, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { createQuote } from "@/lib/quotes.functions";
import { quoteDraft } from "@/lib/cart-storage";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/$slug/quotes/new")({
  head: () => ({ meta: [{ title: "Novo orçamento — Uvendedor" }] }),
  component: NewQuotePage,
});

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

interface Customer { id: string; name: string; document: string | null; phone: string | null }
interface PriceList { id: string; name: string; is_default: boolean }
interface Product { id: string; name: string; sku: string | null; price: number | string }
interface CartItem { product_id: string | null; product_name: string; product_sku: string | null; quantity: number; price: number }

function NewQuotePage() {
  const { slug } = Route.useParams();
  const { currentCompanyId, user } = useAuth();
  const navigate = useNavigate();
  const create = useServerFn(createQuote);

  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Etapa 1
  const [nextNumber, setNextNumber] = useState<number | null>(null);
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerResults, setCustomerResults] = useState<Customer[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [priceLists, setPriceLists] = useState<PriceList[]>([]);
  const [priceListId, setPriceListId] = useState<string>("");
  const [newCustOpen, setNewCustOpen] = useState(false);
  const [newCust, setNewCust] = useState({ name: "", phone: "", document: "" });

  // Etapa 2
  const [productQuery, setProductQuery] = useState("");
  const [productResults, setProductResults] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);

  // Etapa 3
  const [discount, setDiscount] = useState(0);
  const [installments, setInstallments] = useState(1);
  const [intervalDays, setIntervalDays] = useState(30);
  const [validUntil, setValidUntil] = useState("");
  const [saving, setSaving] = useState(false);

  // Bootstrap
  useEffect(() => {
    if (!currentCompanyId) return;
    supabase.rpc("next_quote_number", { _company: currentCompanyId }).then(({ data }) => {
      if (data != null) setNextNumber(Number(data));
    });
    supabase
      .from("price_lists")
      .select("id, name, is_default")
      .eq("company_id", currentCompanyId)
      .order("is_default", { ascending: false })
      .then(({ data }) => {
        const list = (data as PriceList[]) ?? [];
        setPriceLists(list);
        const def = list.find((p) => p.is_default) ?? list[0];
        if (def) setPriceListId(def.id);
      });
    // Pré-carrega itens vindos da busca de produtos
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
        }));
      });
    }
  }, [currentCompanyId]);

  // Busca cliente
  useEffect(() => {
    if (!currentCompanyId) return;
    const q = customerQuery.trim();
    if (q.length < 2) { setCustomerResults([]); return; }
    const t = setTimeout(() => {
      supabase
        .from("customers")
        .select("id, name, document, phone")
        .eq("company_id", currentCompanyId)
        .or(`name.ilike.%${q}%,document.ilike.%${q}%`)
        .limit(8)
        .then(({ data }) => setCustomerResults((data as Customer[]) ?? []));
    }, 250);
    return () => clearTimeout(t);
  }, [customerQuery, currentCompanyId]);

  // Busca produto
  useEffect(() => {
    if (!currentCompanyId) return;
    const q = productQuery.trim();
    if (q.length < 2) { setProductResults([]); return; }
    const t = setTimeout(() => {
      supabase
        .from("products")
        .select("id, name, sku, price")
        .eq("company_id", currentCompanyId)
        .or(`name.ilike.%${q}%,sku.ilike.%${q}%`)
        .limit(10)
        .then(({ data }) => setProductResults((data as Product[]) ?? []));
    }, 250);
    return () => clearTimeout(t);
  }, [productQuery, currentCompanyId]);

  const subtotal = useMemo(() => cart.reduce((s, i) => s + i.quantity * i.price, 0), [cart]);
  const total = Math.max(0, subtotal - discount);
  const perInstallment = installments > 0 ? total / installments : 0;

  const addProduct = (p: Product) => {
    setCart((prev) => {
      const found = prev.find((i) => i.product_id === p.id);
      if (found) return prev.map((i) => i.product_id === p.id ? { ...i, quantity: i.quantity + 1 } : i);
      return [...prev, { product_id: p.id, product_name: p.name, product_sku: p.sku, quantity: 1, price: Number(p.price) }];
    });
    setProductQuery("");
    setProductResults([]);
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
          discount,
          installments,
          interval_days: intervalDays,
          valid_until: validUntil || null,
          items: cart,
        },
      });
      toast.success(`Orçamento #${res.number} criado.`);
      if (currentCompanyId) quoteDraft.clear(currentCompanyId);
      navigate({ to: "/app/$slug/quotes", params: { slug } });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
      <div className="mb-4 flex items-center justify-between">
        <Link to="/app/$slug/quotes" params={{ slug }} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Orçamentos
        </Link>
        <span className="text-xs text-muted-foreground">
          Nº prévia: <span className="font-mono font-semibold">#{nextNumber ?? "—"}</span>
        </span>
      </div>

      {/* Stepper */}
      <div className="mb-6 grid grid-cols-3 gap-2">
        {[
          { n: 1, label: "Dados", icon: User },
          { n: 2, label: "Itens", icon: Package },
          { n: 3, label: "Resumo", icon: FileText },
        ].map((s) => (
          <div key={s.n} className={cn(
            "flex items-center gap-2 rounded-lg border px-3 py-2 text-sm",
            step === s.n ? "border-primary bg-primary/10 text-primary" :
            step > s.n ? "border-border bg-muted/40 text-muted-foreground" : "border-border bg-background text-muted-foreground"
          )}>
            <span className={cn(
              "grid h-6 w-6 place-items-center rounded-full text-xs font-bold",
              step >= s.n ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
            )}>
              {step > s.n ? <Check className="h-3.5 w-3.5" /> : s.n}
            </span>
            <s.icon className="hidden h-4 w-4 sm:inline" />
            <span className="font-medium">{s.label}</span>
          </div>
        ))}
      </div>

      {/* Etapa 1 */}
      {step === 1 && (
        <div className="space-y-4 rounded-xl border border-border bg-background p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label className="text-xs">Número</Label>
              <Input value={nextNumber ? `#${nextNumber}` : "..."} disabled />
            </div>
            <div>
              <Label className="text-xs">Data</Label>
              <Input value={new Date().toLocaleDateString("pt-BR")} disabled />
            </div>
            <div>
              <Label className="text-xs">Vendedor</Label>
              <Input value={user?.email ?? ""} disabled />
            </div>
          </div>

          <div>
            <Label className="text-xs">Cliente *</Label>
            {customer ? (
              <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2">
                <div>
                  <p className="text-sm font-medium">{customer.name}</p>
                  <p className="text-xs text-muted-foreground">{customer.document ?? customer.phone ?? "—"}</p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => setCustomer(null)}>Trocar</Button>
              </div>
            ) : (
              <div className="relative">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={customerQuery}
                      onChange={(e) => setCustomerQuery(e.target.value)}
                      placeholder="Buscar por nome ou documento..."
                      className="pl-8"
                    />
                  </div>
                  <Button variant="outline" size="sm" onClick={() => setNewCustOpen(true)}>
                    <Plus className="mr-1 h-4 w-4" /> Novo
                  </Button>
                </div>
                {customerResults.length > 0 && (
                  <ul className="mt-1 max-h-56 overflow-y-auto rounded-lg border border-border bg-popover shadow-md">
                    {customerResults.map((c) => (
                      <li key={c.id}>
                        <button
                          onClick={() => { setCustomer(c); setCustomerQuery(""); setCustomerResults([]); }}
                          className="block w-full px-3 py-2 text-left text-sm hover:bg-muted"
                        >
                          <p className="font-medium">{c.name}</p>
                          <p className="text-xs text-muted-foreground">{c.document ?? c.phone ?? "—"}</p>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div>
            <Label className="text-xs">Lista de preços</Label>
            <select
              value={priceListId}
              onChange={(e) => setPriceListId(e.target.value)}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {priceLists.length === 0 && <option value="">Sem listas cadastradas</option>}
              {priceLists.map((p) => (
                <option key={p.id} value={p.id}>{p.name}{p.is_default ? " (padrão)" : ""}</option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Etapa 2 */}
      {step === 2 && (
        <div className="space-y-4 rounded-xl border border-border bg-background p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={productQuery}
              onChange={(e) => setProductQuery(e.target.value)}
              placeholder="Buscar produto por nome ou SKU..."
              className="pl-8"
            />
            {productResults.length > 0 && (
              <ul className="absolute left-0 right-0 z-10 mt-1 max-h-64 overflow-y-auto rounded-lg border border-border bg-popover shadow-md">
                {productResults.map((p) => (
                  <li key={p.id}>
                    <button onClick={() => addProduct(p)} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-muted">
                      <div>
                        <p className="font-medium">{p.name}</p>
                        <p className="text-xs text-muted-foreground">{p.sku ?? "sem SKU"}</p>
                      </div>
                      <span className="text-sm font-semibold">{brl.format(Number(p.price))}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {cart.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Adicione produtos ao orçamento.
            </p>
          ) : (
            <div className="overflow-hidden rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-2 py-2 text-left">Produto</th>
                    <th className="px-2 py-2 text-center w-20">Qtd</th>
                    <th className="px-2 py-2 text-right w-28">Preço</th>
                    <th className="px-2 py-2 text-right w-28">Subtotal</th>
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
                        <Input
                          type="number" min={1}
                          value={i.quantity}
                          onChange={(e) => setCart((prev) => prev.map((x, k) => k === idx ? { ...x, quantity: Math.max(1, parseInt(e.target.value) || 1) } : x))}
                          className="h-8 text-center"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <Input
                          type="number" min={0} step="0.01"
                          value={i.price}
                          onChange={(e) => setCart((prev) => prev.map((x, k) => k === idx ? { ...x, price: Math.max(0, parseFloat(e.target.value) || 0) } : x))}
                          className="h-8 text-right"
                        />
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
                <tfoot>
                  <tr className="bg-muted/30">
                    <td colSpan={3} className="px-2 py-2 text-right text-sm font-medium">Subtotal</td>
                    <td className="px-2 py-2 text-right text-sm font-bold">{brl.format(subtotal)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Etapa 3 */}
      {step === 3 && (
        <div className="space-y-4 rounded-xl border border-border bg-background p-4">
          <div>
            <h3 className="mb-2 text-sm font-semibold">Itens</h3>
            <div className="overflow-hidden rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-2 py-2 text-left">Produto</th>
                    <th className="px-2 py-2 text-center w-16">Qtd</th>
                    <th className="px-2 py-2 text-right w-28">Preço</th>
                    <th className="px-2 py-2 text-right w-28">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {cart.map((i, idx) => (
                    <tr key={idx}>
                      <td className="px-2 py-2">{i.product_name}</td>
                      <td className="px-2 py-2 text-center">{i.quantity}</td>
                      <td className="px-2 py-2 text-right">{brl.format(i.price)}</td>
                      <td className="px-2 py-2 text-right font-medium">{brl.format(i.quantity * i.price)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="text-xs">Desconto (R$)</Label>
              <Input type="number" min={0} step="0.01" value={discount}
                onChange={(e) => setDiscount(Math.max(0, parseFloat(e.target.value) || 0))} />
            </div>
            <div>
              <Label className="text-xs">Validade</Label>
              <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Nº de parcelas</Label>
              <Input type="number" min={1} value={installments}
                onChange={(e) => setInstallments(Math.max(1, parseInt(e.target.value) || 1))} />
            </div>
            <div>
              <Label className="text-xs">Intervalo entre parcelas (dias)</Label>
              <Input type="number" min={0} value={intervalDays}
                onChange={(e) => setIntervalDays(Math.max(0, parseInt(e.target.value) || 0))} />
            </div>
          </div>

          <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
            <div className="flex justify-between"><span>Subtotal</span><span>{brl.format(subtotal)}</span></div>
            <div className="flex justify-between"><span>Desconto</span><span>− {brl.format(discount)}</span></div>
            <div className="mt-1 flex justify-between border-t border-border pt-1 text-base font-bold">
              <span>Total</span><span>{brl.format(total)}</span>
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              {installments}x de <strong>{brl.format(perInstallment)}</strong> a cada {intervalDays} dias
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button onClick={handleConfirm} disabled={saving || cart.length === 0}>
              <Check className="mr-2 h-4 w-4" /> {saving ? "Salvando..." : "Confirmar orçamento"}
            </Button>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span>
                    <Button variant="outline" disabled>
                      <MessageCircle className="mr-2 h-4 w-4" /> Enviar por WhatsApp
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>Em breve</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
        </div>
      )}

      {/* Nav */}
      <div className="mt-4 flex justify-between">
        <Button variant="outline" disabled={step === 1} onClick={() => setStep((s) => (s - 1) as 1 | 2 | 3)}>
          <ArrowLeft className="mr-2 h-4 w-4" /> Voltar
        </Button>
        {step < 3 ? (
          <Button disabled={!canNext} onClick={() => setStep((s) => (s + 1) as 1 | 2 | 3)}>
            Avançar <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        ) : <div />}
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
