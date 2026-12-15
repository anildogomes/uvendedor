import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  filterByCompany,
  matchCustomerByDocument,
  onlyDocumentDigits,
} from "@/lib/store-customer-lookup";
import {
  findAuthUserIdByEmail,
  validarEmpresaDaLoja,
} from "@/lib/store-tenant-scope.functions";
import {
  maskDocumentoParcial as maskDocumento,
  validatePasswordConfirmation,
  validateStorePassword as validatePasswordStrength,
} from "@/lib/store-customer-activation.rules";
import { validarDocumento } from "@/lib/store-document-validation";
import { rateLimit, requestClientIp } from "@/lib/rate-limit.server";

/** Reexporta a máscara de documento (mantém a API pública do módulo). */
export { maskDocumento };

/**
 * ATIVAÇÃO DE CONTA DE CLIENTE JÁ CADASTRADO NA DISTRIBUIDORA
 * (loja virtual privada).
 *
 * Objetivo: quando o visitante informa um CPF/CNPJ que JÁ existe na base de
 * clientes da distribuidora, ele criará a senha da conta. Para impedir que
 * alguém crie senha apenas por conhecer o documento de outra pessoa, a
 * ativação exige CONFIRMAÇÃO DE IDENTIDADE: um código é enviado ao contato
 * (e-mail) previamente cadastrado e verificado do cliente, e a senha só é
 * gravada depois que esse código for validado.
 *
 * Regras respeitadas:
 *  - a consulta é restrita à distribuidora dona da loja (`companyId`);
 *  - nada é criado/modificado na base comercial de clientes;
 *  - não é criada uma segunda conta para o mesmo cliente na mesma
 *    distribuidora (o vínculo é reaproveitado/atualizado);
 *  - a senha só é gravada depois da prova de posse do contato.
 */

/**
 * Cliente "público" do Supabase (chave anon/publishable), usado apenas
 * para os endpoints de autenticação que exigem o papel `anon`
 * (signInWithOtp / verifyOtp / signInWithPassword). O cliente administrativo
 * (service role) não serve para essas chamadas.
 */
function publicSupabase() {
  const url =
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
  const key =
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    "";
  if (!url || !key) throw new Error("Supabase não configurado no servidor.");
  return createClient(url, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

/** Senha aleatória (usada só como placeholder quando a conta ainda não existe). */
function randomSenha(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  // Aleatoriedade criptográfica: esta senha é temporária e guarda a conta
  // até o cliente definir a dele; Math.random é previsível.
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += chars[bytes[i] % chars.length];
  }
  return `Aa1${out}`;
}

type ClienteEncontrado = {
  email: string | null;
  nome: string | null;
  telefone: string | null;
};

/**
 * Procura o cliente da distribuidora pelo documento. Espelha a lógica da
 * verificação de CNPJ (customers + distributor_customers), sempre filtrando
 * pela distribuidora acessada.
 */
async function buscarCliente(
  companyId: string,
  cnpj: string,
): Promise<ClienteEncontrado | null> {
  const digits = onlyDocumentDigits(cnpj);
  if (!digits || (digits.length !== 11 && digits.length !== 14)) return null;
  // Documento com dígitos verificadores inválidos nunca casa com um
  // cliente da base (evita ativar uma conta com CPF/CNPJ digitado errado).
  if (validarDocumento(digits)) return null;

  try {
    const { data: rows, error } = await (supabaseAdmin as any)
      .from("customers")
      .select("*")
      .eq("company_id", companyId)
      .limit(2000);
    if (!error && Array.isArray(rows) && rows.length > 0) {
      const hit = matchCustomerByDocument(filterByCompany(rows, companyId), digits);
      if (hit) return hit;
    }
  } catch (e) {
    console.error("[store] ativação: busca em customers:", e);
  }

  try {
    const { data: vinculos, error } = await (supabaseAdmin as any)
      .from("distributor_customers")
      .select("linked_customer_id")
      .eq("company_id", companyId)
      .not("linked_customer_id", "is", null)
      .limit(2000);
    const ids = (Array.isArray(vinculos) ? vinculos : [])
      .map((v: any) => v?.linked_customer_id)
      .filter((id: unknown): id is string => typeof id === "string");
    if (!error && ids.length > 0) {
      const { data: rows } = await (supabaseAdmin as any)
        .from("customers")
        .select("*")
        .in("id", ids)
        .eq("company_id", companyId)
        .limit(2000);
      if (Array.isArray(rows)) {
        const hit = matchCustomerByDocument(filterByCompany(rows, companyId), digits);
        if (hit) return hit;
      }
    }
  } catch (e) {
    console.error("[store] ativação: busca em distributor_customers:", e);
  }

  // 3) Lojistas já aprovados na distribuidora (aba "Lojistas" do CRM):
  //    o cliente pode estar ativo na base comercial com o documento em
  //    outra coluna ou em outra tabela. A busca parte do vínculo da
  //    própria distribuidora, então o escopo multiempresa é preservado.
  try {
    const { data: lojistas } = await (supabaseAdmin as any)
      .from("distribuidor_lojistas")
      .select("usuario_id, razao_social, nome_loja, cnpj")
      .eq("distribuidor_id", companyId)
      .limit(2000);
    const linhas = Array.isArray(lojistas) ? lojistas : [];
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
      const ids = (Array.isArray(vinculos) ? vinculos : [])
        .map((v: any) => v?.linked_customer_id)
        .filter((id: unknown): id is string => typeof id === "string");
      if (ids.length > 0) {
        const { data: rows } = await (supabaseAdmin as any)
          .from("customers")
          .select("*")
          .in("id", ids)
          .limit(2000);
        if (Array.isArray(rows)) {
          const hit = matchCustomerByDocument(filterByCompany(rows, companyId), digits);
          if (hit) return hit;
        }
      }
    }
  } catch (e) {
    console.error("[store] ativação: busca em distribuidor_lojistas:", e);
  }

  return null;
}
/**
 * Etapa 1 — envia o código de confirmação para o contato cadastrado do
 * cliente (e-mail verificado no cadastro da distribuidora).
 */
