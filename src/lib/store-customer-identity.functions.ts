import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

/**
 * Identidade do cliente autenticado na loja virtual privada.
 *
 * Busca o nome / razão social do cliente já cadastrado no CRM a partir do
 * usuário autenticado (auth user id), sempre dentro da distribuidora dona
 * da loja (escopo multiempresa).
 *
 * Fontes, na ordem:
 *  1. `distribuidor_lojistas` — vínculo do lojista na distribuidora
 *     (`usuario_id` = usuário autenticado);
 *  2. `distributor_customers` — vínculo cliente × distribuidora
 *     (`customer_id` = usuário autenticado) e o `linked_customer_id`
 *     correspondente na base de clientes (`customers`).
 */

const CAMPOS_NOME = [
  "razao_social",
  "razaoSocial",
  "nome_fantasia",
  "nomeFantasia",
  "nome_loja",
  "nome",
  "name",
  "cliente_nome",
  "contato_nome",
];

function primeiroValor(
  linha: Record<string, unknown> | null | undefined,
  campos: string[],
): string | null {
  if (!linha) return null;
  for (const campo of campos) {
    const valor = linha[campo];
    if (typeof valor === "string" && valor.trim()) return valor.trim();
  }
  return null;
}

export const getStoreCustomerIdentity = createServerFn({ method: "GET" })
  .inputValidator(
    z.object({
      companyId: z.string().trim().min(1),
      userId: z.string().trim().min(1),
    }),
  )
  .handler(async ({ data }: { data: { companyId: string; userId: string } }) => {
    try {
      // 1) Vínculo do lojista na distribuidora.
      const { data: lojistas, error: erroLojista } = await (supabaseAdmin as any)
        .from("distribuidor_lojistas")
        .select("*")
        .eq("usuario_id", data.userId)
        .limit(20);
      if (erroLojista) {
        console.error("[store] identidade do cliente (distribuidor_lojistas):", erroLojista);
      }
      const lojista = (Array.isArray(lojistas) ? lojistas : []).find((linha: any) => {
        const empresa = linha?.distribuidor_id ?? linha?.company_id ?? linha?.empresa_id;
        return !empresa || String(empresa) === data.companyId;
      });

      // 2) Cliente comercial vinculado à distribuidora.
      let nome = primeiroValor(lojista, CAMPOS_NOME);

      const { data: vinculos, error: erroVinculo } = await (supabaseAdmin as any)
        .from("distributor_customers")
        .select("linked_customer_id")
        .eq("company_id", data.companyId)
        .eq("customer_id", data.userId)
        .limit(20);
      if (erroVinculo) {
        console.error("[store] identidade do cliente (distributor_customers):", erroVinculo);
      }
      const ids = (Array.isArray(vinculos) ? vinculos : [])
        .map((v: any) => v?.linked_customer_id)
        .filter((id: unknown): id is string => typeof id === "string");

      if (ids.length > 0) {
        const { data: clientes, error: erroCliente } = await (supabaseAdmin as any)
          .from("customers")
          .select("*")
          .in("id", ids)
          .limit(20);
        if (erroCliente) {
          console.error("[store] identidade do cliente (customers):", erroCliente);
        }
        const cliente = (Array.isArray(clientes) ? clientes : [])[0] ?? null;
        nome = primeiroValor(cliente, CAMPOS_NOME) ?? nome;
      }

      return { ok: true, nome } as const;
    } catch (e) {
      console.error("[store] identidade do cliente:", e);
      return { ok: false, nome: null } as const;
    }
  });

/**
 * Variante por e-mail, mantida para compatibilidade: procura o nome do
 * cliente pelo e-mail informado, dentro da distribuidora informada.
 */
export const fetchStoreCustomerIdentity = createServerFn({ method: "GET" })
  .inputValidator(
    z.object({
      companyId: z.string().trim().min(1),
      email: z.string().trim().email().optional(),
    }),
  )
  .handler(async ({ data }: { data: { companyId: string; email?: string } }) => {
    const email = (data.email ?? "").trim().toLowerCase();
    if (!email) return { ok: true, nome: null, email: null } as const;

    try {
      const { data: lojistas } = await (supabaseAdmin as any)
        .from("distribuidor_lojistas")
        .select("*")
        .eq("usuario_email", email)
        .limit(20);
      const lojista = (Array.isArray(lojistas) ? lojistas : []).find((linha: any) => {
        const empresa = linha?.distribuidor_id ?? linha?.company_id ?? linha?.empresa_id;
        return !empresa || String(empresa) === data.companyId;
      });

      const { data: clientes } = await (supabaseAdmin as any)
        .from("customers")
        .select("*")
        .eq("email", email)
        .limit(20);
      const cliente = (Array.isArray(clientes) ? clientes : []).find(
        (linha: any) => !linha?.company_id || linha.company_id === data.companyId,
      );

      const nome = primeiroValor(cliente, CAMPOS_NOME) ?? primeiroValor(lojista, CAMPOS_NOME);
      return { ok: true, nome, email } as const;
    } catch (e) {
      console.error("[store] identidade do cliente:", e);
      return { ok: false, nome: null, email } as const;
    }
  });
