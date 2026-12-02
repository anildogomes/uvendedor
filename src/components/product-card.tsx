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

function ProductImage({ src, fallbackSrc, alt }: { src: string; fallbackSrc?: string | null; alt: string }) {
  const [current, setCurrent] = useState(src);
  const lastGoodRef = useRef<string | null>(null);
  const attemptsRef = useRef(0);
  const usedFallbackRef = useRef(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    attemptsRef.current = 0;
    usedFallbackRef.current = false;
    setFailed(false);
    setCurrent(src);
  }, [src, fallbackSrc]);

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
      decoding="async"
      className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]"
      onLoad={() => { lastGoodRef.current = current; }}
      onError={() => {
        if (!usedFallbackRef.current && fallbackSrc && current !== fallbackSrc) {
          usedFallbackRef.current = true;
          setCurrent(fallbackSrc);
          return;
        }
        if (attemptsRef.current < 2) {
          attemptsRef.current += 1;
          const sep = current.includes("?") ? "&" : "?";
          setTimeout(() => setCurrent(`${current}${sep}r=${Date.now()}`), 400 * attemptsRef.current);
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
  image_thumbnail_url?: string | null;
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
    <div className="inline-flex h-8 shrink-0 items-center rounded-full bg-black/[0.04] p-0.5">
      <button
        type="button"
        aria-label="Diminuir"
        onClick={(e) => { e.stopPropagation(); setSafe(value - 1); }}
        className="grid h-7 w-7 place-items-center rounded-full text-muted-foreground transition hover:bg-black/[0.06] hover:text-foreground disabled:opacity-40"
        disabled={value <= 1}
      >
        <Minus className="h-3 w-3" />
      </button>
      <NumberInput
        integer
        min={1}
        max={max ?? undefined}
        emptyValue={1}
        value={value}
        onClick={(e) => e.stopPropagation()}
        onValueChange={(n) => setSafe(n)}
        className="h-7 w-9 min-h-0! rounded-full border-0 bg-transparent px-0 text-center text-[13px] font-semibold tabular-nums shadow-none focus-visible:ring-0"
      />
      <button
        type="button"
        aria-label="Aumentar"
        onClick={(e) => { e.stopPropagation(); setSafe(value + 1); }}
        className="grid h-7 w-7 place-items-center rounded-full text-muted-foreground transition hover:bg-black/[0.06] hover:text-foreground"
      >
        <Plus className="h-3 w-3" />
      </button>
    </div>
  );
}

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
            "product-card group grid cursor-pointer grid-cols-[3.5rem_1fr_auto] items-center gap-x-3 gap-y-2 py-1 sm:grid-cols-[3.5rem_1fr_7rem_auto] sm:gap-x-4",
            className,
          )}
          onClick={() => onEdit?.()}
        >
          {/* Miniatura */}
          <div className="relative h-14 w-14 overflow-hidden rounded-2xl bg-black/[0.04] ring-1 ring-black/[0.04]">
            {product.image_url || product.image_thumbnail_url ? (
              <ProductImage
                src={product.image_thumbnail_url || product.image_url!}
                fallbackSrc={product.image_url}
                alt={product.name}
              />
            ) : (
              <div className="grid h-full w-full place-items-center">
                <Package className="h-6 w-6 text-muted-foreground" />
              </div>
            )}
          </div>

          {/* Nome + referência e marca */}
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold leading-tight tracking-[-0.015em] text-foreground" title={product.name}>
              {product.name}
            </p>
            <p className="mt-1 flex min-w-0 items-center gap-1.5 truncate text-xs text-muted-foreground">
              {product.sku && <span className="font-mono text-[11px] font-medium uppercase tracking-wide">{product.sku}</span>}
              {product.sku && product.brand && <span aria-hidden>·</span>}
              {product.brand && <span className="truncate">{product.brand}</span>}
            </p>
          </div>

          {/* Preço + estoque */}
          <div className="text-right">
            {showPrice && (
              <p className="text-[15px] font-semibold tabular-nums tracking-[-0.015em] text-foreground">{brl.format(Number(product.price))}</p>
            )}
            {showStock && product.stock != null && (
              <p className={cn("mt-0.5 text-xs", out ? "text-destructive" : "text-muted-foreground")}>
                {out ? "Esgotado" : `${product.stock} em estoque`}
              </p>
            )}
          </div>

          {/* Ações */}
          <div className="col-span-3 flex items-center justify-end gap-2 sm:col-span-1" onClick={stop}>
            {mode !== "manage" ? (
              out ? (
                <Button size="sm" variant="outline" className="h-8 gap-1.5 rounded-full px-3 text-xs" onClick={() => setNotifyOpen(true)}>
                  <BellRing className="h-3.5 w-3.5" /> Avise-me
                </Button>
              ) : (
                <>
                  <QtyStepper value={qty} onChange={setQty} max={product.stock ?? undefined} />
                  <Button size="sm" className="h-8 rounded-full px-4 text-xs font-semibold" onClick={() => onAdd?.(qty)}>
                    <Plus className="h-3.5 w-3.5" /> Adicionar
                  </Button>
                </>
              )
            ) : onDelete ? (
              <Button size="icon" variant="ghost" className="h-8 w-8 rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive" onClick={onDelete} aria-label="Excluir">
                <Trash2 className="h-4 w-4" />
              </Button>
            ) : null}
          </div>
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
      </>
    );
  }

  return (
    <div
      className={cn(
        "product-card group flex flex-col overflow-hidden rounded-3xl border border-black/[0.06] bg-white/70 shadow-[0_1px_2px_rgba(0,0,0,0.04)] backdrop-blur-xl transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_10px_30px_rgba(0,0,0,0.10)] dark:border-white/10 dark:bg-white/[0.06]",
        className,
      )}
    >
      <div
        className={cn(
          "relative aspect-square w-full overflow-hidden bg-black/[0.03]",
          onEdit && "cursor-pointer",
        )}
        onClick={() => onEdit?.()}
      >
        {product.image_url || product.image_thumbnail_url ? (
          <ProductImage
            src={product.image_thumbnail_url || product.image_url!}
            fallbackSrc={product.image_url}
            alt={product.name}
          />
        ) : (
          <div className="grid h-full w-full place-items-center text-muted-foreground">
            <Package className="h-8 w-8" />
          </div>
        )}
        {out && (
          <span className="absolute left-2 top-2 rounded-full bg-black/55 px-2.5 py-1 text-[10px] font-medium tracking-wide text-white backdrop-blur-md">
            Esgotado
          </span>
        )}
        {mode === "manage" && onDelete && (
          <div className="absolute right-1.5 top-1.5 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
            <button
              onClick={(e) => { stop(e); onDelete(); }}
              className="grid h-8 w-8 place-items-center rounded-full bg-white/85 text-destructive shadow-sm backdrop-blur-md transition hover:bg-white hover:text-destructive/80"
              aria-label="Excluir"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      <div
        className={cn("flex flex-1 flex-col gap-2 p-3 sm:p-4", onEdit && "cursor-pointer")}
        onClick={() => onEdit?.()}
      >
        <div className="flex items-start justify-between gap-2">
          {product.sku ? (
            <span
              title={`Ref: ${product.sku}`}
              className="inline-flex max-w-[70%] items-center gap-1 rounded-md bg-black/[0.07] px-2 py-1 font-mono text-[11px] font-semibold uppercase tracking-wide text-foreground sm:max-w-[60%] dark:bg-white/10"
            >
              <span className="text-[9px] font-medium uppercase tracking-[0.08em] opacity-55">Ref:</span>
              <span className="truncate">{product.sku}</span>
            </span>
          ) : (
            <span />
          )}
          {product.brand && (
            <span
              title={product.brand}
              className="max-w-[30%] truncate text-right text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground sm:max-w-[45%]"
            >
              {product.brand}
            </span>
          )}
        </div>

        <p className="line-clamp-2 min-h-[2.3rem] break-words text-[13px] font-semibold leading-[1.35] tracking-[-0.01em] text-foreground sm:text-[15px] sm:leading-[1.3]">
          {product.name}
        </p>

        {mode !== "manage" && !out && showPrice && (
          <p className="text-[17px] font-semibold tabular-nums tracking-[-0.02em] text-foreground sm:text-[19px]">
            {brl.format(Number(product.price))}
          </p>
        )}

        {showStock && product.stock != null && mode !== "manage" && (
          <p className={cn("text-[11px] font-medium", out ? "text-destructive" : "text-muted-foreground")}>
            {out ? "Avisar-me quando chegar" : `${product.stock} un. em estoque`}
          </p>
        )}

        {mode !== "manage" && (
          <div className="mt-auto flex flex-wrap items-center gap-2 pt-2" onClick={stop}>
            {out ? (
              <Button
                size="sm"
                variant="outline"
                className="h-9 w-full gap-1.5 rounded-full text-xs font-medium"
                onClick={() => setNotifyOpen(true)}
              >
                <BellRing className="h-3.5 w-3.5" /> AVISE-ME
              </Button>
            ) : (
              <div className="flex items-center gap-2">
                <div className="flex w-full flex-wrap items-center gap-2 [&>div]:w-auto">
                  <QtyStepper value={qty} onChange={setQty} max={product.stock ?? undefined} />
                </div>
                <Button
                  size="sm"
                  className="h-9 min-w-[92px] flex-1 rounded-full px-2 text-xs font-semibold"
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
