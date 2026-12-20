import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  filterByCompany,
  matchCustomerByDocument,
  onlyDocumentDigits,
  type StoreCustomerHit,
} from "@/lib/store-customer-lookup";
import { validarEmpresaDaLoja } from "@/lib/store-tenant-scope.functions";
import { validarDocumento } from "@/lib/store-document-validation";
import { rateLimit, requestClientIp } from "@/lib/rate-limit.server";

/**
 * Consulta de cliente já cadastrado na distribuidora (loja virtual privada).
 *
 * Usada pelo botão "Verificar" do quadro "Ainda não é nosso cliente?" e pela
 * ATIVAÇÃO de senha (que importa `buscarClienteNaDistribuidora` daqui, para
 * que as duas telas usem exatamente a mesma regra).
 *
 * Escopo: SOMENTE clientes da distribuidora dona da loja virtual
 * (`companyId`). A consulta é feita no servidor porque as tabelas de
 * clientes podem estar protegidas por RLS (o visitante da loja ainda não
 * é cliente da distribuidora).
 *
 * Fontes consultadas (todas limitadas à distribuidora):
 *  1. `public.customers` (e `public.clientes`, quando existir) — cadastro
 *     comercial da distribuidora, lido por PAGINAÇÃO (o teto de linhas do
 *     banco não pode esconder um cliente que está depois do corte).
 *  2. `public.distributor_customers` — relacionamento lojista × distribuidora.
 *  3. `public.distribuidor_lojistas` — o próprio vínculo do lojista na
 *     distribuidora (documento, nome, e-mail, telefone).
 */

/** Colunas possíveis do vínculo com a distribuidora em `customers`. */
const COLUNAS_EMPRESA = [
  "company_id",
  "empresa_id",
  "distribuidora_id",
  "distribuidor_id",
  "owner_company_id",
];

/** Colunas possíveis do vínculo com a distribuidora em `distribuidor_lojistas`. */
const COLUNAS_EMPRESA_LOJISTA = [
  "distribuidor_id",
  "company_id",
  "empresa_id",
];

/** Tabelas onde o cadastro comercial de clientes pode morar. */
const TABELAS_CLIENTES = ["customers", "clientes"];

/** Tamanho da página ao ler as linhas da empresa (abaixo do teto do PostgREST). */
const PAGINA = 500;
/** Máximo de linhas lidas por tabela/coluna (proteção contra bases gigantes). */
const MAX_LINHAS = 20_000;

/** Guarda simples contra valores que não são listas de linhas. */
function isRowList(valor: unknown): valor is Record<string, unknown>[] {
  return Array.isArray(valor);
}

/** Une os campos de um hit de cliente, preservando os valores já achados. */
function mesclarHits(
  base: StoreCustomerHit | null,
  novo: StoreCustomerHit | null,
): StoreCustomerHit | null {
  if (!novo) return base;
  if (!base) return novo;
  return {
    id: novo.id ?? base.id ?? null,
    email: novo.email ?? base.email ?? null,
    nome: novo.nome ?? base.nome ?? null,
    telefone: novo.telefone ?? base.telefone ?? null,
    endereco: novo.endereco ?? base.endereco ?? null,
    cidade: novo.cidade ?? base.cidade ?? null,
    estado: novo.estado ?? base.estado ?? null,
  };
}

/**
 * Lê TODAS as linhas de uma tabela ligadas à empresa, paginando com `range`.
 * O teto padrão de linhas do PostgREST já cortou bases grandes no passado e
 * fazia um cliente existente "sumir" da consulta.
 * Devolve `null` quando nenhuma coluna de empresa existe na tabela.
 */
