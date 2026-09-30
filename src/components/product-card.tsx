import { useEffect, useRef, useState } from "react";
import { Package, Plus, Minus, Trash2, BellRing } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";

/**
 * Imagem de produto resiliente: se o Storage ainda não estiver pronto ou
 * falhar (rede, cache), faz 2 retentativas com cache-buster antes de cair
 * no placeholder. Mantém a última imagem que carregou com sucesso.
 */
function ProductImage({ src, alt }: { src: string; alt: string }) {
  const [current, setCurrent] = useState(src);
  const lastGoodRef = useRef<string | null>(null);
  const attemptsRef = useRef(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    attemptsRef.current = 0;
    setFailed(false);
    setCurrent(src);
  }, [src]);

  if (failed && !lastGoodRef.current) {
    return (
      <div className="grid h-full w-full place-items-center text-muted-foreground">
        <Package className="h-8 w-8" />
      </div>
    );
  }

  return (
    <img
      src={failed && lastGoodRef.current ? lastGoodRef.current : current}
      alt={alt}
      loading="lazy"
      className="h-full w-full object-cover transition group-hover:scale-105"
      onLoad={() => { lastGoodRef.current = current; }}
      onError={() => {
        if (attemptsRef.current < 2) {
          attemptsRef.current += 1;
          const sep = src.includes("?") ? "&" : "?";
          setTimeout(() => setCurrent(`${src}${sep}r=${Date.now()}`), 400 * attemptsRef.current);
        } else {
          setFailed(true);
        }
      }}
    />
  );
}

type CustomerOption = {
  id: string;
  name: string;
  phone?: string | null;
  trade_name?: string | null;
  document?: string | null;
  address?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
  seller_name?: string | null;
};

export type ProductCardData = {
  id: string;
  name: string;
  sku?: string | null;
  brand?: string | null;
  category?: string | null;
  price: number | string;
  stock?: number | null;
  image_url?: string | null;
};

export type ProductCardMode = "quote" | "cart" | "manage";

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function QtyStepper({ value, onChange, max }: { value: number; onChange: (n: number) => void; max?: number | null }) {
  const setSafe = (n: number) => {
    if (isNaN(n) || n < 1) n = 1;
    if (max != null && n > max) n = max;
    onChange(n);
  };
  return (
    <div className="flex h-6 shrink-0 items-center rounded border border-border">
      <button
        type="button"
        aria-label="Diminuir"
        onClick={(e) => { e.stopPropagation(); setSafe(value - 1); }}
        className="grid h-full w-5 place-items-center text-muted-foreground hover:bg-accent disabled:opacity-40"
        disabled={value <= 1}
      >
        <Minus className="h-2.5 w-2.5" />
      </button>
      <NumberInput
        integer
        min={1}
        max={max ?? undefined}
        emptyValue={1}
        value={value}
        onClick={(e) => e.stopPropagation()}
        onValueChange={(n) => setSafe(n)}
        className="h-full w-8 rounded-none border-x border-y-0 px-0 text-center text-[11px]"
      />
      <button
        type="button"
        aria-label="Aumentar"
        onClick={(e) => { e.stopPropagation(); setSafe(value + 1); }}
        className="grid h-full w-5 place-items-center text-muted-foreground hover:bg-accent"
      >
        <Plus className="h-2.5 w-2.5" />
      </button>
    </div>
  );
}

/**
 * Shopee-style product card with action area:
 * - `mode="quote"` → quantity + "Adicionar ao orçamento" + edit pencil (if canEdit).
 * - `mode="cart"`  → quantity + "Adicionar ao carrinho" (loja virtual).
 * - `mode="manage"`→ pencil (ver detalhes/editar) + lixeira.
 * Out of stock → primary action becomes "AVISE-ME".
 */
