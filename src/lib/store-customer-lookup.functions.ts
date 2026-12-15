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
 * Procura (no servidor, com service role) um cliente já cadastrado na
 * distribuidora a partir do CNPJ/CPF informado.
 *
 * Escopo: SOMENTE clientes da distribuidora dona da loja virtual
 * (`companyId`). A consulta é feita no servidor porque as tabelas de
 * clientes podem estar protegidas por RLS (o visitante da loja ainda não
 * é cliente da distribuidora).
 *
 * Fontes consultadas (todas limitadas à distribuidora):
 *  1. `public.customers` — cadastro comercial da distribuidora. O nome da
 *     coluna de empresa varia entre bases (`company_id`, `empresa_id`…),
 *     então todas as variantes são consultadas: um cliente ATIVO que
 *     estava em outra coluna não pode escapar da busca.
 *  2. `public.distributor_customers` — relacionamento lojista × distribuidora:
 *     os `linked_customer_id` vinculados a esta distribuidora também são
 *     clientes dela.
 *  3. `public.distribuidor_lojistas` — o próprio vínculo do lojista na
 *     distribuidora (documento, nome, e-mail, telefone).
 *
 * Devolve `{ found: false }` quando não há cadastro — o fluxo segue para o
 * pedido de análise comercial.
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
      limit: 30,
      windowMs: 60_000,
      blockMs: 5 * 60_000,
    });
    if (!limite.ok) {
      return { found: false as const, customer: null };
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

    let hit: StoreCustomerHit | null = null;

    // 1) Clientes comerciais da própria distribuidora (`customers`).
    //    Todas as colunas de empresa conhecidas são consultadas, para que
    //    o cliente ativo não fique de fora por causa do nome da coluna.
    for (const coluna of COLUNAS_EMPRESA) {
      try {
        const { data: rows, error } = await (supabaseAdmin as any)
          .from("customers")
          .select("*")
          .eq(coluna, data.companyId)
          .limit(2000);
        if (error || !isRowList(rows) || rows.length === 0) continue;
        const scoped = filterByCompany(rows, data.companyId);
        const encontrado = matchCustomerByDocument(scoped, digits);
        hit = mesclarHits(hit, encontrado);
        if (hit) return { found: true as const, customer: hit };
      } catch (e) {
        console.error(`[store] busca de cliente por CNPJ (customers.${coluna}):`, e);
      }
    }

    // 2) Clientes vinculados a ESTA distribuidora via `distributor_customers`.
    //    A tabela pode não existir em bases antigas: nesse caso o passo
    //    é ignorado (o passo 1 já cobre a base de clientes).
    try {
      const { data: vinculos, error } = await (supabaseAdmin as any)
        .from("distributor_customers")
        .select("linked_customer_id")
        .eq("company_id", data.companyId)
        .not("linked_customer_id", "is", null)
        .limit(2000);
      const ids = (isRowList(vinculos) ? vinculos : [])
        .map((v: any) => v?.linked_customer_id)
        .filter((id: unknown): id is string => typeof id === "string");
      if (!error && ids.length > 0) {
        const { data: rows } = await (supabaseAdmin as any)
          .from("customers")
          .select("*")
          .in("id", ids)
          .limit(2000);
        if (isRowList(rows)) {
          const scoped = filterByCompany(rows, data.companyId);
          const encontrado = matchCustomerByDocument(scoped, digits);
          hit = mesclarHits(hit, encontrado);
          if (hit) return { found: true as const, customer: hit };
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
          return String(valor) === data.companyId;
        }
        return false;
      });

      // 3a) O próprio vínculo já traz o documento do cliente.
      const hitVinculo = matchCustomerByDocument(linhas, digits);
      if (hitVinculo) {
        const usuarios = linhas
          .map((l: any) => l?.usuario_id)
          .filter((id: unknown): id is string => typeof id === "string");
        if (usuarios.length > 0) {
          const { data: vinculos } = await (supabaseAdmin as any)
            .from("distributor_customers")
            .select("linked_customer_id")
            .eq("company_id", data.companyId)
            .in("customer_id", usuarios)
            .not("linked_customer_id", "is", null)
            .limit(2000);
          const ids = (isRowList(vinculos) ? vinculos : [])
            .map((v: any) => v?.linked_customer_id)
            .filter((id: unknown): id is string => typeof id === "string");
          if (ids.length > 0) {
            const { data: rows } = await (supabaseAdmin as any)
              .from("customers")
              .select("*")
              .in("id", ids)
              .limit(2000);
            if (isRowList(rows)) {
              const encontrado = matchCustomerByDocument(
                filterByCompany(rows, data.companyId),
                digits,
              );
              const mesclado = mesclarHits(hitVinculo, encontrado);
              if (mesclado) return { found: true as const, customer: mesclado };
            }
          }
        }
        return { found: true as const, customer: hitVinculo };
      }

      // 3b) O documento está na base comercial, ligado por `usuario_id`.
      const usuarios = linhas
        .map((l: any) => l?.usuario_id)
        .filter((id: unknown): id is string => typeof id === "string");
      if (usuarios.length > 0) {
        const { data: vinculos } = await (supabaseAdmin as any)
          .from("distributor_customers")
          .select("linked_customer_id")
          .eq("company_id", data.companyId)
          .in("customer_id", usuarios)
          .not("linked_customer_id", "is", null)
          .limit(2000);
        const ids = (isRowList(vinculos) ? vinculos : [])
          .map((v: any) => v?.linked_customer_id)
          .filter((id: unknown): id is string => typeof id === "string");
        if (ids.length > 0) {
          const { data: rows } = await (supabaseAdmin as any)
            .from("customers")
            .select("*")
            .in("id", ids)
            .limit(2000);
          if (isRowList(rows)) {
            const encontrado = matchCustomerByDocument(
              filterByCompany(rows, data.companyId),
              digits,
            );
            hit = mesclarHits(hit, encontrado);
            if (hit) return { found: true as const, customer: hit };
          }
        }
      }
    } catch (e) {
      console.error("[store] busca de cliente por CNPJ (distribuidor_lojistas):", e);
    }

    return { found: false as const, customer: null };
  });
