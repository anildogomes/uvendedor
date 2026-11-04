import { describe, expect, it } from "vitest";
import { formatImportDate, importProductSchema, importProgress, isImportActive, IMPORT_UPLOAD_BATCH } from "../product-import-jobs";

describe("background imports", () => {
  it("accepts XLSX product data but never includes spreadsheet images", () => {
    const product = importProductSchema.parse({ name: "Produto A", sku: "XX", brand: "XX", internal_code: "XY", price: 180, stock: 0, image_url: "unwanted" });
    expect(product).not.toHaveProperty("image_url");
    expect(product.stock).toBe(0);
  });
  it("uses controlled upload batches for a catalog over 100000 products", () => {
    const count = 100001;
    expect(IMPORT_UPLOAD_BATCH).toBe(1000);
    expect(Math.ceil(count / IMPORT_UPLOAD_BATCH)).toBe(101);
  });
  it("shows 50 percent for half of 100000 products", () => {
    expect(importProgress(50000, 100000)).toBe(50);
  });
  it("stops progress refreshes for completed and failed imports", () => {
    expect(isImportActive("processing")).toBe(true);
    expect(isImportActive("completed")).toBe(false);
    expect(isImportActive("failed")).toBe(false);
  });
  it("records conclusion dates and times in Fortaleza", () => {
    const result = formatImportDate("2026-11-04T19:31:00Z");
    expect(result).toContain("04/11/2026");
    expect(result).toContain("16:31:00");
  });
  it("rejects invalid prices before replacing the catalog", () => {
    expect(importProductSchema.safeParse({ name: "A", sku: "XX", brand: null, price: -1, stock: 0 }).success).toBe(false);
  });
});