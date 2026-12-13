/**
 * Cliente (front-end) do vínculo `distribuidor_lojistas`.
 *
 * O vínculo é a peça central do modelo de acesso da LOJA VIRTUAL PRIVADA:
 * cada lojista (usuário autenticado) se vincula a UMA distribuidora e o
 * status do vínculo é quem libera (ou não) os preços da vitrine.
 *
 * Todas as funções são TOLERANTES: se a migration
 * `20261212090000_distribuidor_lojistas.sql` ainda não foi aplicada no banco,
 * a RPC não existe e a função devolve um estado neutro (sem quebrar a
 * loja). O front-end nunca confia no navegador para esconder preço: a
 * MÁSCARA é aplicada no banco (a RPC do catálogo só devolve o preço de quem
 * tem vínculo aprovado).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export type LojistaVinculoStatus = "pendente" | "aprovado" | "bloqueado";

export type LojistaVinculoDetalhes = {
  status: LojistaVinculoStatus;
  nome_loja: string | null;
  distribuidor_id: string;
  distribuidor_nome: string | null;
  distribuidor_slug: string | null;
  distribuidor_logo_url: string | null;
};

export type DistribuidorLojistaRow = {
  id: string;
  usuario_id: string;
  nome_loja: string | null;
  razao_social?: string | null;
  nome_fantasia?: string | null;
  cnpj: string | null;
  telefone: string | null;
  status: LojistaVinculoStatus;
  created_at: string | null;
  updated_at: string | null;
  usuario_nome: string | null;
  usuario_email: string | null;
  total_count: number;
};

type RpcClient = SupabaseClient<any, any, any> | any;

const rpc = (client: RpcClient, fn: string, args: Record<string, unknown>) =>
  (client.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: any; error: any }>)(
    fn,
    args,
  );

const isStatus = (value: unknown): value is LojistaVinculoStatus =>
  value === "pendente" || value === "aprovado" || value === "bloqueado";

/** A RPC não existe (migration ausente) — nesse caso o front-end segue neutro. */
const isMissingRpc = (error: any): boolean => {
  const message = String(error?.message ?? "").toLowerCase();
  return (
    message.includes("does not exist") ||
    message.includes("não existe") ||
    message.includes("could not find the function") ||
    message.includes("schema cache") ||
    error?.code === "42883" ||
    error?.code === "PGRST202"
  );
};

export const isLojistaVinculoRpcMissing = (error: any): boolean => isMissingRpc(error);

/**
 * Status do vínculo do visitante atual com a distribuidora informada.
 * `null` = sem vínculo (ou migration ainda não aplicada).
 */
export async function fetchMyLojistaVinculo(
  client: RpcClient,
  distributorId: string,
): Promise<LojistaVinculoStatus | null> {
  try {
    const { data, error } = await rpc(client, "loja_meu_vinculo", {
      p_distribuidor_id: distributorId,
    });
    if (error) {
      if (isMissingRpc(error)) return null;
      return null;
    }
    const value = typeof data === "string" ? data : null;
    return isStatus(value) ? value : null;
  } catch {
    return null;
  }
}

/** Detalhes do vínculo (status + dados da distribuidora) do visitante atual. */
export async function fetchMyLojistaVinculoDetalhes(
  client: RpcClient,
): Promise<LojistaVinculoDetalhes | null> {
  try {
    const { data, error } = await rpc(client, "loja_meu_vinculo_detalhes", {});
    if (error || !data) return null;
    const row = (Array.isArray(data) ? data[0] : data) as Partial<LojistaVinculoDetalhes> | null;
    if (!row || !isStatus(row.status)) return null;
    return {
      status: row.status,
      nome_loja: row.nome_loja ?? null,
      distribuidor_id: row.distribuidor_id ?? "",
      distribuidor_nome: row.distribuidor_nome ?? null,
      distribuidor_slug: row.distribuidor_slug ?? null,
      distribuidor_logo_url: row.distribuidor_logo_url ?? null,
    };
  } catch {
    return null;
  }
}

export type SolicitarVinculoResult =
  | { ok: true; status: LojistaVinculoStatus; criado: boolean }
  | { ok: false; mensagem: string; indisponivel?: boolean };

/**
 * Registra (ou reaproveita) o vínculo do lojista com a distribuidora,
 * SEMPRE com status `pendente` — a aprovação é manual, no CRM.
 */
