/**
 * Modo de acesso da loja virtual (acesso livre x apenas com autorização).
 *
 * Fonte única de verdade compartilhada entre:
 *  - CRM → Personalizar loja (`storefront-customize-page.tsx`), onde o dono
 *    da distribuidora (ou um usuário explicitamente autorizado) decide;
 *  - a loja virtual (`store.$slug.tsx`), que esconde o catálogo quando a
 *    loja é restrita e o visitante ainda não tem acesso aprovado;
 *  - os testes unitários (`src/lib/__tests__/store-access-mode.test.ts`).
 *
 * A decisão é gravada em `companies.store_access_mode` e validada NO BANCO
 * (RPC `b2b_set_store_access_mode` + trigger `protect_company_store_access_mode`
 * + políticas de RLS). O frontend nunca é a única barreira.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

/** `public` = catálogo liberado para qualquer visitante. `approval` = só lojistas aprovados. */
export type StoreAccessMode = "public" | "approval";

export const STORE_ACCESS_MODE_PUBLIC: StoreAccessMode = "public";
export const STORE_ACCESS_MODE_APPROVAL: StoreAccessMode = "approval";

export const STORE_ACCESS_MODES: StoreAccessMode[] = ["public", "approval"];

export const STORE_ACCESS_MODE_LABEL: Record<StoreAccessMode, string> = {
  public: "Acesso livre",
  approval: "Apenas com autorização",
};

export const STORE_ACCESS_MODE_DESCRIPTION: Record<StoreAccessMode, string> = {
  public:
    "Qualquer visitante navega pelo catálogo da loja, sem precisar de cadastro ou aprovação.",
  approval:
    "O catálogo, as marcas, as categorias e as seções ficam visíveis apenas para lojistas com vínculo aprovado. Os demais precisam solicitar acesso e aguardar a aprovação da distribuidora.",
};

/** Normaliza o valor vindo do banco (ou de URL/estado local) para um modo válido. */
export function normalizeStoreAccessMode(value: unknown): StoreAccessMode {
  const raw = String(value ?? "").trim().toLowerCase();
  return raw === "approval" ? STORE_ACCESS_MODE_APPROVAL : STORE_ACCESS_MODE_PUBLIC;
}

/** A loja é de acesso restrito (catálogo somente para lojistas aprovados)? */
export function isRestrictedStore(mode: unknown): boolean {
  return normalizeStoreAccessMode(mode) === STORE_ACCESS_MODE_APPROVAL;
}

export function storeAccessModeLabel(mode: unknown): string {
  return STORE_ACCESS_MODE_LABEL[normalizeStoreAccessMode(mode)];
}

export function storeAccessModeDescription(mode: unknown): string {
  return STORE_ACCESS_MODE_DESCRIPTION[normalizeStoreAccessMode(mode)];
}

/**
 * Quem pode decidir o modo de acesso da loja.
 * Espelha o helper do banco (`b2b_can_manage_store_access`): dono da
 * distribuidora, administrador da plataforma ou membro ATIVO da própria
 * distribuidora com a permissão explícita `customize_storefront` ou
 * `manage_access_requests`. Nenhuma permissão é concedida automaticamente.
 */
export function canManageStoreAccess(input: {
  isOwner: boolean;
  canCustomizeStorefront: boolean;
  canManageAccessRequests: boolean;
  isPlatformAdmin?: boolean;
}): boolean {
  if (input.isPlatformAdmin) return true;
  return input.isOwner || input.canCustomizeStorefront || input.canManageAccessRequests;
}

/** De onde veio a leitura do modo (diagnóstico do aviso no CRM). */
export type StoreAccessModeSource = "rpc" | "column" | "fallback";

/**
 * Lê o modo de acesso de forma TOLERANTE: o banco real pode ainda não ter a
 * migration `20261208130000_store_access_mode.sql` aplicada (neste caso a
 * coluna `companies.store_access_mode` e as funções da migration não existem).
 *
 * Nesses casos o app NÃO QUEBRA: devolve o modo efetivo `public`
 * (comportamento anterior à implementação) e `available: false`, para que a
 * interface possa avisar que a migration precisa ser aplicada.
 *
 * `source` diz de onde o valor veio (`rpc`, `column` ou `fallback`) e
 * `detail` guarda o último erro do banco — é o que permite ao CRM explicar
 * exatamente o que falta.
 */
export async function readStoreAccessMode(
  client: SupabaseClient<any>,
  companyId: string,
): Promise<{
  mode: StoreAccessMode;
  available: boolean;
  source: StoreAccessModeSource;
  detail?: string;
}> {
  if (!companyId) {
    return { mode: STORE_ACCESS_MODE_PUBLIC, available: false, source: "fallback" };
  }

  const details: string[] = [];

  // 1) RPC (SECURITY DEFINER): funciona mesmo sem privilégio direto na coluna.
  try {
    const { data, error } = await client.rpc("b2b_store_access_mode", {
      p_company_id: companyId,
    });
    if (!error && data != null) {
      return { mode: normalizeStoreAccessMode(data), available: true, source: "rpc" };
    }
    if (error?.message) details.push(error.message);
  } catch (e) {
    details.push(e instanceof Error ? e.message : String(e));
  }

  // 2) Coluna direta (pode exigir privilégio de SELECT).
  try {
    const { data, error } = await client
      .from("companies")
      .select("store_access_mode")
      .eq("id", companyId)
      .maybeSingle();
    if (!error && data != null) {
      return {
        mode: normalizeStoreAccessMode((data as any)?.store_access_mode),
        available: true,
        source: "column",
      };
    }
    if (error?.message) details.push(error.message);
  } catch (e) {
    details.push(e instanceof Error ? e.message : String(e));
  }

  // 3) Migration não aplicada: modo efetivo 'public' + sinaliza indisponibilidade.
  return {
    mode: STORE_ACCESS_MODE_PUBLIC,
    available: false,
    source: "fallback",
    detail: details.length ? Array.from(new Set(details)).join(" · ") : undefined,
  };
}

/**
 * Grava o modo de acesso pelo BACKEND (RPC `b2b_set_store_access_mode`).
 * A RPC valida a autorização no banco — o chamador não decide.
 */
export async function setStoreAccessMode(
  client: SupabaseClient<any>,
  companyId: string,
  mode: StoreAccessMode,
): Promise<StoreAccessMode> {
  const { data, error } = await client.rpc("b2b_set_store_access_mode", {
    p_company_id: companyId,
    p_mode: mode,
  });
  if (error) throw error;
  const returned = typeof data === "string" ? data : mode;
  return normalizeStoreAccessMode(returned);
}
