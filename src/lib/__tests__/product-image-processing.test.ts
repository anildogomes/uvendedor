import { describe, expect, it, vi, afterEach } from "vitest";
import { validateProductImage, readImageDataUrl, cropProductImage } from "../product-image-processing";

afterEach(() => vi.unstubAllGlobals());

describe("product image browser compatibility", () => {
  it("accepts JPG files when Windows supplies no MIME type", () => {
    expect(() => validateProductImage({ name: "foto.JPG", type: "", size: 100 })).not.toThrow();
  });
  it("rejects non-image files even when renamed inconsistently", () => {
    expect(() => validateProductImage({ name: "foto.jpg", type: "application/pdf", size: 100 })).toThrow();
  });
  it("keeps the existing 8 MB product image limit", () => {
    expect(() => validateProductImage({ name: "foto.jpg", type: "image/jpeg", size: 8 * 1024 * 1024 })).not.toThrow();
    expect(() => validateProductImage({ name: "foto.jpg", type: "image/jpeg", size: 8 * 1024 * 1024 + 1 })).toThrow();
  });
  it("reads images without requiring Blob.arrayBuffer", async () => {
    vi.stubGlobal("FileReader", class {
      result = "data:image/jpeg;base64,/9j/";
      onload?: () => void;
      readAsDataURL() { this.onload?.(); }
    });
    expect(await readImageDataUrl(new Blob(["image"]))).toBe("data:image/jpeg;base64,/9j/");
  });
  it("reports decoding failures rather than leaving Save silently broken", async () => {
    vi.stubGlobal("Image", class {
      onerror?: () => void;
      set src(_value: string) { this.onerror?.(); }
    });
    await expect(cropProductImage("data:image/jpeg;base64,bad", { x: 0, y: 0, width: 10, height: 10 })).rejects.toThrow("abrir");
  });
  it("reports an unavailable canvas instead of dereferencing null", async () => {
    vi.stubGlobal("Image", class {
      onload?: () => void;
      set src(_value: string) { this.onload?.(); }
    });
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => null }) });
    await expect(cropProductImage("data:image/jpeg;base64,ok", { x: 0, y: 0, width: 10, height: 10 })).rejects.toThrow("processar");
  });
});