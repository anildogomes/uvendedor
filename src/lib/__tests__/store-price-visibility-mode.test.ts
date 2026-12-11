import { describe, expect, it } from "vitest";
import {
  normalizePriceVisibilityMode,
  priceVisibilityDescription,
  priceVisibilityLabel,
  PRICE_VISIBILITY_PRIVATE_WARNING,
} from "@/lib/store-price-visibility-mode";

describe("store-price-visibility-mode", () => {
  it("normaliza os valores aceitos pelo banco", () => {
    expect(normalizePriceVisibilityMode("publica")).toBe("publica");
    expect(normalizePriceVisibilityMode("privada")).toBe("privada");
    expect(normalizePriceVisibilityMode(" PRIVADA ")).toBe("privada");
    expect(normalizePriceVisibilityMode("private")).toBe("publica");
    expect(normalizePriceVisibilityMode(null)).toBe("publica");
    expect(normalizePriceVisibilityMode(undefined)).toBe("publica");
  });

  it("expõe rótulos e descrições das duas opções", () => {
    expect(priceVisibilityLabel("publica")).toBe("Loja pública");
    expect(priceVisibilityLabel("privada")).toBe("Loja privada");
    expect(priceVisibilityDescription("publica")).toMatch(/visitante/i);
    expect(priceVisibilityDescription("privada")).toMatch(/solicitar acesso/i);
  });

  it("mantém o aviso de loja privada", () => {
    expect(PRICE_VISIBILITY_PRIVATE_WARNING).toContain("Solicitações de acesso");
  });
});