export function ProductCard({
  product,
  mode = "quote",
  showStock = true,
  showPrice = true,
  canEdit = false,
  onAdd,
  onNotify,
  onEdit,
  onDelete,
  customers,
  notifyCompanyId,
  className,
  layout = "grid",
}: {
  product: ProductCardData;
  mode?: ProductCardMode;
  showStock?: boolean;
  showPrice?: boolean;
  canEdit?: boolean;
  onAdd?: (qty: number) => void;
  onNotify?: (qty: number, contact?: { name: string; whatsapp: string; customer_id?: string }) => Promise<void> | void;
  onEdit?: () => void;
  onDelete?: () => void;
  customers?: CustomerOption[];
  notifyCompanyId?: string;
  className?: string;
  layout?: "grid" | "list";
}) {
  const [qty, setQty] = useState(1);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const out = (product.stock ?? 0) <= 0 && product.stock != null;
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  const isList = layout === "list";

  if (isList) {
    return (
      <>
        <div
          className={cn(
            "group relative flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-0 bg-background px-3 py-3 sm:px-4 transition hover:bg-slate-50/60",
            className,
          )}
          onClick={() => onEdit?.()}
        >
          {/* Imagem do produto */}
          <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-muted sm:h-20 sm:w-20">
            {product.image_url ? (
              <ProductImage src={product.image_url} alt={product.name} />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Package className="h-6 w-6 text-muted-foreground sm:h-8 sm:w-8" />
              </div>
            )}
            {out && (
              <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/50">
                <span className="text-[10px] font-bold uppercase tracking-wider text-white">ESG</span>
              </div>
            )}
          </div>

          {/* Grid de colunas: referência | nome + marca | estoque | preço | ações */}
          <div className="ml-0 flex flex-1 grid-cols-1 items-start gap-2 sm:grid sm:grid-cols-[100px_1fr_auto_120px_140px] sm:items-center sm:gap-4">

            {/* Coluna: Referência */}
            <div className="hidden min-w-0 sm:block">
              {product.sku ? (
                <span className="font-mono text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {product.sku}
                </span>
              ) : (
                <span className="text-xs text-slate-300">—</span>
              )}
            </div>

            {/* Coluna: Nome + Marca */}
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-medium leading-tight text-slate-900">
                {product.name}
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                {product.sku && (
                  <span className="font-mono text-xs font-semibold uppercase tracking-wide text-slate-400 sm:hidden">
                    {product.sku}
                  </span>
                )}
                {product.brand && (
                  <p className="truncate text-sm text-slate-400">{product.brand}</p>
                )}
              </div>
            </div>

            {/* Coluna: Estoque */}
            <div className="hidden text-center sm:block">
              {showStock && product.stock != null && (
                <span className={cn(
                  "inline-block rounded-full px-3 py-1 text-xs font-semibold",
                  out
                    ? "bg-red-50 text-red-500"
                    : "bg-emerald-50 text-emerald-600"
                )}>
                  {out ? "Esgotado" : `${product.stock} un`}
                </span>
              )}
            </div>

            {/* Coluna: Preço */}
            {showPrice && (
              <div className="hidden text-right sm:block">
                <span className="text-base font-bold text-slate-900">
                  {brl.format(Number(product.price))}
                </span>
              </div>
            )}

            {/* Coluna: Ações */}
            <div className="flex items-center justify-between gap-3 sm:justify-end" onClick={stop}>
              {/* Estoque visível só no mobile */}
              {showStock && product.stock != null && (
                <span className="text-xs font-medium text-muted-foreground sm:hidden">
                  {out ? "Esgotado" : `${product.stock} un`}
                </span>
              )}
              {/* Preço visível só no mobile */}
              {showPrice && (
                <span className="text-sm font-bold text-slate-900 sm:hidden">
                  {brl.format(Number(product.price))}
                </span>
              )}
              <div className="flex items-center gap-2">
                {mode !== "manage" ? (
                  out ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-9 gap-1.5 rounded-xl border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:border-slate-300 hover:bg-slate-50 sm:h-10"
                      onClick={() => setNotifyOpen(true)}
                    >
                      <BellRing className="h-3.5 w-3.5" />
                      Avise-me
                    </Button>
                  ) : (
                    <>
                      <QtyStepper value={qty} onChange={setQty} max={product.stock ?? undefined} />
                      <Button
                        size="sm"
                        className="h-10 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-700 active:scale-95"
                        onClick={() => onAdd?.(qty)}
                      >
                        Adicionar
                      </Button>
                    </>
                  )
                ) : onDelete ? (
                  <button
                    onClick={onDelete}
                    className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-500"
                    aria-label="Excluir"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {/* Separador fino entre itens */}
        <div className="h-px bg-slate-100" />

        <NotifyMeDialog
          open={notifyOpen}
          onOpenChange={setNotifyOpen}
          product={product}
          askContact={mode === "cart"}
          customers={mode === "quote" ? customers : undefined}
          notifyCompanyId={mode === "quote" ? notifyCompanyId : undefined}
          onSubmit={async (q, contact) => {
            await onNotify?.(q, contact);
            setNotifyOpen(false);
          }}
        />
      </>
    );
  }

  return (
    <div
      className={cn(
        "group flex flex-col overflow-hidden rounded-md border border-border bg-background transition hover:-translate-y-0.5 hover:shadow-[0_2px_8px_rgba(0,0,0,0.12)]",
        className,
      )}
    >
      <div
        className={cn(
          "relative aspect-square w-full overflow-hidden bg-muted",
          onEdit && "cursor-pointer",
        )}
        onClick={() => onEdit?.()}
      >
        {product.image_url ? (
          <ProductImage src={product.image_url} alt={product.name} />
        ) : (
          <div className="grid h-full w-full place-items-center text-muted-foreground">
            <Package className="h-10 w-10" />
          </div>
        )}
        {out && (
          <span className="absolute left-1.5 top-1.5 rounded-sm bg-foreground/80 px-1.5 py-0.5 text-[10px] font-medium text-background">
            Esgotado
          </span>
        )}
        {mode === "manage" && onDelete && (
          <div className="absolute right-1 top-1 opacity-0 transition group-hover:opacity-100">
            <button
              onClick={(e) => { stop(e); onDelete(); }}
              className="grid h-7 w-7 place-items-center rounded-md bg-background/95 text-destructive shadow hover:bg-background"
              aria-label="Excluir"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      <div
        className={cn("flex flex-1 flex-col gap-1 p-2 sm:gap-1.5 sm:p-2.5", onEdit && "cursor-pointer")}
        onClick={() => onEdit?.()}
      >
        {product.sku && (
          <span
            title={`Ref: ${product.sku}`}
            className="inline-flex max-w-full items-center self-center rounded-sm bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-primary"
          >
            <span className="mr-1 opacity-70">Ref:</span>
            <span className="truncate">{product.sku}</span>
          </span>
        )}
        <p className="line-clamp-3 min-h-[3rem] break-words text-[13px] font-medium leading-snug text-foreground sm:min-h-[3.5rem] sm:text-[14px]">
          {product.name}
        </p>

        {mode !== "manage" && !out && showPrice && (
          <p className="text-[14px] font-semibold text-[#EE4D2D] sm:text-[15px]">{brl.format(Number(product.price))}</p>
        )}

        {(product.brand || (showStock && product.stock != null)) && (
          <div className="flex items-center justify-between gap-x-2">
            <p className="line-clamp-1 min-w-0 break-words text-[10px] text-muted-foreground">
              {product.brand ?? ""}
            </p>
            {showStock && product.stock != null && (
              <span className="whitespace-nowrap text-[10px] text-muted-foreground sm:text-[11px]">{product.stock} un.</span>
            )}
          </div>
        )}

        {mode !== "manage" && (
          <div className="mt-auto flex flex-col gap-1.5 pt-1" onClick={stop}>
            {out ? (
              <Button
                size="sm"
                variant="outline"
                className="h-8 w-full gap-1.5 text-xs"
                onClick={() => setNotifyOpen(true)}
              >
                <BellRing className="h-3.5 w-3.5" /> AVISE-ME
              </Button>
            ) : (
              <div className="flex items-stretch gap-1 sm:gap-1.5">
                <QtyStepper value={qty} onChange={setQty} max={product.stock ?? undefined} />
                <Button
                  size="sm"
                  className="h-7 min-w-0 flex-1 px-1.5 text-[10px] font-semibold uppercase tracking-tight whitespace-nowrap sm:h-8"
                  onClick={() => onAdd?.(qty)}
                >
                  <span className="truncate">Adicionar</span>
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      <NotifyMeDialog
        open={notifyOpen}
        onOpenChange={setNotifyOpen}
        product={product}
        askContact={mode === "cart"}
        customers={mode === "quote" ? customers : undefined}
        notifyCompanyId={mode === "quote" ? notifyCompanyId : undefined}
        onSubmit={async (q, contact) => {
          await onNotify?.(q, contact);
          setNotifyOpen(false);
        }}
      />
    </div>
  );
}

function formatWhats(v: string) {
  const d = v.replace(/\D+/g, "").slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}
const isValidWhats = (v: string) => {
  const d = v.replace(/\D+/g, "");
  return d.length === 10 || d.length === 11;
};

function NotifyMeDialog({
  open,
  onOpenChange,
  product,
  askContact,
  customers,
  notifyCompanyId,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  product: ProductCardData;
  askContact: boolean;
  customers?: CustomerOption[];
  notifyCompanyId?: string;
  onSubmit: (qty: number, contact?: { name: string; whatsapp: string; customer_id?: string }) => Promise<void> | void;
}) {
  const [qty, setQty] = useState(1);
  const [name, setName] = useState("");
  const [whats, setWhats] = useState("");
  const [customerId, setCustomerId] = useState<string>("");
  const [customerQuery, setCustomerQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [remoteResults, setRemoteResults] = useState<CustomerOption[]>([]);
  const [searching, setSearching] = useState(false);
  const useCustomerPicker = !!customers || !!notifyCompanyId;
  const whatsOk = !askContact || isValidWhats(whats);
  const nameOk = !askContact || name.trim().length >= 2;
  const customerOk = !useCustomerPicker || customerId.length > 0;
  const canSubmit = nameOk && whatsOk && customerOk && !busy;

  useEffect(() => {
    if (!notifyCompanyId || !open) return;
    const q = customerQuery.trim();
    if (!q) { setRemoteResults([]); return; }
    let cancelled = false;
    setSearching(true);
    const t = setTimeout(async () => {
      const like = `%${q.replace(/[%_]/g, (m) => `\\${m}`)}%`;
      const fields = ["name", "trade_name", "document", "address", "neighborhood", "city", "state", "seller_name", "contact_person", "phone", "email"];
      const orExpr = fields.map((f) => `${f}.ilike.${like}`).join(",");
      const { data } = await supabase
        .from("customers")
        .select("id, name, phone, trade_name, document, address, neighborhood, city, state, seller_name")
        .eq("company_id", notifyCompanyId)
        .or(orExpr)
        .order("name")
        .range(0, 49);
      if (cancelled) return;
      setRemoteResults((data ?? []) as CustomerOption[]);
      setSearching(false);
    }, 250);
    return () => { cancelled = true; clearTimeout(t); };
  }, [customerQuery, notifyCompanyId, open]);

  const localFiltered = (customers ?? []).filter((c) => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return true;
    return [c.name, c.trade_name, c.document, c.address, c.neighborhood, c.city, c.state, c.seller_name, c.phone]
      .some((v) => (v ?? "").toLowerCase().includes(q));
  }).slice(0, 50);

  const displayList: CustomerOption[] = notifyCompanyId ? remoteResults : localFiltered;
  const selectedCustomer = displayList.find((x) => x.id === customerId)
    ?? (customers ?? []).find((x) => x.id === customerId);

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    try {
      let contact: { name: string; whatsapp: string; customer_id?: string } | undefined;
      if (useCustomerPicker) {
        const c = selectedCustomer;
        if (!c) { setBusy(false); return; }
        contact = {
          name: c.name,
          whatsapp: (c.phone ?? "").replace(/\D+/g, ""),
          customer_id: c.id,
        };
      } else if (askContact) {
        contact = { name: name.trim(), whatsapp: whats.replace(/\D+/g, "") };
      }
      await onSubmit(qty, contact);
      setName(""); setWhats(""); setQty(1); setCustomerId(""); setCustomerQuery(""); setRemoteResults([]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Avise-me quando chegar</DialogTitle>
          <DialogDescription>
            {useCustomerPicker ? (
              <>Selecione o cliente interessado em <span className="font-medium text-foreground">{product.name}</span>.</>
            ) : (
              <>Deixe seu contato e avisaremos assim que <span className="font-medium text-foreground">{product.name}</span> estiver disponível.</>
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Quantidade desejada</Label>
            <div className="mt-1"><QtyStepper value={qty} onChange={setQty} /></div>
          </div>
          {useCustomerPicker && (
            <div>
              <Label>Cliente interessado *</Label>
              <Input
                value={customerQuery}
                onChange={(e) => setCustomerQuery(e.target.value)}
                placeholder="Buscar por razão social, fantasia, CNPJ, cidade, bairro, vendedor..."
                className="mt-1"
              />
              <div className="mt-2 max-h-56 overflow-auto rounded-md border">
                {notifyCompanyId && !customerQuery.trim() ? (
                  <p className="p-3 text-xs text-muted-foreground">Digite para buscar clientes.</p>
                ) : searching ? (
                  <p className="p-3 text-xs text-muted-foreground">Buscando...</p>
                ) : displayList.length === 0 ? (
                  <p className="p-3 text-xs text-muted-foreground">Nenhum cliente encontrado.</p>
                ) : (
                  displayList.map((c) => {
                    const sub = [c.trade_name, c.document, [c.city, c.state].filter(Boolean).join("/"), c.seller_name && `Vend.: ${c.seller_name}`]
                      .filter(Boolean).join(" · ");
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCustomerId(c.id)}
                        className={cn(
                          "flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left text-sm hover:bg-accent",
                          customerId === c.id && "bg-accent",
                        )}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="truncate font-medium">{c.name}</span>
                          {c.phone && <span className="shrink-0 text-xs text-muted-foreground">{c.phone}</span>}
                        </div>
                        {sub && <span className="line-clamp-1 text-[11px] text-muted-foreground">{sub}</span>}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
          {askContact && !useCustomerPicker && (
            <>
              <div>
                <Label>Seu nome *</Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Como podemos te chamar"
                  className="mt-1"
                />
              </div>
              <div>
                <Label>WhatsApp para contato *</Label>
                <Input
                  value={whats}
                  onChange={(e) => setWhats(formatWhats(e.target.value))}
                  placeholder="(11) 99999-9999"
                  inputMode="tel"
                  className="mt-1"
                />
                {whats && !whatsOk && (
                  <p className="mt-1 text-xs text-destructive">Informe DDD + número (10 ou 11 dígitos).</p>
                )}
              </div>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={submit} disabled={!canSubmit}>
            {busy ? "Enviando..." : "Quero ser avisado"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