export const sendStoreActivationCode = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      companyId: z.string().trim().min(1),
      cnpj: z.string().trim().max(30),
    }),
  )
  .handler(async ({ data }) => {
    // Escopo multiempresa validado no servidor: a ativação só acontece
    // para uma loja virtual existente (a distribuidora visitada).
    const escopo = await validarEmpresaDaLoja(data.companyId);
    if (!escopo.ok) {
      return {
        ok: false as const,
        mensagem:
          "Não foi possível validar a loja no momento. Tente novamente em instantes.",
      };
    }

    // Limita o envio de códigos (evita bombardeio de e-mail e sondagem de
    // documentos cadastrados).
    const ip = await requestClientIp();
    const limiteDoc = rateLimit(
      `store-activation:${data.companyId}:${onlyDocumentDigits(data.cnpj)}`,
      { limit: 3, windowMs: 10 * 60_000, blockMs: 15 * 60_000 },
    );
    const limiteIp = rateLimit(`store-activation-ip:${ip}`, {
      limit: 15,
      windowMs: 10 * 60_000,
      blockMs: 10 * 60_000,
    });
    if (!limiteDoc.ok || !limiteIp.ok) {
      return {
        ok: false as const,
        mensagem:
          "Muitas solicitações de código. Aguarde alguns minutos e tente novamente.",
      };
    }

    const cliente = await buscarCliente(data.companyId, data.cnpj);
    if (!cliente) {
      return {
        ok: false as const,
        mensagem:
          "Não encontramos seu cadastro em nossa base. Você poderá solicitar uma análise comercial para se tornar nosso cliente.",
      };
    }

    const email = (cliente.email ?? "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return {
        ok: false as const,
        mensagem:
          "Não encontramos um e-mail de contato validado para este cadastro. Fale com a distribuidora para regularizar seus dados.",
      };
    }

    // Garante que exista UMA conta do Auth para este e-mail (sem duplicar).
    let userId = await findAuthUserIdByEmail(email);
    if (!userId) {
      const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: randomSenha(),
        email_confirm: true,
        user_metadata: cliente.nome ? { name: cliente.nome } : undefined,
      });
      if (!created?.user) {
        console.error("[store] ativação: createUser:", error?.message);
        return {
          ok: false as const,
          mensagem: "Não foi possível iniciar a ativação agora. Tente novamente em instantes.",
        };
      }
      userId = created.user.id;
    }

    // Envia o código de confirmação para o e-mail cadastrado do cliente.
    const { error: otpError } = await publicSupabase().auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false },
    });
    if (otpError) {
      console.error("[store] ativação: signInWithOtp:", otpError.message);
      return {
        ok: false as const,
        mensagem:
          "Não foi possível enviar o código de confirmação agora. Tente novamente em instantes ou fale com a distribuidora.",
      };
    }

    return {
      ok: true as const,
      email,
      nome: cliente.nome,
      telefone: cliente.telefone,
      documentoMascarado: maskDocumento(data.cnpj),
    };
  });

