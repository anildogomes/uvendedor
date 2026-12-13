/**
 * Visibilidade dos preços da loja virtual (coluna `companies.visibilidade_precos`).
 *
 * - `publica`  → qualquer visitante da loja vê o preço dos produtos;
 * - `privada` → o preço fica oculto; o visitante precisa solicitar acesso e
 *                ser aprovado pela distribuidora (vínculo em
 *                `distribuidor_lojistas`; a fila legada `acessos_loja` guarda
 *                apenas o espelho do CNPJ aprovado).
 *
 * A gravação é sempre validada NO BANCO (RPC `loja_set_visibilidade_precos`,
 * SECURITY DEFINER): só o gestor/owner da empresa (ou o admin do SaaS)
 * altera o valor. O frontend nunca é a única barreira.
 *
 * A leitura é TOLERANTE: se a migration
 * `20261209120000_loja_acessos_visibilidade_precos.sql` ainda não foi
 * aplicada no banco (coluna/RPC ausentes), o app não quebra — devolve o
 * valor efetivo `publica` e `available: false`.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

/** `publica` = preços visíveis. `privada` = preços só para acesso aprovado. */
export type PriceVisibilityMode = "publica" | "privada";

export const PRICE_VISIBILITY_PUBLIC: PriceVisibilityMode = "publica";
export const PRICE_VISIBILITY_PRIVATE: PriceVisibilityMode = "privada";

export const PRICE_VISIBILITY_MODES: PriceVisibilityMode[] = ["publica", "privada"];

export const PRICE_VISIBILITY_LABEL: Record<PriceVisibilityMode, string> = {
  publica: "Loja pública",
  privada: "Loja privada",
};

export const PRICE_VISIBILITY_DESCRIPTION: Record<PriceVisibilityMode, string> = {
  publica:
    "Qualquer visitante vê os preços dos produtos, sem precisar entrar com uma conta.",
  privada:
    "Os preços ficam ocultos: o visitante precisa solicitar acesso e ser aprovado por você.",
};

/** Normaliza o valor vindo do banco (ou do estado local) para um modo válido. */
export function normalizePriceVisibilityMode(value: unknown): PriceVisibilityMode {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw === "privada" ? PRICE_VISIBILITY_PRIVATE : PRICE_VISIBILITY_PUBLIC;
}

export function priceVisibilityLabel(value: unknown): string {
  return PRICE_VISIBILITY_LABEL[normalizePriceVisibilityMode(value)];
}

export function priceVisibilityDescription(value: unknown): string {
  return PRICE_VISIBILITY_DESCRIPTION[normalizePriceVisibilityMode(value)];
}

/** De onde veio a leitura (diagnóstico do aviso no CRM). */
export type PriceVisibilitySource = "rpc" | "column" | "fallback";

/**
 * Lê a visibilidade de preços de forma tolerante.
 *
 * 1) RPC `loja_get_visibilidade_precos` (SECURITY DEFINER);
 * 2) coluna direta `companies.visibilidade_precos`;
 * 3) fallback: `publica` + `available: false` (migration ainda não aplicada).
 */
export async function readPriceVisibilityMode(
  client: SupabaseClient<any>,
  companyId: string,
): Promise<{
  mode: PriceVisibilityMode;
  available: boolean;
  source: PriceVisibilitySource;
  detail?: string;
}> {
  if (!companyId) {
    return { mode: PRICE_VISIBILITY_PUBLIC, available: false, source: "fallback" };
  }

  const details: string[] = [];

  // 1) RPC (funciona mesmo sem privilégio direto na coluna).
  try {
    const { data, error } = await client.rpc("loja_get_visibilidade_precos", {
      p_empresa_id: companyId,
    });
    if (!error && data != null) {
      return {
        mode: normalizePriceVisibilityMode(data),
        available: true,
        source: "rpc",
      };
    }
    if (error?.message) details.push(error.message);
  } catch (e) {
    details.push(e instanceof Error ? e.message : String(e));
  }

  // 2) Coluna direta (pode exigir privilégio de SELECT).
  try {
    const { data, error } = await client
      .from("companies")
      .select("visibilidade_precos")
      .eq("id", companyId)
      .maybeSingle();
    if (!error && data != null) {
      return {
        mode: normalizePriceVisibilityMode((data as any)?.visibilidade_precos),
        available: true,
        source: "column",
      };
    }
    if (error?.message) details.push(error.message);
  } catch (e) {
    details.push(e instanceof Error ? e.message : String(e));
  }

  // 3) Migration não aplicada: comportamento anterior + sinaliza.
  return {
    mode: PRICE_VISIBILITY_PUBLIC,
    available: false,
    source: "fallback",
    detail: details.length ? Array.from(new Set(details)).join(" · ") : undefined,
  };
}

/**
 * Grava a visibilidade de preços pelo BACKEND (RPC `loja_set_visibilidade_precos`).
 * A RPC valida a autorização no banco — o chamador não decide.
 *
 * Se a RPC ainda não existir (migration não aplicada), tenta gravar direto
 * na coluna (sujeito à RLS de `companies`).
 */
export async function savePriceVisibilityMode(
  client: SupabaseClient<any>,
  companyId: string,
  mode: PriceVisibilityMode,
): Promise<PriceVisibilityMode> {
  const normalized = normalizePriceVisibilityMode(mode);

  try {
    const { data, error } = await client.rpc("loja_set_visibilidade_precos", {
      p_empresa_id: companyId,
      p_visibilidade: normalized,
    });
    if (!error) {
      return normalizePriceVisibilityMode(typeof data === "string" ? data : normalized);
    }
    // A RPC não existe no banco: cai para a coluna direta.
    const { error: updateError } = await client
      .from("companies")
      .update({ visibilidade_precos: normalized } as any)
      .eq("id", companyId);
    if (updateError) throw updateError;
    return normalized;
  } catch (e) {
    throw e instanceof Error ? e : new Error(String(e));
  }
}
