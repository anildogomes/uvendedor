/**
 * Visibilidade do preço na loja virtual.
 *
 * Regras:
 *  - A distribuidora publica o preço quando `companies.show_prices = true`.
 *  - Quando não publica, o preço do catálogo chega mascarado (NULL) e o
 *    visitante vê o botão "Ver preço".
 *  - Loja PRIVADA (`companies.store_type = 'private'`): o catálogo continua
 *    visível, mas o preço só é liberado para quem tem conta na plataforma —
 *    até lá o card mostra o botão "Ver preço".
 *  - O lojista autenticado COM vínculo aprovado recebe o preço protegido
 *    (RPC `b2b_store_prices`, SECURITY DEFINER) e passa a vê-lo normalmente.
 *  - O botão "Ocultar preços" da loja é uma escolha do visitante e tem
 *    precedência sobre tudo: enquanto ativo, nenhum preço é exibido.
 */

export type StorePriceVisibility = {
  /** O preço deve ser exibido neste card. */
  showPrice: boolean;
  /** O preço está bloqueado para este visitante (botão "Ver preço"). */
  priceLocked: boolean;
};

/**
 * Estado do botão de preço quando a loja tem preços privados
 * (`companies.visibilidade_precos = 'privada'`).
 *
 *  - `locked`  → visitante sem acesso: mostra o botão "Ver preço";
 *  - `pending` → solicitation em análise: "Aguardando aprovação" (desabilitado);
 *  - `denied`  → acesso recusado/bloqueado: "Acesso não autorizado";
 *  - `null`    → o preço é exibido normalmente (ou a loja é pública).
 */
export type StorePriceAccessState = "locked" | "pending" | "denied";

export function storePriceAccessState({
  priceVisible,
  privatePrices,
  access,
}: {
  /** O preço já pode ser exibido para este visitante? */
  priceVisible: boolean;
  /** A loja está no modo de preços privados? */
  privatePrices: boolean;
  /** Status do pedido de acesso do visitante. */
  access?: "pendente" | "aprovado" | "recusado" | "bloqueado" | null;
}): StorePriceAccessState | null {
  if (priceVisible) return null;
  if (!privatePrices) return null;

  if (access === "pendente") return "pending";
  if (access === "recusado" || access === "bloqueado") return "denied";
  return "locked";
}

export function storePriceVisibility({
  showPrices,
  hiddenByVisitor = false,
  protectedPrice = null,
  privateStore = false,
  privateAccess = false,
}: {
  /** `companies.show_prices` da distribuidora. */
  showPrices: boolean | null | undefined;
  /** O visitante apertou o botão "Ocultar preços" da loja. */
  hiddenByVisitor?: boolean;
  /** Preço protegido já liberado (lojista cadastrado / vínculo aprovado). */
  protectedPrice?: number | null;
  /** Loja privada (`companies.store_type = 'private'`). */
  privateStore?: boolean;
  /** O visitante tem conta na plataforma (acesso liberado da loja privada). */
  privateAccess?: boolean;
}): StorePriceVisibility {
  if (hiddenByVisitor) return { showPrice: false, priceLocked: false };
  const hasProtected = protectedPrice != null;
  if (privateStore) {
    // Loja privada: o preço só aparece depois do login (ou com o preço
    // protegido liberado pelo backend).
    if (hasProtected) return { showPrice: true, priceLocked: false };
    if (privateAccess && showPrices !== false) return { showPrice: true, priceLocked: false };
    return { showPrice: false, priceLocked: true };
  }
  if (showPrices !== false) return { showPrice: true, priceLocked: false };
  return { showPrice: hasProtected, priceLocked: !hasProtected };
}
