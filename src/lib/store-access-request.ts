/**
 * Solicitação de acesso à loja virtual (loja com preços privados).
 *
 * O registro do pedido acontece NO BANCO, pela RPC
 * `loja_solicitar_acesso` (SECURITY DEFINER), que:
 *  - valida o CNPJ (14 dígitos + dígitos verificadores);
 *  - grava o pedido em `distribuidor_lojistas` com status 'pendente'
 *    (ORIGEM ÚNICA do pedido — a fila legada `acessos_loja` guarda apenas
 *    o espelho do CNPJ aprovado, criado no momento da aprovação);
 *  - resolve duplicidade (pedido já existente para o mesmo CNPJ);
 *  - libera o acesso automaticamente quando o CNPJ já está aprovado na
 *    distribuidora.
 *
 * Aqui ficam apenas a máscara/validação de CNPJ (para dar retorno imediato
 * ao lojista) e a tradução das mensagens do banco para português claro.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { StoreAccessStatus } from "@/lib/store-catalog-page";

/** Peso do primeiro dígito verificador do CNPJ (12 dígitos). */
const CNPJ_WEIGHTS_1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
/** Peso do segundo dígito verificador do CNPJ (13 dígitos). */
const CNPJ_WEIGHTS_2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Remove tudo que não for dígito. */
export function cnpjDigits(value: string | null | undefined): string {
  return String(value ?? "").replace(/\D/g, "");
}

/** Aplica a máscara do CNPJ enquanto o lojista digita. */
export function formatCnpj(value: string | null | undefined): string {
  const d = cnpjDigits(value).slice(0, 14);
  return d
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/^(\d{2})\.(\d{3})\.(\d{3})(\d)/, "$1.$2.$3/$4")
    .replace(/^(\d{2})\.(\d{3})\.(\d{3})\/(\d{4})(\d)/, "$1.$2.$3/$4-$5");
}

function cnpjCheckDigit(base: string, weights: number[]): number {
  let sum = 0;
  for (let i = 0; i < base.length; i += 1) {
    sum += Number(base[i]) * weights[i];
  }
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

/**
 * Valida o CNPJ: 14 dígitos, dígitos verificadores conferem e não é uma
 * sequência de dígitos iguais (11111111111111 e afins).
 */
export function isValidCnpj(value: string | null | undefined): boolean {
  const d = cnpjDigits(value);
  if (d.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(d)) return false;
  const dv1 = cnpjCheckDigit(d.slice(0, 12), CNPJ_WEIGHTS_1);
  const dv2 = cnpjCheckDigit(d.slice(0, 13), CNPJ_WEIGHTS_2);
  return Number(d[12]) === dv1 && Number(d[13]) === dv2;
}

/** Dados do formulário "Solicitar acesso". */
export type StoreAccessRequestPayload = {
  /** Distribuidora (empresa da loja virtual). */
  companyId: string;
  /** CNPJ da empresa do lojista (com ou sem máscara). */
  cnpj: string;
  /** Razão social da empresa. */
  razaoSocial?: string | null;
  /** Nome de quem responde pelo cadastro. */
  nomeContato: string;
  /** E-mail de contato. */
  email: string;
  /** Telefone/WhatsApp de contato. */
  telefone?: string | null;
};

/** Resultado da solicitação (sucesso ou erro com mensagem em português). */
export type StoreAccessRequestOutcome =
  | {
      ok: true;
      /** Status do acesso depois da solicitação. */
      status: StoreAccessStatus;
      /** `true` quando um NOVO pedido foi criado (status 'pendente'). */
      criado: boolean;
      /** Mensagem para exibir ao lojista. */
      mensagem: string;
    }
  | {
      ok: false;
      /** Mensagem de erro em português. */
      mensagem: string;
    };

/** Traduz o erro do banco para uma mensagem clara em português. */
function mapAccessError(error: any): string {
  const code = String(error?.code ?? "");
  const raw = String(error?.message ?? "");

  if (code === "42501") {
    return "Você precisa entrar na conta para solicitar o acesso.";
  }
  if (code === "P0002") {
    return "Distribuidora não encontrada.";
  }
  if (code === "23505") {
    return "Já existe uma solicitação para este CNPJ nesta distribuidora.";
  }
  if (code === "22023") {
    if (/cnpj/i.test(raw)) {
      return /14\s*digitos/i.test(raw)
        ? "CNPJ inválido: informe os 14 dígitos do CNPJ."
        : "CNPJ inválido: os dígitos verificadores não conferem.";
    }
    if (/contato/i.test(raw)) return "Informe o nome do contato.";
    if (/e-?mail/i.test(raw)) return "Informe um e-mail válido.";
    return raw || "Não foi possível enviar a solicitação agora.";
  }
  // RPC ainda não instalada no banco (migration não aplicada).
  if (code === "42883" || /loja_solicitar_acesso/i.test(raw)) {
    return "A solicitação de acesso ainda não está disponível. Tente novamente em instantes.";
  }
  return "Não foi possível enviar a solicitação agora. Tente novamente em instantes.";
}

/**
 * Envia a solicitação de acesso (RPC `loja_solicitar_acesso`).
 *
 * A validação é feita também no banco — aqui só antecipamos os erros
 * óbvios (CNPJ/e-mail) para dar retorno imediato.
 */
export async function submitStoreAccessRequest(
  client: SupabaseClient<any>,
  payload: StoreAccessRequestPayload,
): Promise<StoreAccessRequestOutcome> {
  const cnpj = cnpjDigits(payload.cnpj);
  const nomeContato = String(payload.nomeContato ?? "").trim();
  const email = String(payload.email ?? "").trim();

  if (cnpj.length !== 14) {
    return { ok: false, mensagem: "CNPJ inválido: informe os 14 dígitos do CNPJ." };
  }
  if (!isValidCnpj(cnpj)) {
    return { ok: false, mensagem: "CNPJ inválido: os dígitos verificadores não conferem." };
  }
  if (!nomeContato) {
    return { ok: false, mensagem: "Informe o nome do contato." };
  }
  if (!EMAIL_RE.test(email)) {
    return { ok: false, mensagem: "Informe um e-mail válido." };
  }

  try {
    const { data, error } = await client.rpc("loja_solicitar_acesso", {
      p_empresa_id: payload.companyId,
      p_cnpj: cnpj,
      p_razao_social: String(payload.razaoSocial ?? "").trim() || null,
      p_nome_contato: nomeContato,
      p_email: email,
      p_telefone: String(payload.telefone ?? "").trim() || null,
    });

    if (error) {
      return { ok: false, mensagem: mapAccessError(error) };
    }

    const result = (data ?? {}) as {
      status?: string;
      criado?: boolean;
      mensagem?: string;
    };
    const status = String(result.status ?? "pendente").toLowerCase();
    const criado = result.criado === true;
    const normalizedStatus: StoreAccessStatus =
      status === "aprovado" || status === "recusado" || status === "bloqueado"
        ? (status as StoreAccessStatus)
        : "pendente";

    // Texto exato exigido para o pedido novo (aprovado no fluxo do gestor).
    const mensagem = criado
      ? "Solicitação enviada! A distribuidora irá analisar seu cadastro."
      : result.mensagem?.trim() ||
        "Você já enviou uma solicitação de acesso para esta loja. A distribuidora vai analisar seu cadastro.";

    return { ok: true, status: normalizedStatus, criado, mensagem };
  } catch (e) {
    console.error("[store] loja_solicitar_acesso:", e);
    return {
      ok: false,
      mensagem: "Não foi possível enviar a solicitação agora. Tente novamente em instantes.",
    };
  }
}
