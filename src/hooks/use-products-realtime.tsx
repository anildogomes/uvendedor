import { useRef } from "react";

type ProductRow = { id: string; image_url: string | null; brand?: string | null; [k: string]: unknown };
type Payload = {
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: ProductRow | null;
  old: ProductRow | null;
};

type RealtimeBatch = Payload[];

/**
 * Realtime de produtos DESATIVADO de propósito (economia de egress).
 *
 * Antes esta assinatura `postgres_changes` na tabela `products` (filtrada por
 * `company_id`) ficava aberta no dashboard, nas telas de pedido e na loja
 * pública. Com milhares de produtos, qualquer importação/edição em massa
 * gerava muitos eventos e reconsultas no navegador de cada visitante.
 *
 * As telas continuam atualizando pelos caminhos normais: carga inicial,
 * paginação (24 itens), busca no servidor e recarga ao voltar o foco para a
 * janela / trocar de página. A API do hook foi mantida (retorna 0 e aceita o
 * callback) para não quebrar quem já o importa.
 */
export function useProductsRealtime(
  _companyId: string | null | undefined,
  _onChange?: (payloads: RealtimeBatch) => void,
) {
  const cbRef = useRef(_onChange);
  cbRef.current = _onChange;
  return 0;
}
