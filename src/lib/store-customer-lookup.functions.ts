import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  filterByCompany,
  matchCustomerByDocument,
  onlyDocumentDigits,
} from "@/lib/store-customer-lookup";
import { validarEmpresaDaLoja } from "@/lib/store-tenant-scope.functions";
import { validarDocumento } from "@/lib/store-document-validation";

/**
 * Procura (no servidor, com service role) um cliente já cadastrado na
 * distribuidora a partir do CNPJ/CPF informado.
 *
 * Escopo: SOMENTE clientes da distribuidora dona da loja virtual
 * (`companyId`). A consulta é feita no servidor porque as tabelas de
 * clientes podem estar protegidas por RLS (o visitante da loja ainda não
 * é cliente da distribuidora).
 *
 * Fontes consultadas:
 *  1. `public.customers` — cadastro comercial da distribuidora
 *     (`company_id` = distribuidora), filtrado por `company_id`;
 *  2. `public.distributor_customers` — relacionamento lojista × distribuidora:
 *     os `linked_customer_id` vinculados a esta distribuidora também são
 *     clientes dela.
 *
 * Devolve `{ found: false }` quando não há cadastro — o fluxo segue para o
 * pedido de análise comercial.
 */
export const lookupStoreCustomerByCnpj = createServerFn({ method: "GET" })
  .inputValidator(
    z.object({
      companyId: z.string().trim().min(1),
      cnpj: z.string().trim().max(30),
    }),
  )
  .handler(async ({ data }) => {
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

    // 1) Clientes comerciais da própria distribuidora (`customers.company_id`).
    try {
      const { data: rows, error } = await (supabaseAdmin as any)
        .from("customers")
        .select("*")
        .eq("company_id", data.companyId)
        .limit(2000);
      if (!error && isRowList(rows) && rows.length > 0) {
        const scoped = filterByCompany(rows, data.companyId);
        const hit = matchCustomerByDocument(scoped, digits);
        if (hit) return { found: true as const, customer: hit };
      }
    } catch (e) {
      console.error("[store] busca de cliente por CNPJ (customers):", e);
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
          .eq("company_id", data.companyId)
          .limit(2000);
        if (isRowList(rows)) {
          const hit = matchCustomerByDocument(filterByCompany(rows, data.companyId), digits);
          if (hit) return { found: true as const, customer: hit };
        }
      }
    } catch (e) {
      console.error("[store] busca de cliente por CNPJ (distributor_customers):", e);
    }

    return { found: false as const, customer: null };
  });

/** Guarda simples contra valores que não são listas de linhas. */
function isRowList(valor: unknown): valor is Record<string, unknown>[] {
  return Array.isArray(valor);
}