export async function solicitarLojistaVinculo(
  client: RpcClient,
  args: {
    distribuidorId: string;
    nomeLoja: string;
    cnpj: string;
    telefone: string;
  },
): Promise<SolicitarVinculoResult> {
  try {
    const { data, error } = await rpc(client, "loja_solicitar_vinculo", {
      p_distribuidor_id: args.distribuidorId,
      p_nome_loja: args.nomeLoja,
      p_cnpj: args.cnpj,
      p_telefone: args.telefone,
    });
    if (error) {
      if (isMissingRpc(error)) {
        return {
          ok: false,
          indisponivel: true,
          mensagem:
            "O pedido de acesso ainda não está disponível nesta loja. Fale com a distribuidora para liberar o seu cadastro.",
        };
      }
      return { ok: false, mensagem: error.message ?? "Não foi possível enviar o pedido de acesso." };
    }
    const row = (Array.isArray(data) ? data[0] : data) as
      | { status?: string; criado?: boolean }
      | null;
    const status = row?.status;
    return {
      ok: true,
      status: isStatus(status) ? status : "pendente",
      criado: Boolean(row?.criado),
    };
  } catch {
    return {
      ok: false,
      mensagem: "Não foi possível enviar o pedido de acesso agora. Tente novamente em instantes.",
    };
  }
}

/**
 * Registra o vínculo do lojista com a distribuidora carregando também a
 * razão social e o nome fantasia.
 *
 * Usa a RPC `loja_solicitar_vinculo_detalhado`; se ela não existir no banco
 * (migration ausente), cai para `loja_solicitar_vinculo`.
 */
export async function solicitarLojistaVinculoDetalhado(
  client: RpcClient,
  args: {
    distribuidorId: string;
    nomeLoja: string;
    razaoSocial: string;
    nomeFantasia: string;
    cnpj: string;
    telefone: string;
  },
): Promise<SolicitarVinculoResult> {
  try {
    const { data, error } = await rpc(client, "loja_solicitar_vinculo_detalhado", {
      p_distribuidor_id: args.distribuidorId,
      p_nome_loja: args.nomeLoja,
      p_razao_social: args.razaoSocial,
      p_nome_fantasia: args.nomeFantasia,
      p_cnpj: args.cnpj,
      p_telefone: args.telefone,
    });
    if (error) {
      if (isMissingRpc(error)) {
        return solicitarLojistaVinculo(client, {
          distribuidorId: args.distribuidorId,
          nomeLoja: args.nomeLoja,
          cnpj: args.cnpj,
          telefone: args.telefone,
        });
      }
      return { ok: false, mensagem: error.message ?? "Não foi possível enviar o pedido de acesso." };
    }
    const row = (Array.isArray(data) ? data[0] : data) as
      | { status?: string; criado?: boolean }
      | null;
    const status = row?.status;
    return {
      ok: true,
      status: isStatus(status) ? status : "pendente",
      criado: Boolean(row?.criado),
    };
  } catch {
    return {
      ok: false,
      mensagem: "Não foi possível enviar o pedido de acesso agora. Tente novamente em instantes.",
    };
  }
}

/**
 * O CNPJ já está cadastrado como lojista no sistema?
 *
 * Quando é `true`, a conta de usuário provavelmente já existe: o modal
 * deve tentar entrar com a conta informada em vez de criar uma duplicada.
 */
export async function cnpjJaCadastrado(
  client: RpcClient,
  cnpj: string,
): Promise<boolean> {
  const digits = cnpjDigits(cnpj);
  if (!digits) return false;
  try {
    const { data, error } = await rpc(client, "loja_cnpj_ja_cadastrado", {
      p_cnpj: digits,
    });
    if (error) return false;
    return data === true;
  } catch {
    return false;
  }
}

/**
 * O usuário autenticado é um LOJISTA vinculado (em qualquer distribuidora)?
 * Usado na guarda de rotas do CRM: lojista sem vínculo de equipe não entra
 * no painel da distribuidora.
 */
export async function possuiVinculoLojista(client: RpcClient): Promise<boolean> {
  try {
    const { data, error } = await rpc(client, "loja_possui_vinculo_lojista", {});
    if (error) return false;
    return data === true;
  } catch {
    return false;
  }
}

/** Lista os lojistas vinculados à distribuidora (visão do CRM). */
export async function listarDistribuidorLojistas(
  client: RpcClient,
  args: { distribuidorId: string; status?: LojistaVinculoStatus | null; busca?: string | null },
): Promise<{ rows: DistribuidorLojistaRow[]; total: number; indisponivel: boolean }> {
  try {
    // RPC completa (razão social + nome de fantasia); cai para a anterior
    // quando a migration ainda não foi aplicada.
    let { data, error } = await rpc(client, "loja_listar_lojistas_detalhado", {
      p_distribuidor_id: args.distribuidorId,
      p_status: args.status ?? null,
      p_busca: args.busca ?? null,
    });
    if (error && isMissingRpc(error)) {
      ({ data, error } = await rpc(client, "loja_listar_lojistas", {
        p_distribuidor_id: args.distribuidorId,
        p_status: args.status ?? null,
        p_busca: args.busca ?? null,
      }));
    }
    if (error) {
      return {
        rows: [],
        total: 0,
        indisponivel: isMissingRpc(error),
      };
    }
    const list = (Array.isArray(data) ? data : []) as DistribuidorLojistaRow[];
    const total = Number(list[0]?.total_count ?? list.length);
    return { rows: list, total, indisponivel: false };
  } catch {
    return { rows: [], total: 0, indisponivel: false };
  }
}

