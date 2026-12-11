/**
 * Tipo da loja virtual (pública x privada).
 *
 * Fonte única de verdade compartilhada entre:
 *  - CRM → Personalizar loja (`storefront-customize-page.tsx`), onde o dono
 *    da distribuidora (ou um usuário explicitamente autorizado) escolhe;
 *  - a loja virtual (`store.$slug.tsx`), que mantém o catálogo visível e
 *    libera os preços apenas para quem tem conta na plataforma;
 *  - os testes unitários (`src/lib/__tests__/store-type.test.ts`).
 *
 * A decisão é gravada em `companies.store_type` e validada NO BANCO
 * (RPC `b2b_set_store_type` + trigger `protect_company_store_type` +
 * RLS). O frontend nunca é a única barreira.
 *
 * Relação com o modo de acesso (`store-access-mode.ts`):
 *  - `store_type = 'public'`  → loja pública (visitante anônimo navega);
 *  - `store_type = 'private'` → loja privada (o catálogo continua visível,
 *    mas os preços só aparecem para quem entra na conta);
 *  - `store_access_mode = 'approval'` continua sendo o modo "apenas com
 *    autorização" (exige aprovação da distribuidora).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

/** `public` = loja pública. `private` = loja privada (exige conta). */
export type StoreType = "public" | "private";

export const STORE_TYPE_PUBLIC: StoreType = "public";
export const STORE_TYPE_PRIVATE: StoreType = "private";

export const STORE_TYPES: StoreType[] = ["public", "private"];

export const STORE_TYPE_LABEL: Record<StoreType, string> = {
  public: "Pública",
  private: "Privada",
};

export const STORE_TYPE_DESCRIPTION: Record<StoreType, string> = {
  public:
    "Loja pública: qualquer visitante navega pelo catálogo, sem precisar entrar com uma conta.",
  private:
    "Loja privada: o catálogo continua visível para todos, mas os preços só são liberados para quem tem conta na plataforma — o visitante anônimo vê o botão “Ver preço” e é convidado a entrar ou criar conta.",
};

/** Normaliza o valor vindo do banco (ou de URL/estado local) para um tipo válido. */
export function normalizeStoreType(value: unknown): StoreType {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw === "private" ? STORE_TYPE_PRIVATE : STORE_TYPE_PUBLIC;
}

/** A loja é privada (o preço só é liberado para quem tem conta)? */
export function isPrivateStore(value: unknown): boolean {
  return normalizeStoreType(value) === STORE_TYPE_PRIVATE;
}

export function storeTypeLabel(value: unknown): string {
  return STORE_TYPE_LABEL[normalizeStoreType(value)];
}

export function storeTypeDescription(value: unknown): string {
  return STORE_TYPE_DESCRIPTION[normalizeStoreType(value)];
}

/** De onde veio a leitura do tipo (diagnóstico do aviso no CRM). */
export type StoreTypeSource = "rpc" | "column" | "fallback";

/**
 * Lê o tipo da loja de forma TOLERANTE: o banco real pode ainda não ter a
 * migration `20261208130000_store_access_mode.sql` aplicada (neste caso a
 * coluna `companies.store_type` e a função `b2b_store_type` não existem).
 *
 * Nesses casos o app NÃO QUEBRA: devolve o tipo efetivo `public`
 * (comportamento anterior) e `available: false`, para que a interface possa
 * avisar que a migration precisa ser aplicada.
 */
export async function readStoreType(
  client: SupabaseClient<any>,
  companyId: string,
): Promise<{
  type: StoreType;
  available: boolean;
  source: StoreTypeSource;
  detail?: string;
}> {
  if (!companyId) {
    return { type: STORE_TYPE_PUBLIC, available: false, source: "fallback" };
  }

  const details: string[] = [];

  // 1) RPC (SECURITY DEFINER): funciona mesmo sem privilégio direto na coluna.
  try {
    const { data, error } = await client.rpc("b2b_store_type", {
      p_company_id: companyId,
    });
    if (!error && data != null) {
      return { type: normalizeStoreType(data), available: true, source: "rpc" };
    }
    if (error?.message) details.push(error.message);
  } catch (e) {
    details.push(e instanceof Error ? e.message : String(e));
  }

  // 2) Coluna direta (pode exigir privilégio de SELECT).
  try {
    const { data, error } = await client
      .from("companies")
      .select("store_type")
      .eq("id", companyId)
      .maybeSingle();
    if (!error && data != null) {
      return {
        type: normalizeStoreType((data as any)?.store_type),
        available: true,
        source: "column",
      };
    }
    if (error?.message) details.push(error.message);
  } catch (e) {
    details.push(e instanceof Error ? e.message : String(e));
  }

  // 3) Migration não aplicada: tipo efetivo 'public' + sinaliza indisponibilidade.
  return {
    type: STORE_TYPE_PUBLIC,
    available: false,
    source: "fallback",
    detail: details.length ? Array.from(new Set(details)).join(" · ") : undefined,
  };
}

/**
 * Grava o tipo da loja pelo BACKEND (RPC `b2b_set_store_type`).
 * A RPC valida a autorização no banco — o chamador não decide.
 */
export async function setStoreType(
  client: SupabaseClient<any>,
  companyId: string,
  type: StoreType,
): Promise<StoreType> {
  const { data, error } = await client.rpc("b2b_set_store_type", {
    p_company_id: companyId,
    p_type: type,
  });
  if (error) throw error;
  const returned = typeof data === "string" ? data : type;
  return normalizeStoreType(returned);
}
