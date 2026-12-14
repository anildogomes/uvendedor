import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { lookupStoreCustomerByCnpj } from "@/lib/store-customer-lookup.functions";
import { validarEmpresaDaLoja } from "@/lib/store-tenant-scope.functions";
import { validarDocumento } from "@/lib/store-document-validation";

/**
 * SOLICITAÇÃO DE CADASTRO COMERCIAL — REGISTRO NO SERVIDOR.
 *
 * Usado pelo visitante da loja virtual privada que NÃO é cliente da
 * distribuidora: o documento informado (CPF/CNPJ) não existe na base de
 * clientes da distribuidora dona da loja, então o visitante preenche o
 * formulário de solicitação comercial.
 *
 * Regras respeitadas aqui:
 *  - a solicitação é SEMPRE vinculada à distribuidora dona da loja
 *    (`company_id`), nunca a outra — separação multiempresa;
 *  - antes de gravar, o documento é conferido novamente na base de
 *    clientes DAQUELA distribuidora (evita duplicidade);
 *  - nada é criado em `customers` nem alterado: a solicitação fica em
 *    `store_commercial_requests` com situação "Pendente de análise";
 *  - a gravação é feita no servidor (service role); o navegador do
 *    visitante não tem privilégio sobre a tabela.
 */

const documento = z
  .string()
  .trim()
  .min(1, "Informe o CPF ou CNPJ.")
  .refine(
    (v) => {
      const d = v.replace(/\D/g, "");
      return d.length === 11 || d.length === 14;
    },
    "CPF ou CNPJ inválido.",
  )
  .refine((v) => !validarDocumento(v), "CPF ou CNPJ inválido.");

const schema = z.object({
  companyId: z.string().trim().min(1),
  tipoPessoa: z.enum(["fisica", "juridica"]),
  cnpj: documento,
  razaoSocial: z.string().trim().min(2, "Informe o nome completo ou razão social."),
  nomeFantasia: z.string().trim().max(120).optional(),
  nomeResponsavel: z.string().trim().min(2, "Informe o nome do responsável."),
  telefone: z.string().trim().min(8, "Informe o telefone/WhatsApp."),
  email: z.string().trim().email("Informe um e-mail válido."),
  cep: z.string().trim().min(5, "Informe o CEP."),
  estado: z.string().trim().min(2, "Informe o estado."),
  cidade: z.string().trim().min(2, "Informe a cidade."),
  bairro: z.string().trim().min(1, "Informe o bairro."),
  endereco: z.string().trim().min(2, "Informe o endereço."),
  numero: z.string().trim().max(20).optional(),
  complemento: z.string().trim().max(120).optional(),
});

export type CommercialRequestInput = z.input<typeof schema>;

/**
 * Registra a solicitação comercial. Devolve:
 *  { ok: true }            — solicitação gravada (situação: pendente);
 *  { ok: false, motivo }   — já existe cliente (duplicate) ou falha.
 */
export const submitCommercialRequest = createServerFn({ method: "POST" })
  .inputValidator(schema)
  .handler(async ({ data }): Promise<
    { ok: true } | { ok: false; motivo: "duplicado" | "falha"; mensagem: string }
  > => {
    const digits = data.cnpj.replace(/\D/g, "");

    // Escopo multiempresa validado no servidor: a solicitação só pode ser
    // gravada para uma loja virtual existente (a distribuidora visitada).
    const escopo = await validarEmpresaDaLoja(data.companyId);
    if (!escopo.ok) {
      return {
        ok: false,
        motivo: "falha",
        mensagem:
          "Não foi possível identificar a loja solicitada. Recarregue a página e tente novamente.",
      };
    }

    // Reconfere a duplicidade: só clientes DESTA distribuidora contam.
    try {
      const busca = await lookupStoreCustomerByCnpj({
        data: { companyId: data.companyId, cnpj: digits },
      });
      if (busca?.found) {
        return {
          ok: false,
          motivo: "duplicado",
          mensagem:
            "Já encontramos um cadastro com este documento em nossa distribuidora. Entre com a sua senha ou use “Esqueceu sua senha ou primeiro acesso?”.",
        };
      }
    } catch (e) {
      console.error("[store] conferência de duplicidade (solicitação comercial):", e);
    }

    const linha = {
      company_id: data.companyId,
      tipo_pessoa: data.tipoPessoa,
      documento: digits,
      razao_social: data.razaoSocial,
      nome_fantasia: data.tipoPessoa === "juridica" ? data.nomeFantasia || null : null,
      nome_responsavel: data.nomeResponsavel,
      telefone: data.telefone.replace(/\D/g, ""),
      email: data.email.trim().toLowerCase(),
      cep: data.cep.replace(/\D/g, ""),
      estado: data.estado.trim().toUpperCase(),
      cidade: data.cidade.trim(),
      bairro: data.bairro.trim(),
      endereco: data.endereco.trim(),
      numero: data.numero?.trim() || null,
      complemento: data.complemento?.trim() || null,
      situacao: "Pendente de análise",
      origem: "loja virtual",
    };

    try {
      const { error } = await (supabaseAdmin as any)
        .from("store_commercial_requests")
        .insert(linha);
      if (error) throw error;
      return { ok: true };
    } catch (e) {
      console.error("[store] gravação da solicitação comercial:", e);
      return {
        ok: false,
        motivo: "falha",
        mensagem: "Não foi possível enviar sua solicitação agora. Tente novamente em instantes.",
      };
    }
  });
