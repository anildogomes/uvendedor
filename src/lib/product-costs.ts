import { supabase } from "@/integrations/supabase/client";

type CostRow = { id: string; cost_price: number | null };
type CostRpc = (fn: "product_costs", args: { _company: string; _ids: string[] }) => PromiseLike<{ data: CostRow[] | null; error: { message: string } | null }>;

/**
 * Valor de compra dos produtos. A coluna não é legível diretamente: a consulta protegida
 * só devolve linhas para o proprietário da empresa ou admin da plataforma. Sem acesso, o mapa volta vazio.
 */
export async function fetchProductCosts(companyId: string, ids: string[]): Promise<Map<string, number | null>> {
  const costs = new Map<string, number | null>();
  const rpc = supabase.rpc.bind(supabase) as unknown as CostRpc;
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await rpc("product_costs", { _company: companyId, _ids: ids.slice(i, i + 200) });
    if (error) throw new Error(error.message);
    for (const row of data ?? []) costs.set(row.id, row.cost_price == null ? null : Number(row.cost_price));
  }
  return costs;
}
