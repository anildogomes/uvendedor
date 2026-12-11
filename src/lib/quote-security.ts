export interface QuotePriceList {
  id: string;
  name: string;
  is_default: boolean;
  adjustment_type: string;
  adjustment_percent: number | string;
}

export interface QuoteCatalogProduct {
  id: string;
  name: string;
  sku: string | null;
  price: number | string;
}

export interface QuoteItemPricingInput {
  product_id?: string | null | undefined;
  quantity: number;
  discount_pct?: number;
}

export interface ExistingQuoteLine {
  product_id: string | null;
  price: number | string;
}

export interface PricedQuoteItem {
  product_id: string;
  product_name: string;
  product_sku: string | null;
  quantity: number;
  price: number;
  discount_pct: number;
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function safeDatabaseMessage(error: { code?: string }, fallback: string): string {
  return error.code === "23505" ? "Já existe um registro com esses dados." : fallback;
}

export function resolveQuotePriceList(
  lists: QuotePriceList[],
  options: { requestedId?: string | null; customerPriceListId?: string | null; canChoose: boolean },
): QuotePriceList | null {
  const defaultList = lists.find((list) => list.is_default) ?? null;
  const assignedList = options.customerPriceListId
    ? lists.find((list) => list.id === options.customerPriceListId) ?? null
    : null;
  if (options.canChoose && options.requestedId) {
    const requested = lists.find((list) => list.id === options.requestedId);
    if (!requested) throw new Error("Lista de preços não encontrada nesta empresa.");
    return requested;
  }
  return assignedList ?? defaultList;
}

export function adjustedQuoteUnitPrice(productPrice: number | string, list: QuotePriceList | null): number {
  const base = Number(productPrice);
  if (!Number.isFinite(base) || base < 0) throw new Error("Produto com preço inválido.");
  if (!list) return roundMoney(base);
  const percent = Number(list.adjustment_percent);
  if (!Number.isFinite(percent) || percent < 0 || (list.adjustment_type === "DECREASE" && percent > 100)) {
    throw new Error("A lista de preços contém um ajuste inválido.");
  }
  const multiplier = list.adjustment_type === "DECREASE" ? 1 - percent / 100 : 1 + percent / 100;
  return roundMoney(base * multiplier);
}

export function existingDiscountPercent(basePrice: number, previousPrice: number | string): number {
  const previous = Number(previousPrice);
  if (basePrice <= 0 || !Number.isFinite(previous) || previous < 0 || previous > basePrice) return 0;
  return Math.min(100, Math.max(0, (1 - previous / basePrice) * 100));
}

export function priceQuoteItems(
  inputs: QuoteItemPricingInput[],
  products: QuoteCatalogProduct[],
  list: QuotePriceList | null,
  options: { canApplyDiscounts: boolean; existingLines?: ExistingQuoteLine[] },
): { items: PricedQuoteItem[]; subtotal: number } {
  const catalog = new Map(products.map((product) => [product.id, product]));
  const previous = new Map((options.existingLines ?? []).map((line) => [line.product_id, line]));

  const items = inputs.map((input) => {
    if (!input.product_id) throw new Error("Todos os itens precisam estar vinculados a um produto do catálogo.");
    const product = catalog.get(input.product_id);
    if (!product) throw new Error("Um dos produtos não foi encontrado nesta empresa.");
    if (!Number.isInteger(input.quantity) || input.quantity <= 0) throw new Error("Informe quantidades válidas.");

    const basePrice = adjustedQuoteUnitPrice(product.price, list);
    const previousLine = previous.get(input.product_id);
    const previousDiscount = previousLine ? existingDiscountPercent(basePrice, previousLine.price) : 0;
    const requestedDiscount = Number(input.discount_pct ?? 0);
    if (!Number.isFinite(requestedDiscount) || requestedDiscount < 0 || requestedDiscount > 100) {
      throw new Error("Informe um desconto por item entre 0 e 100%.");
    }

    if (!options.canApplyDiscounts) {
      const allowedDiscount = previousLine ? previousDiscount : 0;
      if (Math.abs(requestedDiscount - allowedDiscount) > 0.01) {
        throw new Error("Somente proprietário ou gerente pode alterar descontos.");
      }
    }

    const discount = options.canApplyDiscounts ? requestedDiscount : previousDiscount;
    const price = roundMoney(basePrice * (1 - discount / 100));
    return {
      product_id: product.id,
      product_name: product.name,
      product_sku: product.sku,
      quantity: input.quantity,
      price,
      discount_pct: discount,
    };
  });

  const subtotal = roundMoney(items.reduce((sum, item) => sum + item.quantity * item.price, 0));
  return { items, subtotal };
}

export function resolveQuoteDiscount(options: {
  requested: number;
  subtotal: number;
  canApply: boolean;
  previous?: number | string;
}): number {
  const requested = Number(options.requested);
  if (!Number.isFinite(requested) || requested < 0) throw new Error("Informe um desconto válido.");
  if (options.canApply) return roundMoney(Math.min(requested, options.subtotal));

  if (options.previous === undefined) {
    if (requested > 0.009) throw new Error("Somente proprietário ou gerente pode aplicar descontos.");
    return 0;
  }

  const previous = Number(options.previous);
  if (Math.abs(requested - previous) > 0.009) {
    throw new Error("Somente proprietário ou gerente pode alterar o desconto do orçamento.");
  }
  return roundMoney(Math.min(previous, options.subtotal));
}
