import { useState } from "react";
import { Package, Plus, Minus, Pencil, Trash2, BellRing, ShoppingCart, FileText } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";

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
    <div className="flex items-center rounded-md border border-border">
      <button
        type="button"
        aria-label="Diminuir"
        onClick={(e) => { e.stopPropagation(); setSafe(value - 1); }}
        className="grid h-8 w-7 place-items-center text-muted-foreground hover:bg-accent disabled:opacity-40"
        disabled={value <= 1}
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <Input
        type="number"
        inputMode="numeric"
        min={1}
        max={max ?? undefined}
        value={value}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => setSafe(parseInt(e.target.value || "1", 10))}
        className="h-8 w-12 rounded-none border-x border-y-0 px-1 text-center text-sm [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <button
        type="button"
        aria-label="Aumentar"
        onClick={(e) => { e.stopPropagation(); setSafe(value + 1); }}
        className="grid h-8 w-7 place-items-center text-muted-foreground hover:bg-accent"
      >
        <Plus className="h-3.5 w-3.5" />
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
  canEdit = false,
  onAdd,
  onNotify,
  onEdit,
  onDelete,
  className,
}: {
  product: ProductCardData;
  mode?: ProductCardMode;
  showStock?: boolean;
  canEdit?: boolean;
  onAdd?: (qty: number) => void;
  onNotify?: (qty: number, contact?: string) => Promise<void> | void;
  onEdit?: () => void;
  onDelete?: () => void;
  className?: string;
}) {
  const [qty, setQty] = useState(1);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const out = (product.stock ?? 0) <= 0 && product.stock != null;
  const stop = (e: React.MouseEvent) => e.stopPropagation();

  return (
    <div
      className={cn(
        "group flex flex-col overflow-hidden rounded-md border border-border bg-background transition hover:-translate-y-0.5 hover:shadow-[0_2px_8px_rgba(0,0,0,0.12)]",
        className,
      )}
    >
      <div
        className={cn("relative aspect-square w-full overflow-hidden bg-muted", (mode === "manage" || onEdit) && "cursor-pointer")}
        onClick={() => mode === "manage" && onEdit?.()}
      >
        {product.image_url ? (
          <img
            src={product.image_url}
            alt={product.name}
            loading="lazy"
            className="h-full w-full object-cover transition group-hover:scale-105"
          />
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
        {mode === "manage" && (
          <div className="absolute right-1 top-1 flex gap-1 opacity-0 transition group-hover:opacity-100">
            {onEdit && (
              <button
                onClick={(e) => { stop(e); onEdit(); }}
                className="grid h-7 w-7 place-items-center rounded-md bg-background/95 text-foreground shadow hover:bg-background"
                aria-label="Ver detalhes / editar"
                title="Ver detalhes"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}
            {onDelete && (
              <button
                onClick={(e) => { stop(e); onDelete(); }}
                className="grid h-7 w-7 place-items-center rounded-md bg-background/95 text-destructive shadow hover:bg-background"
                aria-label="Excluir"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-1 p-2">
        <p className="line-clamp-2 min-h-[2.5rem] text-[13px] leading-tight text-foreground">{product.name}</p>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[15px] font-semibold text-[#EE4D2D]">{brl.format(Number(product.price))}</p>
          {showStock && product.stock != null && (
            <span className="text-[11px] text-muted-foreground">{product.stock} un.</span>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="truncate">{[product.brand, product.category].filter(Boolean).join(" · ")}</span>
          {product.sku && <span className="shrink-0 truncate">{product.sku}</span>}
        </div>

        {mode !== "manage" && (
          <div className="mt-2 flex flex-col gap-1.5" onClick={stop}>
            {!out && (
              <div className="flex items-center justify-between gap-2">
                <QtyStepper value={qty} onChange={setQty} max={product.stock ?? undefined} />
                {canEdit && onEdit && (
                  <button
                    onClick={onEdit}
                    className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                    aria-label="Ver detalhes"
                    title="Ver detalhes"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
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
              <Button
                size="sm"
                className="h-8 w-full gap-1.5 text-xs"
                onClick={() => onAdd?.(qty)}
              >
                {mode === "cart" ? <ShoppingCart className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
                {mode === "cart" ? "Adicionar ao carrinho" : "Adicionar ao orçamento"}
              </Button>
            )}
          </div>
        )}
      </div>

      <NotifyMeDialog
        open={notifyOpen}
        onOpenChange={setNotifyOpen}
        product={product}
        askContact={mode === "cart"}
        onSubmit={async (q, contact) => {
          await onNotify?.(q, contact);
          setNotifyOpen(false);
        }}
      />
    </div>
  );
}

function NotifyMeDialog({
  open,
  onOpenChange,
  product,
  askContact,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  product: ProductCardData;
  askContact: boolean;
  onSubmit: (qty: number, contact?: string) => Promise<void> | void;
}) {
  const [qty, setQty] = useState(1);
  const [contact, setContact] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (askContact && !contact.trim()) return;
    setBusy(true);
    try {
      await onSubmit(qty, askContact ? contact.trim() : undefined);
      setContact("");
      setQty(1);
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
            Registraremos sua demanda por <span className="font-medium text-foreground">{product.name}</span>.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Quantidade desejada</Label>
            <div className="mt-1"><QtyStepper value={qty} onChange={setQty} /></div>
          </div>
          {askContact && (
            <div>
              <Label>Seu WhatsApp ou e-mail *</Label>
              <Input
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="(11) 99999-9999 ou voce@email.com"
                className="mt-1"
              />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={submit} disabled={busy || (askContact && !contact.trim())}>
            {busy ? "Enviando..." : "Enviar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
