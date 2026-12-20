/**
 * EDIÇÃO DOS DADOS DO PEDIDO DE ACESSO + CADASTRO DO CLIENTE APROVADO.
 *
 * Na aba "Lojistas" (CRM → Meu Site → Personalizar loja) o gestor pode:
 *  1. editar os dados que o visitante informou no pedido de acesso; e
 *  2. ao aprovar o pedido, o lojista passa a existir como CLIENTE da
 *     distribuidora, na mesma base de CRM → Navegar → Vendas → Clientes.
 *
 * Tudo roda no servidor (service role) e sempre limitado ao `companyId`
 * da distribuidora dona da loja — nunca de outra empresa.
 */

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type PedidoDados = {
  nome?: string;
  razaoSocial?: string;
  nomeFantasia?: string;
  responsavel?: string;
  telefone?: string;
  email?: string;
  documento?: string;
};

const dadosSchema = z
  .object({
    nome: z.string().trim().optional(),
    razaoSocial: z.string().trim().optional(),
    nomeFantasia: z.string().trim().optional(),
    responsavel: z.string().trim().optional(),
    telefone: z.string().trim().optional(),
    email: z.string().trim().optional(),
    documento: z.string().trim().optional(),
  })
  .partial();

const editarSchema = z.object({
  companyId: z.string().min(1),
  id: z.string().min(1),
  origem: z.enum(["vinculo", "cnpj"]),
  status: z.enum(["pendente", "aprovado", "bloqueado"]).optional(),
  dados: dadosSchema.optional(),
  /** Usuário (auth) do lojista, quando o pedido veio pelo vínculo. */
  usuarioId: z.string().trim().optional(),
});

function digitos(valor?: string | null): string {
  return (valor ?? "").replace(/\D/g, "");
}

/** "recusado" é o status usado na fila antiga de vínculo. */
function statusVinculo(status?: string): string {
  if (!status) return "pendente";
  if (status === "bloqueado") return "recusado";
  return status;
}

/**
 * Atualiza uma linha ignorando colunas que não existem na tabela
 * (bases antigas podem ter esquemas diferentes).
 */
async function atualizarComFallback(
  supabaseAdmin: any,
  tabela: string,
  patch: Record<string, unknown>,
  id: string,
): Promise<{ message: string } | null> {
  let atual = { ...patch };
  for (let tentativa = 0; tentativa < 6; tentativa += 1) {
    const { error } = await supabaseAdmin.from(tabela).update(atual as Database["public"]["Tables"]["customers"]["Update"]).eq("id", id);
    if (!error) return null;
    const coluna = /column "?\w+"? does not exist/i.exec(error.message);
    if (!coluna) return error;
    const nome = coluna[0].match(/column "([^"]+)"/)?.[1];
    if (!nome || !(nome in atual)) return error;
    delete atual[nome];
  }
  return null;
}

/**
 * Lista as colunas reais de uma tabela (quando há dados).
 * Retorna null se não for possível descobrir (neste caso, assume-se o esquema).
 */
async function listarColunas(
  supabaseAdmin: any,
  tabela: string,
): Promise<Set<string> | null> {
  try {
    const { data, error } = await supabaseAdmin
      .from(tabela)
      .select("*")
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    return new Set(Object.keys(data));
  } catch {
    return null;
  }
}

function isMissingRelation(erro: { message?: string; code?: string }): boolean {
  const msg = (erro?.message ?? "").toLowerCase();
  return (
    erro?.code === "42P01" ||
    msg.includes("does not exist") ||
    msg.includes("relation") ||
    msg.includes("schema cache")
  );
}

/** Colunas onde o documento (CPF/CNPJ) pode estar gravado. */
const COLUNAS_DOCUMENTO = [
  "cnpj",
  "cnpj_cpf",
  "cnpjcpf",
  "document",
  "documento",
  "doc",
  "cpf",
];

/** Colunas de vínculo com a distribuidora em `customers`. */
const COLUNAS_EMPRESA = ["company_id", "empresa_id", "distribuidora_id"];

/**
 * Lista os clientes da distribuidora, tolerante ao nome da coluna de
 * empresa (`company_id` na base padrão, `empresa_id` em bases antigas).
 */