/**
 * Etapa 2 — valida o código recebido e grava a nova senha da conta.
 */
export const completeStoreActivation = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      companyId: z.string().trim().min(1),
      cnpj: z.string().trim().max(30),
      email: z.string().trim().min(3),
      codigo: z.string().trim().min(4).max(12),
      password: z.string().min(8).max(120),
      confirmacaoSenha: z.string().min(8).max(120).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const erroSenha = validatePasswordStrength(data.password);
    if (erroSenha) return { ok: false as const, mensagem: erroSenha };
    // Quando o navegador envia a confirmação, ela precisa ser igual.
    if (data.confirmacaoSenha !== undefined) {
      const erroConfirmacao = validatePasswordConfirmation(
        data.password,
        data.confirmacaoSenha,
      );
      if (erroConfirmacao) {
        return { ok: false as const, mensagem: erroConfirmacao };
      }
    }

    // Limita tentativas de código (evita força bruta sobre o OTP).
    const ipTentativa = await requestClientIp();
    const limiteCodigo = rateLimit(
      `store-activation-code:${data.companyId}:${onlyDocumentDigits(data.cnpj)}`,
      { limit: 10, windowMs: 15 * 60_000, blockMs: 30 * 60_000 },
    );
    const limiteCodigoIp = rateLimit(`store-activation-code-ip:${ipTentativa}`, {
      limit: 30,
      windowMs: 15 * 60_000,
      blockMs: 15 * 60_000,
    });
    if (!limiteCodigo.ok || !limiteCodigoIp.ok) {
      return {
        ok: false as const,
        mensagem:
          "Muitas tentativas de código. Aguarde alguns minutos e peça um novo código.",
      };
    }

    // Escopo multiempresa validado no servidor (nenhuma ativação para
    // distribuidora diferente da loja acessada).
    const escopo = await validarEmpresaDaLoja(data.companyId);
    if (!escopo.ok) {
      return {
        ok: false as const,
        mensagem:
          "Não foi possível validar a loja no momento. Tente novamente em instantes.",
      };
    }

    const cliente = await buscarCliente(data.companyId, data.cnpj);
    if (!cliente) {
      return {
        ok: false as const,
        mensagem:
          "Não encontramos seu cadastro em nossa base. Você poderá solicitar uma análise comercial para se tornar nosso cliente.",
      };
    }

    const email = (cliente.email ?? "").trim().toLowerCase();
    if (!email || email !== data.email.trim().toLowerCase()) {
      return {
        ok: false as const,
        mensagem:
          "O contato de confirmação não confere com o cadastro da distribuidora. Solicite a análise comercial.",
      };
    }

    // Prova de posse do contato: valida o código enviado por e-mail.
    // O template de e-mail pode ser de código (OTP) ou de link mágico —
    // por isso tentamos os dois formatos antes de recusar.
    const token = data.codigo.trim();
    const authPublico = publicSupabase();
    let userId: string | null = null;
    for (const tipo of ["email", "magiclink"] as const) {
      const { data: otpData, error: otpError } = await authPublico.auth.verifyOtp({
        email,
        token,
        type: tipo,
      });
      if (!otpError && otpData?.user) {
        userId = otpData.user.id;
        break;
      }
      console.error(`[store] ativação: verifyOtp (${tipo}):`, otpError?.message);
    }
    if (!userId) {
      return {
        ok: false as const,
        mensagem: "Código inválido ou expirado. Peça um novo código e tente novamente.",
      };
    }

    // Grava a senha escolhida pelo cliente (conta já existente, sem criar
    // uma segunda conta para o mesmo cliente na mesma distribuidora).
    const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      password: data.password,
      email_confirm: true,
    });
    if (updErr) {
      console.error("[store] ativação: updateUserById:", updErr.message);
      return {
        ok: false as const,
        mensagem: "Não foi possível registrar sua senha agora. Tente novamente em instantes.",
      };
    }

    // Libera o acesso à loja virtual da distribuidora. Reaproveita o
    // vínculo existente (mesmo documento + distribuidora) para não criar
    // um segundo registro do mesmo cliente.
    await vincularClienteAloja(data.companyId, data.cnpj, userId, cliente);

    // Devolve a sessão para o navegador já ficar logado.
    const { data: sessao, error: signErr } = await authPublico.auth.signInWithPassword({
      email,
      password: data.password,
    });
    if (signErr || !sessao?.session) {
      return {
        ok: true as const,
        mensagem: "Senha cadastrada! Entre com a sua senha para acessar a loja.",
        accessToken: null,
        refreshToken: null,
      };
    }

    return {
      ok: true as const,
      mensagem: "Senha cadastrada! Bem-vindo(a) à nossa loja virtual.",
      accessToken: sessao.session.access_token ?? null,
      refreshToken: sessao.session.refresh_token ?? null,
    };
  });

