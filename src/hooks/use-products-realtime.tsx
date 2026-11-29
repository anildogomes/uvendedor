import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

type ProductRow = { id: string; image_url: string | null; [k: string]: unknown };
type Payload = { eventType: "INSERT" | "UPDATE" | "DELETE"; new: ProductRow; old: ProductRow };

/**
 * Realtime de produtos por empresa (multi-tenant via filter company_id).
 * - tick: incrementa a cada mudança (use em deps para refetch de busca).
 * - onChange: callback para patch in-place de listas já carregadas.
 *
 * RLS continua valendo: o Postgres só envia ao socket as linhas que o
 * usuário (anon ou autenticado) pode SELECTar, então cada empresa só recebe
 * mudanças da própria loja.
 */
export function useProductsRealtime(
  companyId: string | null | undefined,
  onChange?: (p: Payload) => void,
) {
  const [tick, setTick] = useState(0);
  const cbRef = useRef(onChange);
  cbRef.current = onChange;

  useEffect(() => {
    if (!companyId) return;
    const channel = supabase
      .channel(`products-${companyId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "products", filter: `company_id=eq.${companyId}` },
        (payload) => {
          // Só dispara refetch em INSERT/DELETE ou quando mudam campos de exibição;
          // atualizações de estoque/preço são aplicadas in-place via onChange.
          if (payload.eventType !== "UPDATE") setTick((t) => t + 1);
          cbRef.current?.(payload as unknown as Payload);
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [companyId]);

  return tick;
}
