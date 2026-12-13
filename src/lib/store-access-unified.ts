/**
 * Cliente (front-end) da FILA UNIFICADA de solicitações de acesso.
 *
 *historicamente o CRM tinha DUAS filas:
 *  - `acessos_loja`             (pedido por CNPJ, loja com PREÇOS privados)
 *  - `distribuidor_lojistas`    (vínculo por usuário, loja virtual privada)
 *
 * As duas descrevem o MESMO pedido (um lojista pedindo acesso a uma
 * distribuidora), em formatos diferentes. Isso gerava duplicidade de dados
 * e de TELA no CRM.
 *
 * Agora há UMA ORIGEM: o pedido nasce sempre em `distribuidor_lojistas`
 * (vínculo por usuário). A fila legada `acessos_loja` deixou de receber
 * pedidos e passou a guardar apenas o ESPELHO do CNPJ aprovado, criado no
 * momento da aprovação — de modo que a liberação de preço por CNPJ
 * continue funcionando sem duplicar o pedido.
 *
 * A RPC `loja_listar_solicitacoes_unificadas` ainda junta as duas
 * tabelas na leitura (removendo o que é o mesmo pedido) e a decisão
 * (`loja_decidir_solicitacao`) continua sendo a mesma para as duas
 * origens.
 *
 * As funções são tolerantes: se a migration ainda não foi aplicada no
 * banco, a RPC não existe e o front-end devolve um estado neutro.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export type SolicitacaoStatus = "pendente" | "aprovado" | "bloqueado";

/** De qual das tabelas veio o pedido (mantém a origem para a decisão). */
export type SolicitacaoOrigem = "vinculo" | "cnpj";

export type SolicitacaoUnificadaRow = {
  id: string;
  origem: SolicitacaoOrigem;
  usuario_id: string | null;
  nome_loja: string | null;
  razao_social: string | null;
  nome_fantasia: string | null;
  cnpj: string | null;
  telefone: string | null;
  status: SolicitacaoStatus;
  /** Status original da fila legada (pode ser "recusado"). */
  status_bruto: string | null;
  criado_em: string | null;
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

const isStatus = (value: unknown): value is SolicitacaoStatus =>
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

/**
 * Lista a fila unificada de solicitações da distribuidora.
 *
 * `indisponivel` = true quando a RPC ainda não existe no banco (migration
 * pendente) — a UI avisa em vez de quebrar.
 */
export async function listarSolicitacoesUnificadas(
  client: RpcClient,
  args: { distribuidorId: string; status?: SolicitacaoStatus | null; busca?: string | null },
): Promise<{ rows: SolicitacaoUnificadaRow[]; total: number; indisponivel: boolean }> {
  try {
    const { data, error } = await rpc(client, "loja_listar_solicitacoes_unificadas", {
      p_empresa_id: args.distribuidorId,
      p_status: args.status ?? null,
      p_busca: args.busca ?? null,
    });
    if (error) {
      return { rows: [], total: 0, indisponivel: isMissingRpc(error) };
    }
    const list = (Array.isArray(data) ? data : []) as SolicitacaoUnificadaRow[];
    const total = Number(list[0]?.total_count ?? list.length);
    return { rows: list, total, indisponivel: false };
  } catch {
    return { rows: [], total: 0, indisponivel: false };
  }
}

/**
 * Aprova / bloqueia um pedido (um clique, no CRM).
 *
 * A RPC propaga a decisão para as duas tabelas, então o preço é liberado
 * (ou bloqueado) de forma consistente nos dois mecanismos de acesso.
 */
export async function decidirSolicitacao(
  client: RpcClient,
  args: { id: string; origem: SolicitacaoOrigem; status: SolicitacaoStatus },
): Promise<{ ok: boolean; status?: SolicitacaoStatus; mensagem?: string }> {
  try {
    // Na fila legada, "bloqueado" é registrado como "recusado" (status
    // próprio da tabela `acessos_loja`); a listagem unificada normaliza
    // "recusado" para "bloqueado".
    const status =
      args.origem === "cnpj" && args.status === "bloqueado" ? "recusado" : args.status;

    const { data, error } = await rpc(client, "loja_decidir_solicitacao", {
      p_origem: args.origem,
      p_id: args.id,
      p_status: status,
    });
    if (error) {
      return { ok: false, mensagem: error.message ?? "Não foi possível registrar a decisão." };
    }
    const row = (Array.isArray(data) ? data[0] : data) as { status?: string } | null;
    const normalized = row?.status === "recusado" ? "bloqueado" : row?.status;
    return { ok: true, status: isStatus(normalized) ? normalized : args.status };
  } catch {
    return { ok: false, mensagem: "Não foi possível registrar a decisão agora." };
  }
}

/** Quantidade de pedidos pendentes na fila unificada (badge do menu). */
export async function countPendingSolicitacoesUnificadas(
  client: RpcClient,
  distribuidorId: string,
): Promise<number> {
  try {
    const { data, error } = await rpc(client, "loja_contar_solicitacoes_pendentes", {
      p_empresa_id: distribuidorId,
    });
    if (error) return 0;
    return Number(data ?? 0) || 0;
  } catch {
    return 0;
  }
}

export const SOLICITACAO_STATUS_LABEL: Record<SolicitacaoStatus, string> = {
  pendente: "Aguardando aprovação",
  aprovado: "Aprovado",
  bloqueado: "Bloqueado",
};
