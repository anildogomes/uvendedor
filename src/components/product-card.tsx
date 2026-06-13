import { Package, ShoppingCart, Plus, BellRing } from "lucide-react";
import { cn } from "@/lib/utils";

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

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export type ProductCardVariant = "crm" | "store" | "admin";

/**
 * Shopee-inspired product card: square image, SKU em destaque (clientes priorizam),
 * preço em laranja, ação primária contextual (pedido no CRM / carrinho na loja)
 * e fallback "AVISE-ME" quando esgotado. Totalmente responsivo.
 */
export function ProductCard({
  product,
  onClick,
  onAdd,
  onNotify,
  variant = "crm",
  footer,
  className,
  showStock = true,
}: {
  product: ProductCardData;
  onClick?: () => void;
  onAdd?: (p: ProductCardData) => void;
  onNotify?: (p: ProductCardData) => void;
  variant?: ProductCardVariant;
  footer?: React.ReactNode;
  className?: string;
  showStock?: boolean;
}) {
  const out = (product.stock ?? 0) <= 0;
  const showAction = variant !== "admin";
  const actionLabel = out
    ? "AVISE-ME"
    : variant === "store"
      ? "Adicionar ao carrinho"
      : "Adicionar ao pedido";
  const ActionIcon = out ? BellRing : variant === "store" ? ShoppingCart : Plus;

  const handleAction = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (out) onNotify?.(product);
    else onAdd?.(product);
  };

  return (
    <div
      onClick={onClick}
      className={cn(
        "group flex cursor-pointer flex-col overflow-hidden rounded-md border border-border bg-background transition hover:-translate-y-0.5 hover:shadow-[0_2px_8px_rgba(0,0,0,0.12)]",
        className,
      )}
    >
      <div className="relative aspect-square w-full overflow-hidden bg-muted">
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
      </div>

      <div className="flex flex-1 flex-col gap-1 p-2">
        {product.sku && (
          <span
            className="inline-flex w-fit max-w-full items-center rounded-sm bg-primary/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide text-primary"
            title={`SKU ${product.sku}`}
          >
            <span className="truncate">{product.sku}</span>
          </span>
        )}
        <p className="line-clamp-2 min-h-[2.25rem] text-[13px] leading-tight text-foreground">
          {product.name}
        </p>
        <p className="text-[15px] font-semibold text-[#EE4D2D]">
          {brl.format(Number(product.price))}
        </p>
        <p className="truncate text-[11px] text-muted-foreground">
          {[product.brand, product.category].filter(Boolean).join(" · ")}
          {showStock && product.stock != null && (
            <span className="ml-1">· {product.stock} un.</span>
          )}
        </p>

        {showAction && (
          <button
            type="button"
            onClick={handleAction}
            className={cn(
              "mt-1.5 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md text-[12px] font-semibold transition active:scale-[0.98]",
              out
                ? "border border-[#EE4D2D]/30 bg-[#EE4D2D]/5 text-[#EE4D2D] hover:bg-[#EE4D2D]/10"
                : "bg-[#EE4D2D] text-white hover:bg-[#d8431f]",
            )}
          >
            <ActionIcon className="h-3.5 w-3.5" />
            {actionLabel}
          </button>
        )}
        {footer}
      </div>
    </div>
  );
}
