import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

type ProductRow = { id: string; image_url: string | null; brand?: string | null; [k: string]: unknown };
type Payload = {
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: ProductRow | null;
  old: ProductRow | null;
};

type RealtimeBatch = Payload[];

const REALTIME_BATCH_DELAY_MS = 100;\n
/**
 * Realtime de produtos por empresa (multi-tenant via filter company_id).
 * Eventos são acumulados por uma janela curta e entregues em lote, evitando
 * uma atualização de estado para cada item importado ou alterado.
 */
export function useProductsRealtime(
  companyId: string | null | undefined,
  onChange?: (payloads: RealtimeBatch) => void,
) {
  const [tick, setTick] = useState(0);
  const cbRef = useRef(onChange);
  cbRef.current = onChange;

  useEffect(() => {
    if (!companyId) return;

    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;
    const queue: Payload[] = [];

    const flush = () => {
      flushTimer = null;
      if (disposed || queue.length === 0) return;

      const batch = queue.splice(0, queue.length);
      if (batch.some((payload) => payload.eventType === "INSERT" || payload.eventType === "DELETE")) {
        setTick((current) => current + 1);
      }
      cbRef.current?.(batch);
    };

    const enqueue = (payload: Payload) => {
      if (disposed) return;
      queue.push(payload);
      if (flushTimer) return;
      flushTimer = setTimeout(flush, REALTIME_BATCH_DELAY_MS);
    };

    const channel = supabase
      .channel(`products-${companyId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "products", filter: `company_id=eq.${companyId}` },
        (payload) => {
          enqueue({
            eventType: payload.eventType as Payload["eventType"],
            new: (payload.new ?? null) as ProductRow | null,
            old: (payload.old ?? null) as ProductRow | null,
          });
        },
      )
      .subscribe();

    return () => {
      disposed = true;
      if (flushTimer) clearTimeout(flushTimer);
      queue.length = 0;
      void supabase.removeChannel(channel);
    };
  }, [companyId]);

  return tick;
}
