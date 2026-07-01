import { supabase } from "@/integrations/supabase/client";

// Cache: undefined = não sondado ainda; boolean = resultado
let cached: boolean | undefined;
let probe: Promise<boolean> | null = null;

/**
 * Detecta (uma única vez por sessão) se a coluna products.hidden existe.
 * Útil para aplicar filtros `hidden = false` apenas quando a migração já rodou,
 * evitando erros do PostgREST quando a coluna ainda não está no schema cache.
 */
export function hasHiddenColumn(): Promise<boolean> {
  if (cached !== undefined) return Promise.resolve(cached);
  if (probe) return probe;
  probe = (async () => {
    const { error } = await supabase
      .from("products")
      .select("hidden" as any, { head: true, count: "exact" })
      .limit(1);
    if (error) {
      const msg = (error.message || "").toLowerCase();
      const code = (error as any).code;
      if (msg.includes("hidden") || code === "42703" || code === "PGRST204") {
        cached = false;
        return false;
      }
      // Outro erro (rede/RLS): não faça cache — tente novamente depois
      probe = null;
      return false;
    }
    cached = true;
    return true;
  })();
  return probe;
}

/** Aplica `.eq('hidden', false)` somente se a coluna existir. */
export async function applyVisibleFilter<T extends { eq: (...args: any[]) => T }>(q: T): Promise<T> {
  return (await hasHiddenColumn()) ? q.eq("hidden" as any, false as any) : q;
}
