import { useEffect, useRef, useState } from "react";
import { Package, Plus, Minus, Trash2, BellRing, ShoppingCart, Eye, Clock, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { brl as brlNumberFormat } from "@/lib/format";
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

function ProductImage({ src, fallbackSrc, alt, contain = false }: { src: string; fallbackSrc?: string | null; alt: string; contain?: boolean }) {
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
      width={400}
      height={400}
      loading="lazy"
      decoding="async"
      className={cn(
        "h-full w-full transition duration-500",
        contain ? "object-contain p-2" : "object-cover group-hover:scale-[1.04]",
      )}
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
  /** Código interno da distribuidora ("Cód."). */
  internal_code?: string | null;
  brand?: string | null;
  category?: string | null;
  /** `null` = preço não publicado (exibido como "Sob consulta"). */
  price: number | string | null;
  stock?: number | null;
  image_url?: string | null;
  image_thumbnail_url?: string | null;
};

export type ProductCardMode = "quote" | "cart" | "manage";

const brl = brlNumberFormat;

// Preço ausente (não publicado pela distribuidora) nunca vira "R$ 0,00".
function formatPrice(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "Sob consulta";
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return "Sob consulta";
  return brl.format(parsed);
}

function QtyStepper({ value, onChange, max, compact = false, borderless = false, bare = false }: { value: number; onChange: (n: number) => void; max?: number | null; compact?: boolean; borderless?: boolean; bare?: boolean }) {
  const setSafe = (n: number) => {
    if (isNaN(n) || n < 1) n = 1;
    if (max != null && n > max) n = max;
    onChange(n);
  };
  const btn = bare ? (compact ? "h-8 w-6" : "h-8 w-7") : compact ? "h-6 w-6" : "h-7 w-7";
  return (
    <div
      className={cn(
        bare
          ? "inline-flex w-fit max-w-full shrink-0 items-center overflow-hidden rounded-full border border-black/[0.08] bg-white/90 shadow-[0_2px_8px_rgba(15,23,42,0.06)] backdrop-blur"
          : cn(
              "inline-flex w-fit max-w-full shrink-0 items-center overflow-hidden rounded-xl bg-slate-100/90 p-0.5 ring-1 ring-inset ring-slate-200/80",
              borderless ? "border-0" : "border border-[#D9E2E8]",
              compact ? "h-8" : "h-9",
            ),
      )}
    >
      <button
        type="button"
        aria-label="Diminuir quantidade"
        onClick={(e) => { e.stopPropagation(); setSafe(value - 1); }}
        className={cn("grid shrink-0 place-items-center text-slate-500 transition hover:bg-[#F1F5F9] hover:text-slate-900 active:scale-90 disabled:pointer-events-none disabled:opacity-30", bare ? cn(btn, "disabled:opacity-30") : cn("rounded-[10px]", btn))}
        disabled={value <= 1}
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      {/* O campo numérico fica dentro de um wrapper de largura fixa: o Input do
          shadcn aplica `w-full`, que dentro de um inline-flex esticaria o
          controle. Envolver em um container com `width` fixa garante que o
          campo ocupe apenas a largura desejada (3 dígitos cabem em 34px). */}
      <span
        className={cn(
          "product-card-qty flex h-8 shrink-0 items-center justify-center",
          bare ? (compact ? "w-[34px]" : "w-[36px]") : compact ? "w-6 h-6" : "w-8 h-7",
        )}
      >
        <NumberInput
          integer
          min={1}
          max={max ?? undefined}
          emptyValue={1}
          value={value}
          onClick={(e) => e.stopPropagation()}
          onValueChange={(n) => setSafe(n)}
          className={cn(
            "h-full w-full min-h-0! min-w-0 grow-0 rounded-md border-0 bg-transparent px-0 text-center font-bold tabular-nums tracking-[-0.02em] text-slate-900 shadow-none focus-visible:ring-0",
            bare ? "text-[12px]" : compact ? "text-[11px]" : "text-xs",
          )}
        />
      </span>
      <button
        type="button"
        aria-label="Aumentar quantidade"
        onClick={(e) => { e.stopPropagation(); setSafe(value + 1); }}
        className={cn("grid shrink-0 place-items-center text-slate-500 transition hover:bg-[#F1F5F9] hover:text-slate-900 active:scale-90", bare ? cn(btn, "border-l border-[#E2E8F0]") : "rounded-[10px]")}
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/**
 * Estado do controle de preço no card.
 *  - `locked`  → botão "Ver preço" (clica para abrir o modal "Acessar preços");
 *  - `pending` → "Aguardando aprovação" (desabilitado);
 *  - `denied`  → "Acesso não autorizado" (sem preço).
 */
export type ProductPriceAccessState = "locked" | "pending" | "denied";

const PRICE_ACCESS_LABEL: Record<ProductPriceAccessState, string> = {
  locked: "Ver preço",
  pending: "Aguardando aprovação",
  denied: "Acesso não autorizado",
};

function PriceAccessControl({
  state,
  onRevealPrice,
  className,
  iconClass,
}: {
  state: ProductPriceAccessState | null | undefined;
  onRevealPrice?: () => void;
  className?: string;
  iconClass?: string;
}) {
  if (!state) return null;

  if (state === "locked") {
    return (
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onRevealPrice?.(); }}
        title="Entrar para ver o preço"
        className={cn(
          "inline-flex items-center justify-center gap-1 border border-[#D9E2E8] bg-white font-semibold text-[#17212B] transition hover:bg-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-70",
          className,
        )}
      >
        <Eye className={cn("h-3 w-3", iconClass)} /> {PRICE_ACCESS_LABEL.locked}
      </button>
    );
  }

  const denied = state === "denied";
  return (
    <span
      title={
        denied
          ? "Seu acesso a esta loja foi recusado"
          : "Sua solicitação de acesso está em análise"
      }
      className={cn(
        "inline-flex items-center justify-center gap-1 border border-[#D9E2E8] bg-white font-semibold text-[#64748B]",
        denied ? "cursor-not-allowed" : "cursor-not-allowed opacity-80",
        className,
      )}
    >
      {denied ? (
        <ShieldAlert className={cn("h-3 w-3", iconClass)} />
      ) : (
        <Clock className={cn("h-3 w-3", iconClass)} />
      )}
      {PRICE_ACCESS_LABEL[state]}
    </span>
  );
}

export function ProductCard({
  product,
  mode = "quote",
  showStock = true,
  showPrice = true,
  /** Preço não publicado para este visitante: o card mostra "Ver preço". */
  priceLocked = false,
  /**
   * Estado do botão de preço quando a loja tem preços privados:
   * "locked" (Ver preço), "pending" (Aguardando aprovação) ou
   * "denied" (Acesso não autorizado).
   */
  priceAccessState = null,
  /**
   * `true` quando o visitante ainda não pode comprar (loja privada /
   * preços sob acesso): o campo de quantidade e o botão de adicionar
   * ficam ocultos — só aparecem depois do login com acesso liberado.
   */
  purchaseLocked = false,
  onRevealPrice,
  /** Âncora do card na página (usada para voltar ao mesmo produto). */
  anchorId,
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
  /** `true` quando a distribuidora não publica o preço para este visitante. */
  priceLocked?: boolean;
  /** Estado do controle de preço (loja com preços privados). */
  priceAccessState?: ProductPriceAccessState | null;
  /** Oculta o campo de quantidade e o botão de adicionar. */
  purchaseLocked?: boolean;
  /** Chamado ao clicar em "Ver preço" (exigir login / vínculo aprovado). */
  onRevealPrice?: () => void;
  /** Identificador do produto na página (âncora "data-store-product"). */
  anchorId?: string;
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
  // Estado efetivo do controle de preço: o novo `priceAccessState` tem
  // precedência; sem ele, mantém o comportamento legado ("Ver preço").
  const accessState: ProductPriceAccessState | null =
    priceAccessState ?? (priceLocked ? "locked" : null);

  if (isList) {
    const thumb = product.image_url || product.image_thumbnail_url ? (
      <ProductImage
        src={product.image_thumbnail_url || product.image_url!}
        fallbackSrc={product.image_url}
        alt={product.name}
      />
    ) : (
      <div className="grid h-full w-full place-items-center">
        <Package className="h-5 w-5 text-muted-foreground sm:h-6 sm:w-6" />
      </div>
    );

    // Versão mobile da arte: a caixa é grande (92px) e acompanha a altura
    // da linha, então o enquadramento é "cover" para preencher o bloco.
    const thumbTall = product.image_url || product.image_thumbnail_url ? (
      <ProductImage
        src={product.image_thumbnail_url || product.image_url!}
        fallbackSrc={product.image_url}
        alt={product.name}
      />
    ) : (
      <div className="grid h-full w-full place-items-center">
        <Package className="h-6 w-6 text-muted-foreground" />
      </div>
    );

    // Ações da versão desktop (mesmos comportamentos do mobile)
    const actions = (
      <div className="flex shrink-0 items-center gap-1" onClick={stop}>
        {accessState ? (
          <PriceAccessControl
            state={accessState}
            onRevealPrice={onRevealPrice}
            iconClass="h-3.5 w-3.5"
            className="h-8 shrink-0 gap-1 whitespace-nowrap rounded-full px-2.5 text-[11px] sm:px-3 sm:text-xs"
          />
        ) : null}
        {mode !== "manage" ? (
          out ? (
            <Button size="sm" variant="outline" className="h-8 shrink-0 gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[11px] sm:px-3 sm:text-xs" onClick={() => setNotifyOpen(true)}>
              <BellRing className="h-3.5 w-3.5" /> Avise-me
            </Button>
          ) : purchaseLocked ? null : (
            <>
              <QtyStepper value={qty} onChange={setQty} max={product.stock ?? undefined} bare />
              <Button
                size="sm"
                className="h-8 shrink-0 gap-1 whitespace-nowrap rounded-full px-2.5 text-[11px] font-semibold tabular-nums sm:h-8 sm:px-4 sm:text-xs"
                onClick={() => onAdd?.(qty)}
                title={showPrice ? `Adicionar ${formatPrice(product.price)}` : "Adicionar"}
                aria-label={mode === "cart" ? `Adicionar ao carrinho ${showPrice ? formatPrice(product.price) : ""}`.trim() : `Adicionar ao orçamento ${showPrice ? formatPrice(product.price) : ""}`.trim()}
              >
                <ShoppingCart className="h-3.5 w-3.5" />
                {showPrice ? formatPrice(product.price) : "Adicionar"}
              </Button>
            </>
          )
        ) : onDelete ? (
          <Button size="icon" variant="ghost" className="h-8 w-8 rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive" onClick={onDelete} aria-label="Excluir">
            <Trash2 className="h-4 w-4" />
          </Button>
        ) : null}
      </div>
    );

    return (
      <>
        {/* Mobile: linha compacta — imagem, nome (até 2 linhas), SKU/marca/estoque,
            quantidade digitável (3 dígitos) e comando de adicionar ao carrinho */}
        <div
          data-store-product={anchorId}
          className={cn(
            "product-card group flex cursor-pointer items-stretch gap-2.5 px-2 py-3 sm:hidden",
            className,
          )}
          onClick={() => onEdit?.()}
        >
          {/* A arte do produto é o elemento de maior peso da linha: ocupa
              toda a altura (da descrição até a faixa de quantidade/adicionar)
              com largura generosa para leitura clara do item. */}
          <div className="relative w-[92px] min-h-[92px] shrink-0 self-stretch overflow-hidden rounded-[14px] bg-black/[0.04] ring-1 ring-black/[0.07]">
            {thumbTall}
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {/* Linha 1 — descrição do produto (até 2 linhas).
                O preço não fica mais ao lado da descrição: ele virou o
                próprio título do botão de adicionar (ícone do carrinho +
                valor), evitando duplicar o valor na linha. */}
            <p
              className="product-card-list-title line-clamp-2 min-w-0 text-[13px] font-semibold leading-[1.25] tracking-[-0.01em] text-foreground"
              title={product.name}
            >
              {product.name}
            </p>

            {/* Linha 2 — referência à esquerda e marca encostada no canto direito */}
            <div className="flex min-w-0 items-center justify-between gap-2 text-[10px] leading-tight">
              {product.sku && (
                <span className="min-w-0 truncate font-mono uppercase tracking-[0.04em] text-[#64748B]">
                  REF: {product.sku}
                </span>
              )}
              {product.internal_code && (
                <span className="min-w-0 shrink-0 truncate font-mono uppercase tracking-[0.04em] text-[#64748B]">
                  COD: {product.internal_code}
                </span>
              )}
              {product.brand && (
                <span
                  className="ml-auto max-w-[55%] shrink-0 truncate text-right text-muted-foreground"
                  title={product.brand}
                >
                  {product.brand}
                </span>
              )}
            </div>

            {accessState ? (
              <PriceAccessControl
                state={accessState}
                onRevealPrice={onRevealPrice}
                className="inline-flex w-fit items-center gap-1 rounded-md border border-[#D9E2E8] bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#17212B] transition hover:bg-[#F1F5F9]"
              />
            ) : null}

            {/* Linha 3 — quantidade disponível, quantidade digitável e adicionar */}
            {mode !== "manage" && (
              <div className="flex items-center gap-1.5" onClick={stop}>
                {showStock && product.stock != null && (
                  <span
                    className={cn(
                      "shrink-0 rounded px-1 py-px text-[9px] font-semibold uppercase tracking-[0.03em]",
                      out ? "bg-destructive/10 text-destructive" : "bg-[#E8F8EE] text-[#168A46]",
                    )}
                  >
                    {out ? "Esgotado" : `${product.stock} un.`}
                  </span>
                )}
                {out ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 w-full min-w-0 shrink-0 gap-1 rounded-lg border-[#12B76A]/35 bg-[#E8F8EE] text-[11px] font-semibold text-[#168A46] hover:bg-[#D6F2E1]"
                    onClick={() => setNotifyOpen(true)}
                  >
                    <BellRing className="h-3.5 w-3.5" /> Avise-me
                  </Button>
                ) : purchaseLocked ? null : (
                  <>
                    <QtyStepper value={qty} onChange={setQty} max={product.stock ?? undefined} bare compact />
                    <button
                      type="button"
                      onClick={() => onAdd?.(qty)}
                      aria-label={mode === "cart" ? `Adicionar ao carrinho ${showPrice ? formatPrice(product.price) : ""}`.trim() : `Adicionar ao orçamento ${showPrice ? formatPrice(product.price) : ""}`.trim()}
                      title={showPrice ? `Adicionar ${formatPrice(product.price)}` : "Adicionar"}
                      className="relative flex h-8 min-w-0 flex-1 items-center justify-center gap-1 overflow-hidden rounded-lg bg-[#12B76A] px-2 text-[11px] font-bold uppercase tracking-[0.05em] text-white transition hover:bg-[#0FA968] active:scale-[0.98]"
                    >
                      <ShoppingCart className="relative h-3.5 w-3.5 shrink-0" />
                      <span className="relative truncate tabular-nums tracking-[-0.01em]">
                        {showPrice ? formatPrice(product.price) : "Adicionar"}
                      </span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {mode === "manage" && onDelete && (
            <div className="flex shrink-0 items-center" onClick={stop}>
              <Button size="icon" variant="ghost" className="h-8 w-8 rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive" onClick={onDelete} aria-label="Excluir">
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>

        {/* Desktop: linha em colunas — nome/referência, preço/estoque e ações */}
        <div
          data-store-product={anchorId}
          className={cn(
            "product-card group hidden cursor-pointer items-center gap-3 sm:flex",
            className,
          )}
          onClick={() => onEdit?.()}
        >
          <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-2xl bg-black/[0.04] ring-1 ring-black/[0.04]">
            {thumb}
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="min-w-0 truncate text-[15px] font-semibold leading-tight tracking-[-0.015em] text-foreground" title={product.name}>
              {product.name}
            </p>
            <p className="min-w-0 truncate text-xs text-muted-foreground">
              {product.sku && <span className="font-mono text-[11px] font-medium uppercase tracking-wide">REF: {product.sku}</span>}
              {product.sku && product.internal_code && <span aria-hidden className="mx-1">·</span>}
              {product.internal_code && <span className="font-mono text-[11px] font-medium uppercase tracking-wide">COD: {product.internal_code}</span>}
              {(product.sku || product.internal_code) && product.brand && <span aria-hidden className="mx-1">·</span>}
              {product.brand && <span>{product.brand}</span>}
            </p>
          </div>

          {/* Coluna de estoque: o preço não aparece mais aqui — ele é o
              título do botão de adicionar (ícone do carrinho + valor). */}
          <div className="w-24 shrink-0 text-right">
            {showStock && product.stock != null && (
              <p className={cn("whitespace-nowrap text-xs", out ? "text-destructive" : "text-muted-foreground")}>
                {out ? "Esgotado" : `${product.stock} em estoque`}
              </p>
            )}
          </div>

          {actions}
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
      data-store-product={anchorId}
      className={cn(
        "product-card group flex h-full flex-col overflow-hidden rounded-[18px] border border-[#D9E2E8] bg-white text-[#17212B] shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-shadow hover:shadow-[0_8px_22px_rgba(15,23,42,0.10)]",
        className,
      )}
    >
      <div
        className={cn(
          "relative aspect-square w-full overflow-hidden bg-white",
          onEdit && "cursor-pointer",
        )}
        onClick={() => onEdit?.()}
      >
        {product.image_url || product.image_thumbnail_url ? (
          <ProductImage
            src={product.image_thumbnail_url || product.image_url!}
            fallbackSrc={product.image_url}
            alt={product.name}
            contain
          />
        ) : (
          <div className="grid h-full w-full place-items-center text-[#9AA8B5]">
            <Package className="h-8 w-8" />
          </div>
        )}
        {out && (
          <span className="absolute left-2 top-2 rounded-md bg-destructive px-2 py-1 text-[10px] font-semibold text-destructive-foreground">
            Esgotado
          </span>
        )}
        {mode === "manage" && onDelete && (
          <button
            onClick={(e) => { stop(e); onDelete(); }}
            className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-lg bg-white/95 text-destructive shadow-sm"
            aria-label="Excluir"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className={cn("flex min-h-0 flex-1 flex-col px-2.5 pb-2.5 pt-2", onEdit && "cursor-pointer")} onClick={() => onEdit?.()}>
        {(product.sku || product.brand) && (
          /* Linha do SKU: REF à esquerda e a MARCA no lado oposto (direita). */
          <div className="mb-1.5 flex items-center justify-between gap-1.5">
            {product.sku ? (
              <span className="min-w-0 max-w-full truncate rounded-md bg-[#E8F8EE] px-2 py-1 font-mono text-[9px] font-bold uppercase tracking-[0.08em] text-[#159447]">
                REF: {product.sku}
              </span>
            ) : (
              <span aria-hidden />
            )}
            {product.brand && (
              <span
                className="ml-auto min-w-0 max-w-[55%] shrink-0 truncate text-right text-[10px] font-medium uppercase leading-tight text-[#8795A1]"
                title={product.brand}
              >
                {product.brand}
              </span>
            )}
          </div>
        )}

        <p className="line-clamp-2 min-h-[2.25rem] text-center text-[12px] font-semibold leading-[1.35] text-[#17212B] sm:text-[13px]" title={product.name}>
          {product.name}
        </p>

        {mode !== "manage" && (
          /* Na grade o preço também não aparece ao lado do nome: ele é o
             título do botão de adicionar (ícone do carrinho + valor).
             Aqui ficam o COD (no lugar onde ficava a marca) e o estoque. */
          <div className="mt-2 flex items-end justify-between gap-2">
            <p
              className="min-w-0 truncate font-mono text-[10px] font-semibold uppercase tracking-[0.04em] text-[#8795A1]"
              title={product.internal_code ? `COD: ${product.internal_code}` : undefined}
            >
              {product.internal_code ? `COD: ${product.internal_code}` : "—"}
            </p>
            {showStock && product.stock != null && (
              <p className={cn("shrink-0 text-right text-[10px]", out ? "text-destructive" : "text-[#8795A1]")}>
                {out ? "Avisar-me quando chegar" : `${product.stock} un.`}
              </p>
            )}
          </div>
        )}

        {mode !== "manage" && accessState ? (
          <PriceAccessControl
            state={accessState}
            onRevealPrice={onRevealPrice}
            className="mt-2 flex h-7 w-full shrink-0 items-center justify-center gap-1 rounded-lg border border-[#D9E2E8] bg-white text-[10px] font-semibold text-[#17212B] transition hover:bg-[#F1F5F9]"
          />
        ) : null}

        {mode !== "manage" && (
          <>
            <div className="product-card-actions mt-2 grid w-full min-w-0 shrink-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-1.5 overflow-visible sm:gap-2" onClick={stop}>
              {out ? (
                <Button size="sm" variant="outline" className="col-span-2 h-9 w-full min-w-0 gap-1 rounded-xl border-[#35B66A] px-2 text-[10px] font-semibold text-[#168A46] hover:bg-[#E8F8EE]" onClick={() => setNotifyOpen(true)}>
                  <BellRing className="h-3.5 w-3.5" /> Avise-me
                </Button>
              ) : purchaseLocked ? null : (
                <>
                  <div className="self-start">
                    <QtyStepper value={qty} onChange={setQty} max={product.stock ?? undefined} compact borderless />
                  </div>
                  <Button
                    size="sm"
                    className="relative flex h-8 min-w-0 shrink-0 flex-nowrap items-center justify-center gap-1 overflow-hidden rounded-xl bg-[#12B76A] px-1 text-[9px] font-bold text-white shadow-[0_4px_12px_rgba(18,183,106,0.22)] transition hover:bg-[#0FA968] hover:shadow-[0_6px_16px_rgba(18,183,106,0.28)] active:scale-[0.98] sm:px-1.5"
                    onClick={() => onAdd?.(qty)}
                    title={showPrice ? `Adicionar ${formatPrice(product.price)}` : "Adicionar"}
                    aria-label={mode === "cart" ? `Adicionar ao carrinho ${showPrice ? formatPrice(product.price) : ""}`.trim() : `Adicionar ao orçamento ${showPrice ? formatPrice(product.price) : ""}`.trim()}
                  >
                    <ShoppingCart className="relative hidden h-3 w-3 shrink-0 min-[380px]:block" />
                    <span className="product-price-fit relative whitespace-nowrap leading-none">
                      {showPrice ? formatPrice(product.price) : "Adicionar"}
                    </span>
                  </Button>
                </>
              )}
            </div>
          </>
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