/**
 * Lista os vínculos direto da tabela `distribuidor_lojistas` (sem RPC).
 *
 * POR QUE ISTO EXISTE: a fila do CRM depende de RPCs (`loja_listar_lojistas`,
 * `loja_listar_solicitacoes_unificadas`) que podem não existir no banco (ou
 * podem demorar até a migration ser aplicada). O pedido, porém, é gravado
 * pelo SERVIDOR direto na tabela — então, quando a RPC falha, a aba "Lojistas"
 * ficava vazia e o gestor não via o pedido. Esta leitura direta garante que
 * o pedido gravado SEMPRE apareça na tela.
 */
export async function listarDistribuidorLojistasDireto(
  client: RpcClient,
  args: { distribuidorId: string },
): Promise<{ rows: DistribuidorLojistaRow[]; disponivel: boolean }> {
  const vazio = { rows: [] as DistribuidorLojistaRow[], disponivel: false };
  try {
    const { data, error } = await (client as any)
      .from("distribuidor_lojistas")
      .select(
        "id,usuario_id,nome_loja,razao_social,nome_fantasia,cnpj,telefone,status,created_at,updated_at",
      )
      .eq("distribuidor_id", args.distribuidorId)
      .order("created_at", { ascending: false });
    if (error) return vazio;
    const lista = (Array.isArray(data) ? data : []) as Array<Record<string, any>>;

    // Nomes/e-mails dos lojistas (tabela `profiles`), quando existir.
    const ids = lista.map((row) => row.usuario_id).filter(Boolean);
    let perfis = new Map<string, { nome: string | null; email: string | null }>();
    if (ids.length > 0) {
      try {
        const { data: dados, error: erroPerfis } = await (client as any)
          .from("profiles")
          .select("id,name,email")
          .in("id", ids);
        if (!erroPerfis && Array.isArray(dados)) {
          perfis = new Map(
            (dados as Array<Record<string, any>>).map((p) => [
              String(p.id),
              { nome: p.name ?? null, email: p.email ?? null },
            ]),
          );
        }
      } catch {
        // Sem perfis: a lista continua válida, só sem nome/e-mail.
      }
    }

    const rows = lista.map((row) => {
      const perfil = row.usuario_id ? perfis.get(String(row.usuario_id)) : undefined;
      const status = isStatus(row.status) ? row.status : "pendente";
      return {
        id: String(row.id),
        usuario_id: String(row.usuario_id ?? ""),
        nome_loja: row.nome_loja ?? null,
        razao_social: row.razao_social ?? null,
        nome_fantasia: row.nome_fantasia ?? null,
        cnpj: row.cnpj ?? null,
        telefone: row.telefone ?? null,
        status,
        created_at: row.created_at ?? null,
        updated_at: row.updated_at ?? null,
        usuario_nome: perfil?.nome ?? null,
        usuario_email: perfil?.email ?? null,
        total_count: 0,
      } as DistribuidorLojistaRow;
    });
    return { rows, disponivel: true };
  } catch {
    return vazio;
  }
}

/** Lista compacta do CNPJ (apenas dígitos) — usado na validação do cadastro. */
export const cnpjDigits = (value: string): string => value.replace(/\D/g, "");

export const formatCnpj = (value: string): string => {
  const digits = cnpjDigits(value).slice(0, 14);
  return digits
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/^(\d{2})\.(\d{3})\.(\d{3})(\d)/, "$1.$2.$3-$4")
    .replace(/^(\d{2})\.(\d{3})\.(\d{3})\.(\d{4})(\d{1,2})$/, "$1.$2.$3/$4-$5");
};

export const isValidCnpj = (value: string): boolean => {
  const cnpj = cnpjDigits(value);
  if (cnpj.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(cnpj)) return false;
  const calc = (len: number) => {
    const weights =
      len === 12
        ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
        : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < len; i += 1) sum += Number(cnpj[i]) * weights[i];
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return calc(12) === Number(cnpj[12]) && calc(13) === Number(cnpj[13]);
};

export const formatPhone = (value: string): string => {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
};