async function listarClientesDaDistribuidora(
  companyId: string,
): Promise<any[]> {
  for (const coluna of COLUNAS_EMPRESA) {
    try {
      const { data, error } = await supabaseAdmin
        .from("customers")
        .select("*")
        .eq(coluna, companyId)
        .limit(2000);
      if (!error && Array.isArray(data)) return data as any[];
    } catch {
      /* tenta a próxima coluna */
    }
  }
  return [];
}

/**
 * Garante que exista um cliente na base de clientes da distribuidora.
 * Se já existir com o mesmo documento (na mesma distribuidora), apenas
 * atualiza os campos informados — nunca duplica.
 *
 * O nome das colunas varia entre bases (`name`/`nome`, `document`/`cnpj`,
 * `company_id`/`empresa_id`), então o cadastro é gravado usando apenas
 * as colunas realmente existentes.
 */
async function garantirCliente(
  companyId: string,
  documento: string,
  dados: PedidoDados,
  usuarioId?: string,
): Promise<{ ok: true; customerId: string } | { ok: false; mensagem: string }> {
  const doc = digitos(documento);
  if (!doc) return { ok: false, mensagem: "Informe o CPF/CNPJ do cliente." };

  const clientes = await listarClientesDaDistribuidora(companyId);
  const casaDocumento = (row: any) =>
    COLUNAS_DOCUMENTO.some(
      (coluna) => row[coluna] !== undefined && digitos(String(row[coluna])) === doc,
    );

  let existente: any = clientes.find(casaDocumento) ?? null;

  // O cliente ATIVO da distribuidora pode estar vinculado por
  // `distributor_customers` (com o documento em outra coluna ou em outro
  // esquema). Buscar por esse vínculo evita DUPLICAR o cadastro no CRM:
  // o cliente encontrado é apenas ATUALIZADO com os dados novos.
  if (!existente) {
    try {
      const { data: vinculos } = await supabaseAdmin
        .from("distributor_customers")
        .select("linked_customer_id")
        .eq("company_id", companyId)
        .not("linked_customer_id", "is", null)
        .limit(2000);
      const ids = (Array.isArray(vinculos) ? vinculos : [])
        .map((v: any) => v?.linked_customer_id)
        .filter((id: unknown): id is string => typeof id === "string");
      if (ids.length > 0) {
        const { data: linhas } = await supabaseAdmin
          .from("customers")
          .select("*")
          .in("id", ids)
          .limit(2000);
        const candidatas = Array.isArray(linhas) ? (linhas as any[]) : [];
        existente = candidatas.find(casaDocumento) ?? null;
      }
    } catch {
      /* Tabela de vínculo ausente: segue com a busca por documento. */
    }
  }

  const nome = (dados.nome || dados.razaoSocial || existente?.name || existente?.nome || "").trim();
  const email = (dados.email || existente?.email || "").trim() || null;
  const telefone = (dados.telefone || existente?.phone || existente?.telefone || "").trim() || null;
  const razaoSocial = (dados.razaoSocial || "").trim() || null;
  const nomeFantasia = (dados.nomeFantasia || "").trim() || null;
  const responsavel = (dados.responsavel || "").trim() || null;

  // Pares de nomes possíveis: só os que existem na base são gravados.
  const payload: Record<string, any> = {
    name: nome,
    nome,
    document: doc,
    cnpj: doc,
    company_id: companyId,
    empresa_id: companyId,
    email,
    phone: telefone,
    telefone,
    razao_social: razaoSocial,
    nome_fantasia: nomeFantasia,
    contact_person: responsavel,
    contact_name: responsavel,
  };

  let customerId: string | null = existente?.id ?? null;
  const colunas = await listarColunas(supabaseAdmin, "customers");
  const payloadSeguro = colunas
    ? Object.fromEntries(
        Object.entries(payload).filter(([chave]) => colunas.has(chave)),
      )
    : payload;

  if (customerId) {
    const atual: Record<string, any> = {};
    for (const [chave, valor] of Object.entries(payloadSeguro)) {
      if (valor === null || valor === undefined) continue;
      if (chave === "name" || chave === "nome") {
        if (!valor) continue;
      }
      atual[chave] = valor;
    }
    if (Object.keys(atual).length > 0) {
      const { error } = await supabaseAdmin
        .from("customers")
        .update(atual as Database["public"]["Tables"]["customers"]["Update"])
        .eq("id", customerId);
      if (error && !isMissingRelation(error)) {
        return { ok: false, mensagem: error.message };
      }
    }
  } else {
    // O esquema de `customers` pode variar entre bases: usa apenas as
    // colunas realmente existentes, para não falhar a gravação.
    if (colunas && !Object.keys(payloadSeguro).length) {
      return { ok: false, mensagem: "A base de clientes não tem as colunas esperadas." };
    }
    const { data: novo, error } = await supabaseAdmin
      .from("customers")
      .insert(payloadSeguro)
      .select("id")
      .maybeSingle();
    if (error) {
      // Esquemas antigos podem ter colunas obrigatórias diferentes.
      const minimo = colunas
        ? Object.fromEntries(
            Object.entries(payloadSeguro).filter(([chave]) =>
              ["name", "nome", "document", "cnpj", "company_id", "empresa_id"].includes(chave),
            ),
          )
        : { nome: nome, cnpj: doc };
      const { data: novo2, error: erro2 } = await supabaseAdmin
        .from("customers")
        .insert(minimo)
        .select("id")
        .maybeSingle();
      if (erro2) return { ok: false, mensagem: erro2.message };
      customerId = novo2?.id ?? null;
    } else {
      customerId = novo?.id ?? null;
    }
  }

  if (!customerId) {
    return { ok: false, mensagem: "Não foi possível identificar o cliente cadastrado." };
  }
  return { ok: true, customerId };
}

