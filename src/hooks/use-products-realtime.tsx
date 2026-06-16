import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Subscribes to realtime changes on public.products for a given company.
 * Returns a tick that increments on every change — include it in your
 * search useEffect deps to retrigger the query.
 */
export function useProductsRealtime(companyId: string | null | undefined) {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!companyId) return;
    const channel = supabase
      .channel(`products-${companyId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "products", filter: `company_id=eq.${companyId}` },
        () => setTick((t) => t + 1),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [companyId]);

  return tick;
}
