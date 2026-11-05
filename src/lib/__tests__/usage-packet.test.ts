import { describe, expect, it } from "vitest";
import { classifyPath, estimateImageBytes, isPotentialImageTransfer, storagePublicPath, usagePacketSchema } from "../usage/usage-packet";

const base = {
  packetId: "11111111-1111-4111-8111-111111111111",
  clientKey: "22222222-2222-4222-8222-222222222222",
  slug: "ib-autoparts",
  source: "store",
  requests: 3,
  bytesSent: 10,
  bytesReceived: 2048,
  images: [],
};

describe("usage packet rules", () => {
  it("attributes /store/<slug> to the store and /app/<slug> to admin", () => {
    expect(classifyPath("/store/valeu")).toEqual({ slug: "valeu", source: "store" });
    expect(classifyPath("/app/tork/orders")).toEqual({ slug: "tork", source: "admin" });
    expect(classifyPath("/app/tork/produtos/cadastrar")).toEqual({ slug: "tork", source: "import" });
  });
  it("leaves pages outside a company unattributed", () => {
    expect(classifyPath("/admin")).toEqual({ slug: null, source: "other" });
    expect(classifyPath("/select-company")).toEqual({ slug: null, source: "other" });
  });
  it("rejects negative numbers", () => {
    expect(usagePacketSchema.safeParse({ ...base, bytesReceived: -1 }).success).toBe(false);
  });
  it("rejects absurd request counts", () => {
    expect(usagePacketSchema.safeParse({ ...base, requests: 5001 }).success).toBe(false);
  });
  it("rejects unknown fields (tampered packets)", () => {
    expect(usagePacketSchema.safeParse({ ...base, company_id: "x" }).success).toBe(false);
  });
  it("accepts a valid packet", () => {
    expect(usagePacketSchema.safeParse(base).success).toBe(true);
  });
  it("skips cached images", () => {
    expect(isPotentialImageTransfer(0, 5000)).toBe(false);
    expect(isPotentialImageTransfer(5300, 5000)).toBe(true);
  });
  it("counts each image once using its real size and ignores unknown files", () => {
    const sizes = new Map([["product-images/a.jpg", 100], ["product-images/b.jpg", 50]]);
    expect(estimateImageBytes(["product-images/a.jpg", "product-images/a.jpg", "product-images/b.jpg", "product-images/x.jpg"], sizes)).toEqual({ views: 2, bytes: 150 });
  });
  it("extracts the bucket path from a public URL", () => {
    expect(storagePublicPath("https://x.supabase.co/storage/v1/object/public/product-images/c/1.jpg?t=1")).toBe("product-images/c/1.jpg");
  });
});