/**
 * Vincula o cliente à distribuidora (`distributor_customers`), se a base tiver a tabela.
 */
async function vincularCliente(
  companyId: string,
  customerId: string,
  usuarioId?: string,
): Promise<void> {
  try {
    const { data: jaVinculado } = await supabaseAdmin
      .from("distributor_customers")
      .select("id,customer_id,linked_customer_id,status")
      .eq("company_id", companyId)
      .eq("linked_customer_id", customerId)
      .maybeSingle();
    if (jaVinculado?.id) {
      // Reaproveita o vínculo: garante que a conta do lojista (e-mail)
      // e a situação "ativa" fiquem registradas para o mesmo cliente.
      const patch: Database["public"]["Tables"]["distributor_customers"]["Update"] = { status: "approved" };
      if (usuarioId && !jaVinculado.customer_id) patch.customer_id = usuarioId;
      await supabaseAdmin
        .from("distributor_customers")
        .update(patch)
        .eq("id", jaVinculado.id);
      return;
    }
    if (!usuarioId) return;
    await supabaseAdmin.from("distributor_customers").insert({
      company_id: companyId,
      linked_customer_id: customerId,
      customer_id: usuarioId,
      status: "approved",
    });
  } catch {
    /* Tabela de vínculo ausente: o cliente já está cadastrado. */
  }
}

/**
 * Salva a edição dos dados do pedido e, quando o pedido é aprovado,
 * cadastra o lojista como cliente da distribuidora.
 */
export const atualizarPedidoLojistaServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => editarSchema.parse(d))
  .handler(async ({ data, context }: { data: z.infer<typeof editarSchema>; context: unknown }) => {
    const ctx = context as { supabase: import("@supabase/supabase-js").SupabaseClient<Database>; userId: string };
    const { requireStoreManager } = await import("@/lib/store-manager-access.server");
    await requireStoreManager(ctx.supabase, ctx.userId, data.companyId);
    const companyId = data.companyId;
    const d = data.dados ?? {};

    // Documento já gravado no pedido (usado quando o gestor não digita
    // o CNPJ/CPF na edição — evita duplicar o cliente no CRM).
    let documentoDaLinha = "";

    try {
      if (data.origem === "cnpj") {
        const { data: linha, error: erroLeitura } = await supabaseAdmin
          .from("acessos_loja")
          .select("*")
          .eq("id", data.id)
          .eq("empresa_id", companyId)
          .maybeSingle();
        if (erroLeitura && !isMissingRelation(erroLeitura)) {
          return { ok: false, mensagem: "Não foi possível consultar o pedido." };
        }
        if (!linha) return { ok: false, mensagem: "Pedido não encontrado nesta distribuidora." };
        documentoDaLinha = digitos(linha?.cnpj ?? "");

        const patch: Record<string, any> = {};
        if (d.nome !== undefined) patch.nome = d.nome || null;
        if (d.razaoSocial !== undefined) patch.razao_social = d.razaoSocial || null;
        if (d.nomeFantasia !== undefined) patch.nome_fantasia = d.nomeFantasia || null;
        if (d.responsavel !== undefined) patch.nome_contato = d.responsavel || null;
        if (d.email !== undefined) patch.email = d.email || null;
        if (d.telefone !== undefined) patch.telefone = d.telefone || null;
        if (d.documento !== undefined) patch.cnpj = digitos(d.documento) || null;
        if (data.status !== undefined) {
          patch.status = data.status === "bloqueado" ? "recusado" : data.status;
        }

        if (Object.keys(patch).length > 0) {
          const erro = await atualizarComFallback(supabaseAdmin, "acessos_loja", patch, data.id);
          if (erro && !isMissingRelation(erro)) return { ok: false, mensagem: erro.message };
        }
      } else {
        const { data: vinculo, error: erroLeitura } = await supabaseAdmin
          .from("distribuidor_lojistas")
          .select("*")
          .eq("id", data.id)
          .eq("distribuidor_id", companyId)
          .maybeSingle();
        if (erroLeitura && !isMissingRelation(erroLeitura)) {
          return { ok: false, mensagem: "Não foi possível consultar o pedido." };
        }
        if (!vinculo) return { ok: false, mensagem: "Pedido não encontrado nesta distribuidora." };
        documentoDaLinha = digitos(vinculo?.cnpj ?? "");

        const patch: Record<string, any> = {};
        if (d.nome !== undefined) patch.nome_loja = d.nome || null;
        if (d.razaoSocial !== undefined) patch.razao_social = d.razaoSocial || null;
        if (d.nomeFantasia !== undefined) patch.nome_fantasia = d.nomeFantasia || null;
        if (d.responsavel !== undefined) patch.nome_contato = d.responsavel || null;
        if (d.email !== undefined) patch.email = d.email || null;
        if (d.telefone !== undefined) patch.telefone = d.telefone || null;
        if (d.documento !== undefined) patch.cnpj = digitos(d.documento) || null;
        if (data.status !== undefined) patch.status = statusVinculo(data.status);
        patch.updated_at = new Date().toISOString();

        const erro = await atualizarComFallback(supabaseAdmin, "distribuidor_lojistas", patch, data.id);
        if (erro && !isMissingRelation(erro)) return { ok: false, mensagem: erro.message };

        // E-mail/responsável podem viver no perfil do lojista (auth).
        if ((d.email !== undefined || d.responsavel !== undefined) && vinculo?.usuario_id) {
          try {
            const { data: perfil } = await supabaseAdmin
              .from("profiles")
              .select("*")
              .eq("id", vinculo.usuario_id)
              .maybeSingle();
            if (perfil) {
              const patchPerfil: Database["public"]["Tables"]["profiles"]["Update"] = {};
              if (d.email !== undefined) patchPerfil.email = d.email || "";
              if (d.responsavel !== undefined) patchPerfil.name = d.responsavel || "";
              if (Object.keys(patchPerfil).length > 0) {
                await supabaseAdmin.from("profiles").update(patchPerfil).eq("id", vinculo.usuario_id);
              }
            }
          } catch {
            /* Perfil é opcional. */
          }
        }
      }

      // Aprovado = entra na base de clientes da distribuidora.
      if (data.status === "aprovado") {
        // O documento vem do que o gestor digitou ou, na falta, do que já
        // estava gravado no pedido — assim o cliente ativo da distribuidora
        // é ATUALIZADO (nunca duplicado no CRM).
        const documento =
          digitos(d.documento) || digitos(linhaDocumento(data.origem, d)) || documentoDaLinha;
        const r = await garantirCliente(companyId, documento, d, data.usuarioId);
        if (!r.ok) return { ok: false, mensagem: r.mensagem };
        await vincularCliente(companyId, r.customerId, data.usuarioId);
        return { ok: true, clienteId: r.customerId, mensagem: "Cliente cadastrado." };
      }

      return { ok: true, mensagem: "Dados atualizados." };
    } catch (e) {
      const mensagem = e instanceof Error ? e.message : "Falha ao atualizar o pedido.";
      return { ok: false, mensagem };
    }
  });

function linhaDocumento(origem: string, d: PedidoDados): string {
  return d.documento ?? "";
}
