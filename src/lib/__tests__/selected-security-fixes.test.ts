import { describe, expect, it } from "vitest";
import { decodeProductImageBase64, PRODUCT_IMAGE_MAX_BYTES } from "../product-image-validation.server";
import { safeStoreRecoveryOrigin, storeRecoveryPath } from "../store-recovery";
import { storeCategoryChildLabel } from "../store-category-label";
import { imageUploaderStats, type ImageUploadEvent } from "../image-uploader-stats";

function pngBase64(): string {
  const bytes = Buffer.alloc(16);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  return bytes.toString("base64");
}

describe("origem da recuperação de senha", () => {
  it("aceita o domínio oficial e rejeita um domínio escolhido pelo visitante", () => {
    expect(safeStoreRecoveryOrigin("https://uvendedor.com/qualquer/caminho")).toBe("https://uvendedor.com");
    expect(safeStoreRecoveryOrigin("https://uvendedor.com.evasio.example")).toBeNull();
    expect(safeStoreRecoveryOrigin("https://example.com")).toBeNull();
  });

  it("monta o retorno somente com o slug codificado", () => {
    expect(storeRecoveryPath("loja / teste")).toBe("/redefinir-senha?slug=loja%20%2F%20teste");
  });
});

describe("validação de imagens antes do armazenamento", () => {
  it("aceita bytes compatíveis com o tipo declarado", () => {
    expect(decodeProductImageBase64(pngBase64(), "image/png").length).toBe(16);
  });

  it("recusa tipo falso, Base64 inválido e excesso de tamanho", () => {
    expect(() => decodeProductImageBase64(pngBase64(), "image/jpeg")).toThrow("não corresponde");
    expect(() => decodeProductImageBase64("não-base64", "image/png")).toThrow("Base64");
    const oversized = Buffer.alloc(PRODUCT_IMAGE_MAX_BYTES + 1).toString("base64");
    expect(() => decodeProductImageBase64(oversized, "image/png")).toThrow("5 MB");
  });
});

describe("rótulos e agregação sem identificadores internos", () => {
  it("lê subcategorias longas sem usar a expressão regular vulnerável", () => {
    const label = `Calotas / ${" ".repeat(20_000)}Aro 13`;
    expect(storeCategoryChildLabel(label)).toBe("Aro 13");
    expect(storeCategoryChildLabel("Aro 13")).toBe("Aro 13");
  });

  it("agrupa o painel sanitizado pelo nome, sem colocar todos como desconhecidos", () => {
    const events: ImageUploadEvent[] = [
      { user_id: null, user_name: "Ana", entity_id: null, created_at: "2026-12-20T10:00:00Z" },
      { user_id: null, user_name: "Ana", entity_id: null, created_at: "2026-12-20T11:00:00Z" },
      { user_id: null, user_name: "Bruno", entity_id: null, created_at: "2026-12-20T12:00:00Z" },
    ];
    const stats = imageUploaderStats(events);
    expect(stats.map((item) => [item.name, item.uploads])).toEqual([["Ana", 2], ["Bruno", 1]]);
  });
});
