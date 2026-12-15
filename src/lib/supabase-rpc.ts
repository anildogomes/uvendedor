/**
 * Helpers compartilhados para chamadas RPC do Supabase no front-end.
 *
 * `distribuidor-lojistas.ts` e `store-access-unified.ts` (e outros clientes de
 * filas) repetiam o mesmo wrapper de `client.rpc(...)` e a mesma detecção de
 * "RPC ainda não instalada no banco". Centralizado aqui para manter um único
 * critério de tolerância a migrations pendentes.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RpcClient = SupabaseClient<any, any, any> | any;

/** Executa uma RPC devolvendo sempre `{ data, error }`, sem lançar exceção. */
export function callRpc(
  client: RpcClient,
  fn: string,
  args: Record<string, unknown>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<{ data: any; error: any }> {
  return (
    client.rpc as unknown as (
      f: string,
      a: Record<string, unknown>,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ) => Promise<{ data: any; error: any }>
  )(fn, args);
}

/**
 * `true` quando a RPC (ou a coluna usada por ela) ainda não existe no banco,
 * isto é, a migration correspondente não foi aplicada. Nesse caso o front-end
 * segue em estado neutro em vez de quebrar a tela.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function isMissingRpc(error: any): boolean {
  const message = String(error?.message ?? "").toLowerCase();
  return (
    message.includes("does not exist") ||
    message.includes("não existe") ||
    message.includes("could not find the function") ||
    message.includes("schema cache") ||
    error?.code === "42883" ||
    error?.code === "PGRST202"
  );
}
