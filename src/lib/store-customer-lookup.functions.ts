import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  filterByCompany,
  matchCustomerByDocument,
  onlyDocumentDigits,
} from "@/lib/store-customer-lookup";

/**
 * Procura (no servidor, com service role) um cliente já cadastrado na
 * distribuidora a partir do CNPJ/CPF informado.
 *
 * No navegador as tabelas de clientes podem estar protegidas por RLS (o
 * visitante da loja não é cliente da distribuidora ainda), por isso a
 * consulta é feita no servidor. Devolve null quando não há cadastro — o
 * fluxo de cadastro segue normalmente.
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
    if (!digits) return { found: false as const, customer: null };

    const tabelas = ["customers", "clientes"];
    for (const tabela of tabelas) {
      try {
        const { data: rows, error } = await (supabaseAdmin as any)
          .from(tabela)
          .select("*")
          .limit(2000);
        if (error || !Array.isArray(rows) || rows.length === 0) continue;
        const scoped = filterByCompany(rows as Record<string, unknown>[], data.companyId);
        const hit = matchCustomerByDocument(scoped, digits);
        if (hit) return { found: true as const, customer: hit };
      } catch (e) {
        console.error("[store] busca de cliente por CNPJ:", e);
      }
    }
    return { found: false as const, customer: null };
  });
