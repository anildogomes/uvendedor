import { describe, it, expect } from "vitest";
import { storePriceVisibility } from "@/lib/store-price-visibility";

describe("storePriceVisibility", () => {
  it("mostra o preço quando a distribuidora publica preços", () => {
    const r = storePriceVisibility({ showPrices: true });
    expect(r.showPrice).toBe(true);
    expect(r.priceLocked).toBe(false);
  });

  it("trata coluna ausente/null como publicação (comportamento anterior)", () => {
    expect(storePriceVisibility({ showPrices: null }).showPrice).toBe(true);
    expect(storePriceVisibility({ showPrices: undefined }).priceLocked).toBe(false);
  });

  it("bloqueia o preço (botão Ver preço) quando a distribuidora não publica", () => {
    const r = storePriceVisibility({ showPrices: false });
    expect(r.showPrice).toBe(false);
    expect(r.priceLocked).toBe(true);
  });

  it("libera o preço para o lojista com preço protegido", () => {
    const r = storePriceVisibility({ showPrices: false, protectedPrice: 12.5 });
    expect(r.showPrice).toBe(true);
    expect(r.priceLocked).toBe(false);
  });

  it("a escolha do visitante (ocultar preços) tem precedência", () => {
    const hidden = storePriceVisibility({ showPrices: true, hiddenByVisitor: true });
    expect(hidden.showPrice).toBe(false);
    expect(hidden.priceLocked).toBe(false);

    const hiddenProtected = storePriceVisibility({
      showPrices: false,
      hiddenByVisitor: true,
      protectedPrice: 9.9,
    });
    expect(hiddenProtected.showPrice).toBe(false);
    expect(hiddenProtected.priceLocked).toBe(false);
  });

  describe("loja privada", () => {
    it("bloqueia o preço do visitante sem conta (botão Ver preço)", () => {
      const r = storePriceVisibility({
        showPrices: true,
        privateStore: true,
        privateAccess: false,
      });
      expect(r.showPrice).toBe(false);
      expect(r.priceLocked).toBe(true);
    });

    it("libera o preço depois do login (lojista cadastrado)", () => {
      const r = storePriceVisibility({
        showPrices: true,
        privateStore: true,
        privateAccess: true,
      });
      expect(r.showPrice).toBe(true);
      expect(r.priceLocked).toBe(false);
    });

    it("libera o preço protegido mesmo sem conta (backend libera)", () => {
      const r = storePriceVisibility({
        showPrices: false,
        protectedPrice: 19.9,
        privateStore: true,
        privateAccess: false,
      });
      expect(r.showPrice).toBe(true);
      expect(r.priceLocked).toBe(false);
    });

    it("mantém o preço bloqueado quando a distribuidora não publica e não há preço protegido", () => {
      const r = storePriceVisibility({
        showPrices: false,
        privateStore: true,
        privateAccess: true,
      });
      expect(r.showPrice).toBe(false);
      expect(r.priceLocked).toBe(true);
    });

    it("a escolha do visitante (ocultar preços) tem precedência na loja privada", () => {
      const r = storePriceVisibility({
        showPrices: true,
        hiddenByVisitor: true,
        privateStore: true,
        privateAccess: true,
      });
      expect(r.showPrice).toBe(false);
      expect(r.priceLocked).toBe(false);
    });
  });
});