async function carregarLinhasDaEmpresa(
  tabela: string,
  companyId: string,
): Promise<Record<string, unknown>[] | null> {
  for (const coluna of COLUNAS_EMPRESA) {
    const linhas: Record<string, unknown>[] = [];
    let colunaExiste = false;
    let offset = 0;
    let ordenar = true;

    while (offset < MAX_LINHAS) {
      const consulta = (ordem: boolean) => {
        let q = (supabaseAdmin as any)
          .from(tabela)
          .select("*")
          .eq(coluna, companyId);
        if (ordem) q = q.order("id", { ascending: true });
        return q.range(offset, offset + PAGINA - 1);
      };

      let resposta: { data: unknown; error: any };
      try {
        resposta = await consulta(ordenar);
        // Tabela sem coluna `id` (ou sem ordenação possível): tenta sem order.
        if (resposta.error && ordenar) {
          ordenar = false;
          resposta = await consulta(false);
        }
      } catch (e) {
        console.error(`[store] busca de cliente (${tabela}.${coluna}):`, e);
        break;
      }

      if (resposta.error) {
        // Coluna de empresa inexistente nesta tabela: tenta a próxima.
        break;
      }
      if (!isRowList(resposta.data)) break;

      colunaExiste = true;
      linhas.push(...resposta.data);
      if (resposta.data.length < PAGINA) break;
      offset += PAGINA;
    }

    if (colunaExiste) return linhas;
  }
  return null;
}

/**
 * REGRA ÚNICA de "este CPF/CNPJ já é cliente desta distribuidora?".
 *
 * Usada tanto pela verificação do quadro "Ainda não é nosso cliente?"
 * quanto pela ativação da senha. Devolve `null` quando o documento não tem
 * cadastro (ou é inválido).
 */
export async function buscarClienteNaDistribuidora(
  companyId: string,
  cnpj: string,
): Promise<StoreCustomerHit | null> {
  const digits = onlyDocumentDigits(cnpj);
  if (!digits || (digits.length !== 11 && digits.length !== 14)) return null;
  // Documento com dígitos verificadores inválidos nunca casa com um
  // cliente da base (evita ativar uma conta com CPF/CNPJ digitado errado).
  if (validarDocumento(digits)) return null;

  let hit: StoreCustomerHit | null = null;

  // 1) Clientes comerciais da própria distribuidora (`customers` / `clientes`).
  //    Todas as linhas da empresa são lidas (com paginação) e o documento
  //    é comparado só pelos dígitos, então formatação não importa.
  for (const tabela of TABELAS_CLIENTES) {
    try {
      const rows = await carregarLinhasDaEmpresa(tabela, companyId);
      if (!rows || rows.length === 0) continue;
      const scoped = filterByCompany(rows, companyId);
      const encontrado = matchCustomerByDocument(
        scoped.length > 0 ? scoped : rows,
        digits,
      );
      hit = mesclarHits(hit, encontrado);
      if (hit) return hit;
    } catch (e) {
      console.error(`[store] busca de cliente por CNPJ (${tabela}):`, e);
    }
  }

  // 2) Clientes vinculados a ESTA distribuidora via `distributor_customers`.
  //    A tabela pode não existir em bases antigas: nesse caso o passo
  //    é ignorado (o passo 1 já cobre a base de clientes).
  try {
    const { data: vinculos, error } = await (supabaseAdmin as any)
      .from("distributor_customers")
      .select("linked_customer_id")
      .eq("company_id", companyId)
      .not("linked_customer_id", "is", null)
      .limit(2000);
    const ids = (isRowList(vinculos) ? vinculos : [])
      .map((v: any) => v?.linked_customer_id)
      .filter((id: unknown): id is string => typeof id === "string");
    if (!error && ids.length > 0) {
      for (const tabela of TABELAS_CLIENTES) {
        const { data: rows } = await (supabaseAdmin as any)
          .from(tabela)
          .select("*")
          .in("id", ids)
          .limit(2000);
        if (!isRowList(rows) || rows.length === 0) continue;
        const encontrado = matchCustomerByDocument(rows, digits);
        hit = mesclarHits(hit, encontrado);
        if (hit) return hit;
      }
    }
  } catch (e) {
    console.error("[store] busca de cliente por CNPJ (distributor_customers):", e);
  }

  // 3) Lojistas já aprovados na distribuidora (aba "Lojistas" do CRM):
  //    o cliente pode estar ativo na base comercial com o documento em
  //    outra coluna ou em outra tabela. A busca parte do vínculo da
  //    própria distribuidora, então o escopo multiempresa é preservado.
  try {
    const { data: lojistas } = await (supabaseAdmin as any)
      .from("distribuidor_lojistas")
      .select("*")
      .limit(2000);
    const linhas = (isRowList(lojistas) ? lojistas : []).filter((linha: any) => {
      for (const coluna of COLUNAS_EMPRESA_LOJISTA) {
        const valor = linha?.[coluna];
        if (valor === undefined || valor === null) continue;
        return String(valor) === companyId;
      }
      return false;
    });

    // 3a) O próprio vínculo já traz o documento do cliente.
    const hitVinculo = matchCustomerByDocument(linhas, digits);
    if (hitVinculo) return hitVinculo;

    // 3b) O documento está na base comercial, ligado por `usuario_id`.
    const usuarios = linhas
      .map((l: any) => l?.usuario_id)
      .filter((id: unknown): id is string => typeof id === "string");
    if (usuarios.length > 0) {
      const { data: vinculos } = await (supabaseAdmin as any)
        .from("distributor_customers")
        .select("linked_customer_id")
        .eq("company_id", companyId)
        .in("customer_id", usuarios)
        .not("linked_customer_id", "is", null)
        .limit(2000);
      const ids = (isRowList(vinculos) ? vinculos : [])
        .map((v: any) => v?.linked_customer_id)
        .filter((id: unknown): id is string => typeof id === "string");
      if (ids.length > 0) {
        for (const tabela of TABELAS_CLIENTES) {
          const { data: rows } = await (supabaseAdmin as any)
            .from(tabela)
            .select("*")
            .in("id", ids)
            .limit(2000);
          if (!isRowList(rows) || rows.length === 0) continue;
          const encontrado = matchCustomerByDocument(rows, digits);
          hit = mesclarHits(hit, encontrado);
          if (hit) return hit;
        }
      }
    }
  } catch (e) {
    console.error("[store] busca de cliente por CNPJ (distribuidor_lojistas):", e);
  }

  return hit;
}

