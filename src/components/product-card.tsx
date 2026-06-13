import { Package } from "lucide-react";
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

/**
 * Shopee-style product card: square image, 2-line title, bold price in accent color,
 * subtle bottom meta. Used in CRM search/list and public store.
 */
export function ProductCard({
  product,
  onClick,
  footer,
  className,
  showStock = true,
}: {
  product: ProductCardData;
  onClick?: () => void;
  footer?: React.ReactNode;
  className?: string;
  showStock?: boolean;
}) {
  const out = (product.stock ?? 0) <= 0;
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
        <p className="line-clamp-2 min-h-[2.5rem] text-[13px] leading-tight text-foreground">
          {product.name}
        </p>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[15px] font-semibold text-[#EE4D2D]">
            {brl.format(Number(product.price))}
          </p>
          {showStock && product.stock != null && (
            <span className="text-[11px] text-muted-foreground">{product.stock} un.</span>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="truncate">{[product.brand, product.category].filter(Boolean).join(" · ")}</span>
          {product.sku && <span className="shrink-0 truncate">{product.sku}</span>}
        </div>
        {footer}
      </div>
    </div>
  );
}
