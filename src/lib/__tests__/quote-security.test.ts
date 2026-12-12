import { describe, expect, it } from "vitest";
import {
  adjustedQuoteUnitPrice,
  priceQuoteItems,
  resolveQuoteDiscount,
  resolveQuotePriceList,
  type QuotePriceList,
} from "@/lib/quote-security";

const standard: QuotePriceList = { id: "standard", name: "Padrão", is_default: true, adjustment_type: "INCREASE", adjustment_percent: 0 };
const reduced: QuotePriceList = { id: "reduced", name: "Especial", is_default: false, adjustment_type: "DECREASE", adjustment_percent: 10 };
const products = [{ id: "product-1", name: "Produto", sku: "REF-1", price: 100 }];

describe("quote pricing authorization", () => {
  it("lets only the owner choose an arbitrary price list", () => {
    expect(resolveQuotePriceList([standard, reduced], { canChoose: true, requestedId: "reduced" })?.id).toBe("reduced");
    expect(resolveQuotePriceList([standard, reduced], { canChoose: false, requestedId: "reduced" })?.id).toBe("standard");
  });

  it("uses the customer-assigned list when the seller cannot choose", () => {
    expect(resolveQuotePriceList([standard, reduced], { canChoose: false, customerPriceListId: "reduced" })?.id).toBe("reduced");
  });

  it("derives the reduced unit price from the catalog", () => {
    expect(adjustedQuoteUnitPrice(100, reduced)).toBe(90);
  });

  it("rejects a new item discount from a seller", () => {
    expect(() => priceQuoteItems([{ product_id: "product-1", quantity: 1, discount_pct: 10 }], products, standard, {
      canApplyDiscounts: false,
      existingLines: [],
    })).toThrow("Somente proprietário ou gerente");
  });

  it("allows a manager to discount using the server-derived catalog price", () => {
    const result = priceQuoteItems([{ product_id: "product-1", quantity: 2, discount_pct: 10 }], products, standard, {
      canApplyDiscounts: true,
      existingLines: [],
    });
    expect(result.items[0]?.price).toBe(90);
    expect(result.subtotal).toBe(180);
  });

  it("lets a seller preserve, but not increase, an existing item discount", () => {
    const existingLines = [{ product_id: "product-1", price: 90 }];
    const preserved = priceQuoteItems([{ product_id: "product-1", quantity: 1, discount_pct: 10 }], products, standard, {
      canApplyDiscounts: false,
      existingLines,
    });
    expect(preserved.items[0]?.price).toBe(90);
    expect(() => priceQuoteItems([{ product_id: "product-1", quantity: 1, discount_pct: 20 }], products, standard, {
      canApplyDiscounts: false,
      existingLines,
    })).toThrow("Somente proprietário ou gerente");
  });

  it("rejects a new order discount from a seller", () => {
    expect(() => resolveQuoteDiscount({ requested: 10, subtotal: 100, canApply: false })).toThrow("Somente proprietário ou gerente");
    expect(resolveQuoteDiscount({ requested: 0, subtotal: 100, canApply: false })).toBe(0);
  });

  it("lets a seller preserve an existing order discount without exceeding the subtotal", () => {
    expect(resolveQuoteDiscount({ requested: 10, subtotal: 100, canApply: false, previous: 10 })).toBe(10);
    expect(resolveQuoteDiscount({ requested: 10, subtotal: 8, canApply: false, previous: 10 })).toBe(8);
    expect(() => resolveQuoteDiscount({ requested: 20, subtotal: 100, canApply: false, previous: 10 })).toThrow("Somente proprietário ou gerente");
  });
});
