/**
 * Gestão das solicitações de acesso (pedidos de CNPJ) pelo gestor.
 *
 * Todas as regras (permissão do gestor sobre a PRÓPRIA empresa, filtro,
 * busca, paginação e a gravação de `status` / `analisado_em` /
 * `analisado_por`) ficam NO BANCO:
 *  - `loja_listar_acessos`            → lista paginada e filtrada;
 *  - `loja_analisar_acesso`           → aprova / recusa / bloqueia / reativa;
 *  - `loja_contar_acessos_pendentes`  → badge de pendentes no menu.
 *
 * O frontend só formata e traduz as mensagens do banco.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

/** Situação de uma solicitação de acesso. */
export type StoreAccessRequestStatus = "pendente" | "aprovado" | "recusado" | "bloqueado";

/** Uma solicitação de acesso da empresa. */
export type StoreAccessRequest = {
  id: string;
  cnpj: string;
  razao_social: string | null;
  nome_contato: string;
  email: string;
  telefone: string | null;
  status: StoreAccessRequestStatus;
  criado_em: string;
  analisado_em: string | null;
  /** Total de registros que atendem ao filtro (paginação no banco). */
  total_count: number;
};

/** Filtro de situação da listagem. */
export type StoreAccessRequestFilter = StoreAccessRequestStatus | "todas";

export const STORE_ACCESS_STATUS_LABEL: Record<StoreAccessRequestStatus, string> = {
  pendente: "Pendente",
  aprovado: "Aprovado",
  recusado: "Recusado",
  bloqueado: "Bloqueado",
};

/** Remove tudo que não for dígito. */
export function onlyDigits(value: string | null | undefined): string {
  return String(value ?? "").replace(/\D/g, "");
}

/** Máscara de CNPJ (00.000.000/0000-00). */
export function formatCnpjMask(value: string | null | undefined): string {
  const d = onlyDigits(value).slice(0, 14);
  return d
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/^(\d{2})\.(\d{3})\.(\d{3})(\d)/, "$1.$2.$3/$4")
    .replace(/^(\d{2})\.(\d{3})\.(\d{3})\/(\d{4})(\d)/, "$1.$2.$3/$4-$5");
}

/** Formata o telefone brasileiro (DDD + número). */
export function formatPhone(value: string | null | undefined): string {
  const d = onlyDigits(value);
  if (!d) return "";
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return String(value);
}

/** Link do WhatsApp (apenas dígitos, com DDI quando necessário). */
export function whatsappLink(
  value: string | null | undefined,
  message?: string,
): string | null {
  const digits = onlyDigits(value);
  if (!digits) return null;
  const phone = digits.length <= 11 ? `55${digits}` : digits;
  const base = `https://wa.me/${phone}`;
  return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}

/** Traduz o erro do banco para uma mensagem clara em português. */
function mapError(error: any, fallback: string): string {
  const code = String(error?.code ?? "");
  const raw = String(error?.message ?? "");

  if (code === "42501") {
    return "Você não tem permissão para gerenciar as solicitações de acesso desta empresa.";
  }
  if (code === "P0002") {
    return "Solicitação não encontrada.";
  }
  if (code === "22023") {
    return raw || "Operação inválida.";
  }
  if (code === "42883" || /loja_(listar_acessos|analisar_acesso)/i.test(raw)) {
    return "A gestão das solicitações ainda não está disponível neste banco. Aplique a migration mais recente e tente novamente.";
  }
  return raw || fallback;
}

/** Lista as solicitações da empresa (filtro + busca + paginação no banco). */
export async function fetchStoreAccessRequests(
  client: SupabaseClient<any>,
  params: {
    companyId: string;
    status?: StoreAccessRequestFilter;
    search?: string;
    limit?: number;
    offset?: number;
  },
): Promise<{ rows: StoreAccessRequest[]; total: number; error: string | null }> {
  const { companyId, status = "todas", search = "", limit = 50, offset = 0 } = params;
  if (!companyId) return { rows: [], total: 0, error: null };

  try {
    const { data, error } = await client.rpc("loja_listar_acessos", {
      p_empresa_id: companyId,
      p_status: status === "todas" ? null : status,
      p_busca: search.trim() || null,
      p_limite: limit,
      p_offset: offset,
    });

    if (error) {
      return {
        rows: [],
        total: 0,
        error: mapError(error, "Não foi possível carregar as solicitações de acesso."),
      };
    }

    const list = (data ?? []) as any[];
    const rows: StoreAccessRequest[] = list.map((item) => ({
      id: String(item.id),
      cnpj: String(item.cnpj ?? ""),
      razao_social: item.razao_social ?? null,
      nome_contato: String(item.nome_contato ?? ""),
      email: String(item.email ?? ""),
      telefone: item.telefone ?? null,
      status: (String(item.status ?? "pendente").toLowerCase() as StoreAccessRequestStatus),
      criado_em: String(item.criado_em ?? ""),
      analisado_em: item.analisado_em ?? null,
      total_count: Number(item.total_count ?? list.length),
    }));

    return { rows, total: Number(list[0]?.total_count ?? rows.length), error: null };
  } catch (e) {
    console.error("[store] loja_listar_acessos:", e);
    return {
      rows: [],
      total: 0,
      error: "Não foi possível carregar as solicitações de acesso. Tente novamente em instantes.",
    };
  }
}

/** Decide uma solicitação (aprova, recusa, bloqueia ou reativa). */
export async function decideStoreAccessRequest(
  client: SupabaseClient<any>,
  params: { id: string; status: StoreAccessRequestStatus },
): Promise<{ ok: boolean; mensagem: string }> {
  try {
    const { data, error } = await client.rpc("loja_analisar_acesso", {
      p_acesso_id: params.id,
      p_status: params.status,
    });

    if (error) {
      return {
        ok: false,
        mensagem: mapError(error, "Não foi possível atualizar a solicitação."),
      };
    }

    const result = (data ?? {}) as { mensagem?: string };
    return {
      ok: true,
      mensagem: result.mensagem?.trim() || "Solicitação atualizada.",
    };
  } catch (e) {
    console.error("[store] loja_analisar_acesso:", e);
    return {
      ok: false,
      mensagem: "Não foi possível atualizar a solicitação. Tente novamente em instantes.",
    };
  }
}

/** Quantidade de solicitações pendentes da empresa (badge do menu). */
export async function countPendingStoreAccessRequests(
  client: SupabaseClient<any>,
  companyId: string,
): Promise<number> {
  if (!companyId) return 0;
  try {
    const { data, error } = await client.rpc("loja_contar_acessos_pendentes", {
      p_empresa_id: companyId,
    });
    if (error) return 0;
    const value = Number(data ?? 0);
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}