/**
 * Cria/atualiza o vínculo entre o cliente e a loja virtual da distribuidora.
 * Escrita defensiva: se a tabela não existir ou faltar alguma coluna, o
 * fluxo de ativação não quebra (apenas o acesso fica para revisão manual).
 */
async function vincularClienteAloja(
  companyId: string,
  cnpj: string,
  userId: string,
  cliente: ClienteEncontrado,
): Promise<void> {
  const digits = onlyDocumentDigits(cnpj);
  const email = (cliente.email ?? "").trim().toLowerCase();

  try {
    // Procura o vínculo existente pelo MESMO documento ou pelo MESMO
    // usuário (para não gerar duplicata: há unicidade
    // (distribuidor_id, usuario_id) na tabela).
    const { data: existentes } = await (supabaseAdmin as any)
      .from("distribuidor_lojistas")
      .select("*")
      .eq("distribuidor_id", companyId)
      .or(`cnpj.eq.${digits},usuario_id.eq.${userId}`)
      .limit(1);

    const linha = Array.isArray(existentes) ? existentes[0] : undefined;

    // Colunas reais de `distribuidor_lojistas`: distribuidor_id, usuario_id,
    // nome_loja, razao_social, nome_fantasia, cnpj, telefone, status.
    if (linha?.id) {
      await (supabaseAdmin as any)
        .from("distribuidor_lojistas")
        .update({
          usuario_id: userId,
          nome_loja: cliente.nome || linha.nome_loja || null,
          cnpj: digits,
          telefone: cliente.telefone || linha.telefone || null,
          status: "aprovado",
          updated_at: new Date().toISOString(),
        })
        .eq("id", linha.id);
    } else {
      await (supabaseAdmin as any).from("distribuidor_lojistas").insert({
        distribuidor_id: companyId,
        usuario_id: userId,
        nome_loja: cliente.nome || null,
        cnpj: digits,
        telefone: cliente.telefone || null,
        status: "aprovado",
      });
    }
  } catch (e) {
    console.error("[store] ativação: vínculo na loja:", e);
  }

  try {
    // `acessos_loja` tem unicidade (empresa_id, cnpj) e o gatilho aceita
    // 11 (CPF) ou 14 (CNPJ) dígitos. O espelho é feito nos dois casos para
    // que clientes pessoa física também visualizem os preços privados.
    if (digits.length === 14 || digits.length === 11) {
      await (supabaseAdmin as any)
        .from("acessos_loja")
        .upsert(
          {
            empresa_id: companyId,
            user_id: userId,
            cnpj: digits,
            nome_contato: cliente.nome || "Cliente",
            email: email || "",
            telefone: cliente.telefone || null,
            status: "aprovado",
          },
          { onConflict: "empresa_id,cnpj" },
        );
    }
  } catch (e) {
    console.error("[store] ativação: espelho em acessos_loja:", e);
    // Fallback: repete o espelho apenas com as colunas mínimas da tabela
    // (empresa_id, user_id, cnpj e status), para o caso de a base não ter
    // as colunas de contato informadas acima.
    try {
      await (supabaseAdmin as any)
        .from("acessos_loja")
        .upsert(
          {
            empresa_id: companyId,
            user_id: userId,
            cnpj: digits,
            status: "aprovado",
          },
          { onConflict: "empresa_id,cnpj" },
        );
    } catch (e2) {
      console.error("[store] ativação: espelho mínimo em acessos_loja:", e2);
    }
  }
}