export const lookupStoreCustomerByCnpj = createServerFn({ method: "GET" })
  .inputValidator(
    z.object({
      companyId: z.string().trim().min(1),
      cnpj: z.string().trim().max(30),
    }),
  )
  .handler(async ({ data }) => {
    // A consulta devolve dados de contato do cliente a partir do documento:
    // limita a taxa por IP para impedir varredura em massa da base.
    const ip = await requestClientIp();
    const limite = rateLimit(`store-lookup:${ip}`, {
      limit: 60,
      windowMs: 60_000,
      blockMs: 30_000,
    });
    if (!limite.ok) {
      return { found: false as const, customer: null, limitado: true as const };
    }

    const digits = onlyDocumentDigits(data.cnpj);
    // Só CPF (11 dígitos) ou CNPJ (14 dígitos) são procurados, e os
    // dígitos verificadores precisam ser válidos.
    if (!digits || (digits.length !== 11 && digits.length !== 14)) {
      return { found: false as const, customer: null, documentoInvalido: true as const };
    }
    if (validarDocumento(digits)) {
      return { found: false as const, customer: null, documentoInvalido: true as const };
    }

    // Escopo multiempresa validado no servidor: o `companyId` informado
    // pelo navegador precisa ser de fato uma loja virtual existente.
    // Sem isso, um visitante poderia apontar o id de outra distribuidora
    // e consultar a base de clientes dela.
    const escopo = await validarEmpresaDaLoja(data.companyId);
    if (!escopo.ok) {
      return { found: false as const, customer: null };
    }

    const hit = await buscarClienteNaDistribuidora(data.companyId, digits);
    if (hit) {
      // A consulta pública confirma apenas a existência do cadastro. Nome,
      // e-mail, telefone e endereço só voltam a ser usados dentro do servidor
      // após a comprovação do e-mail na ativação da conta.
      return {
        found: true as const,
        customer: {
          id: null,
          email: null,
          nome: null,
          telefone: null,
          endereco: null,
          cidade: null,
          estado: null,
        } satisfies StoreCustomerHit,
      };
    }
    return { found: false as const, customer: null };
  });
