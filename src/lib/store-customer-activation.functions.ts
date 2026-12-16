import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { onlyDocumentDigits } from "@/lib/store-customer-lookup";
import {
  findAuthUserIdByEmail,
  validarEmpresaDaLoja,
} from "@/lib/store-tenant-scope.functions";
import {
  maskDocumentoParcial as maskDocumento,
  validatePasswordConfirmation,
  validateStorePassword as validatePasswordStrength,
} from "@/lib/store-customer-activation.rules";
import { rateLimit, requestClientIp } from "@/lib/rate-limit.server";

/** Reexporta a máscara de documento (mantém a API pública do módulo). */
export { maskDocumento };

/**
 * ATIVAÇÃO DE CONTA DE CLIENTE JÁ CADASTRADO NA DISTRIBUIDORA
 * (loja virtual privada).
 *
 * Regra de negócio: o cliente que JÁ existe na base de clientes da
 * distribuidora informa o CPF/CNPJ, confirma/atualiza os dados de contato e
 * CRIA A SENHA de acesso à loja privada. O cadastro comercial NÃO é
 * duplicado: os dados informados ATUALIZAM o registro existente e o vínculo
 * de acesso é reaproveitado; o pedido fica com status `pendente` até a
 * distribuidora aprovar na aba "Lojistas" do CRM (a senha já serve para
 * entrar e acompanhar o pedido).
 *
 * Regras respeitadas:
 *  - a consulta é restrita à distribuidora dona da loja (`companyId`);
 *  - nenhum cliente novo é criado na base comercial;
 *  - não é criada uma segunda conta para o mesmo cliente na mesma
 *    distribuidora (o vínculo e a conta de acesso são reaproveitados);
 *  - a conta de acesso (Auth) é única por e-mail.
 */

/**
 * Cliente "público" do Supabase (chave anon/publishable), usado apenas
 * para os endpoints de autenticação que exigem o papel `anon`
 * (signInWithPassword). O cliente administrativo (service role) não serve
 * para essas chamadas.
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

type ClienteEncontrado = {
  id: string | null;
  email: string | null;
  nome: string | null;
  telefone: string | null;
};

/**
 * Procura o cliente da distribuidora pelo documento. Usa a MESMA regra do
 * botão "Verificar" da loja (base comercial paginada, documento comparado
 * só pelos dígitos, em `customers`, `clientes`, `distributor_customers` ou
 * no vínculo do lojista), sempre limitada à distribuidora acessada.
 */
async function buscarCliente(
  companyId: string,
  cnpj: string,
): Promise<ClienteEncontrado | null> {
  const { buscarClienteNaDistribuidora } = await import(
    "@/lib/store-customer-lookup.functions"
  );
  const hit = await buscarClienteNaDistribuidora(companyId, cnpj);
  if (!hit) return null;
  return {
    id: hit.id ?? null,
    email: hit.email ?? null,
    nome: hit.nome ?? null,
    telefone: hit.telefone ?? null,
  };
}

/** Nomes possíveis das colunas de contato na base comercial. */
const COLUNAS_NOME = ["nome", "razao_social", "nome_fantasia", "nome_cliente", "name"];
const COLUNAS_EMAIL = ["email", "e_mail", "email_contato"];
const COLUNAS_TELEFONE = ["telefone", "celular", "whatsapp", "fone", "phone"];

/**
 * ATUALIZA os dados de contato do cliente que já existe na base comercial da
 * distribuidora. Nunca cria um segundo cliente: altera apenas a linha
 * encontrada pelo documento, e somente as colunas que existem nela.
 */
async function atualizarDadosDoCliente(
  customerId: string | null,
  dados: { nome: string; email: string; telefone: string },
): Promise<void> {
  if (!customerId) return;

  for (const tabela of ["customers", "clientes"]) {
    let linha: Record<string, unknown> | null = null;
    try {
      const { data, error } = await (supabaseAdmin as any)
        .from(tabela)
        .select("*")
        .eq("id", customerId)
        .maybeSingle();
      if (error || !data) continue;
      linha = data as Record<string, unknown>;
    } catch {
      continue;
    }

    const patch: Record<string, string> = {};
    const aplicar = (valor: string, colunas: string[]) => {
      if (!valor) return;
      for (const coluna of colunas) {
        if (!Object.prototype.hasOwnProperty.call(linha, coluna)) continue;
        const atual = linha?.[coluna];
        // Só grava o que realmente mudou.
        if (typeof atual === "string" && atual.trim() === valor.trim()) return;
        patch[coluna] = valor;
        return;
      }
    };
    aplicar(dados.nome, COLUNAS_NOME);
    aplicar(dados.email, COLUNAS_EMAIL);
    aplicar(dados.telefone, COLUNAS_TELEFONE);

    if (Object.keys(patch).length === 0) return;

    try {
      const { error: erroPatch } = await (supabaseAdmin as any)
        .from(tabela)
        .update(patch)
        .eq("id", customerId);
      if (!erroPatch) return;
      // Alguma coluna recusada: grava uma por uma para não perder as demais.
      for (const [coluna, valor] of Object.entries(patch)) {
        await (supabaseAdmin as any)
          .from(tabela)
          .update({ [coluna]: valor })
          .eq("id", customerId);
      }
      return;
    } catch (e) {
      console.error(`[store] ativação: atualizar cliente (${tabela}):`, e);
    }
    return;
  }
}

/**
 * Envia (quando possível) o código de confirmação para o e-mail cadastrado.
 * Opcional: a criação da senha não depende deste envio.
 */
export const sendStoreActivationCode = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      companyId: z.string().trim().min(1),
      cnpj: z.string().trim().max(30),
      email: z.string().trim().max(200).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const escopo = await validarEmpresaDaLoja(data.companyId);
    if (!escopo.ok) {
      return {
        ok: false as const,
        mensagem:
          "Não foi possível validar a loja no momento. Tente novamente em instantes.",
      };
    }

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

    const email = (data.email || cliente.email || "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return {
        ok: false as const,
        mensagem: "Informe um e-mail de contato válido para receber o código.",
      };
    }

    // Garante que exista UMA conta do Auth para este e-mail (sem duplicar).
    let userId = await findAuthUserIdByEmail(email);
    if (!userId) {
      const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
        email,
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

    const { error: otpError } = await publicSupabase().auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false },
    });
    if (otpError) {
      console.error("[store] ativação: signInWithOtp:", otpError.message);
      return {
        ok: false as const,
        mensagem:
          "Não foi possível enviar o código de confirmação agora. Tente novamente em instantes.",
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
 * CRIA A SENHA do cliente já cadastrado (loja virtual privada) e ATUALIZA os
 * dados de contato informados, sem duplicar cadastro nem conta de acesso.
 */
export const completeStoreActivation = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      companyId: z.string().trim().min(1),
      cnpj: z.string().trim().max(30),
      email: z.string().trim().max(200).optional(),
      nome: z.string().trim().max(200).optional(),
      telefone: z.string().trim().max(60).optional(),
      password: z.string().min(6).max(120),
      confirmacaoSenha: z.string().min(6).max(120).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const erroSenha = validatePasswordStrength(data.password);
    if (erroSenha) return { ok: false as const, mensagem: erroSenha };
    if (data.confirmacaoSenha !== undefined) {
      const erroConfirmacao = validatePasswordConfirmation(
        data.password,
        data.confirmacaoSenha,
      );
      if (erroConfirmacao) {
        return { ok: false as const, mensagem: erroConfirmacao };
      }
    }

    // Limita tentativas de criação de senha por IP e por documento.
    const ip = await requestClientIp();
    const limiteDoc = rateLimit(
      `store-activation:${data.companyId}:${onlyDocumentDigits(data.cnpj)}`,
      { limit: 8, windowMs: 15 * 60_000, blockMs: 15 * 60_000 },
    );
    const limiteIp = rateLimit(`store-activation-ip:${ip}`, {
      limit: 20,
      windowMs: 15 * 60_000,
      blockMs: 10 * 60_000,
    });
    if (!limiteDoc.ok || !limiteIp.ok) {
      return {
        ok: false as const,
        mensagem:
          "Muitas tentativas. Aguarde alguns minutos e tente novamente.",
      };
    }

    // Escopo multiempresa validado no servidor.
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

    // Dados confirmados/editados pelo cliente (mantém o que já existia quando
    // o campo vem vazio).
    const nome = (data.nome || cliente.nome || "").trim();
    const telefone = (data.telefone || cliente.telefone || "").trim();
    const email = (data.email || cliente.email || "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return {
        ok: false as const,
        mensagem: "Informe um e-mail de contato válido para acessar a loja virtual.",
      };
    }

    // Conta de acesso: reaproveita a existente (pelo e-mail informado ou
    // pelo e-mail do cadastro) para NÃO duplicar usuário. Qualquer falha
    // nesta etapa NÃO invalida o pedido: os dados de contato são atualizados,
    // o vínculo fica pendente na aba "Lojistas" e o cliente recebe o retorno
    // de aprovação pelo WhatsApp informado.
    const emailCadastro = (cliente.email ?? "").trim().toLowerCase();
    let userId: string | null = null;
    try {
      userId = await findAuthUserIdByEmail(email);
    } catch (e) {
      console.error("[store] ativação: busca de conta por e-mail:", e);
    }

    try {
      if (!userId && emailCadastro && emailCadastro !== email) {
        const idAntigo = await findAuthUserIdByEmail(emailCadastro);
        if (idAntigo) {
          // O cliente mudou o e-mail: atualiza a MESMA conta.
          const { error: erroEmail } = await supabaseAdmin.auth.admin.updateUserById(
            idAntigo,
            { email, email_confirm: true, password: data.password },
          );
          if (erroEmail) {
            console.error("[store] ativação: troca de e-mail:", erroEmail.message);
          }
          userId = idAntigo;
        }
      }
    } catch (e) {
      console.error("[store] ativação: troca de e-mail:", e);
    }

    try {
      if (!userId) {
        const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
          email,
          password: data.password,
          email_confirm: true,
          user_metadata: nome ? { name: nome } : undefined,
        });
        if (created?.user) {
          userId = created.user.id;
        } else {
          // A conta pode já existir: reaproveita e define a senha nela.
          const idExistente = await findAuthUserIdByEmail(email);
          if (idExistente) {
            const { error: erroSenhaExistente } = await supabaseAdmin.auth.admin.updateUserById(
              idExistente,
              {
                password: data.password,
                email_confirm: true,
                ...(nome ? { user_metadata: { name: nome } } : {}),
              },
            );
            if (erroSenhaExistente) {
              console.error(
                "[store] ativação: senha em conta existente:",
                erroSenhaExistente.message,
              );
            }
            userId = idExistente;
          } else {
            console.error("[store] ativação: createUser:", error?.message);
          }
        }
      } else {
        const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
          password: data.password,
          email,
          email_confirm: true,
          ...(nome ? { user_metadata: { name: nome } } : {}),
        });
        if (updErr) {
          console.error("[store] ativação: updateUserById:", updErr.message);
        }
      }
    } catch (e) {
      console.error("[store] ativação: conta de acesso:", e);
    }

    // Atualiza (nunca duplica) os dados de contato na base comercial.
    await atualizarDadosDoCliente(cliente.id, { nome, email, telefone });

    // Nome da distribuidora para as mensagens e para o aviso no CRM.
    let nomeDistribuidora = "distribuidora";
    try {
      const { data: empresa } = await (supabaseAdmin as any)
        .from("companies")
        .select("name")
        .eq("id", data.companyId)
        .maybeSingle();
      if (empresa?.name) nomeDistribuidora = String(empresa.name);
    } catch {
      // mantém o nome genérico
    }

    // Registra o pedido de acesso à loja virtual (reaproveita o vínculo
    // existente). Sem prova de posse do e-mail, o acesso fica PENDENTE de
    // aprovação da distribuidora; se já estava aprovado, continua aprovado.
    await vincularClienteAloja(data.companyId, data.cnpj, userId, {
      id: cliente.id,
      nome: nome || null,
      email,
      telefone: telefone || null,
    });

    // AVISO NO CRM (sino do cabeçalho): o pedido de acesso aparece
    // imediatamente nas notificações e leva para a aba "Lojistas".
    try {
      await (supabaseAdmin as any).from("audit_log").insert({
        company_id: data.companyId,
        user_id: userId,
        user_name: `Loja Virtual – ${nome || cliente.nome || "Cliente"}`,
        action: "store.access_request",
        entity_type: "lojista",
        entity_id: userId ?? null,
        entity_name: nome || cliente.nome || email,
        metadata: {
          customer: nome || cliente.nome || null,
          email,
          telefone: telefone || null,
          cnpj: onlyDocumentDigits(data.cnpj),
        },
      });
    } catch (auditErr) {
      console.error("[store] ativação: audit_log do pedido:", auditErr);
    }

    const mensagemSucesso = `Seu cadastro foi recebido pela ${nomeDistribuidora}. Aguarde a aprovação e o retorno ${telefone ? `pelo WhatsApp ${telefone} informado` : "pelo WhatsApp informado"}.`;

    // Devolve a sessão para o navegador já ficar logado (quando possível).
    try {
      const { data: sessao, error: signErr } = await publicSupabase().auth.signInWithPassword({
        email,
        password: data.password,
      });
      if (!signErr && sessao?.session) {
        return {
          ok: true as const,
          mensagem: mensagemSucesso,
          accessToken: sessao.session.access_token ?? null,
          refreshToken: sessao.session.refresh_token ?? null,
        };
      }
    } catch (e) {
      console.error("[store] ativação: sessão após cadastro:", e);
    }

    return {
      ok: true as const,
      mensagem: mensagemSucesso,
      accessToken: null,
      refreshToken: null,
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
  userId: string | null,
  cliente: ClienteEncontrado,
): Promise<void> {
  const digits = onlyDocumentDigits(cnpj);
  const email = (cliente.email ?? "").trim().toLowerCase();

  try {
    const filtro = userId
      ? `cnpj.eq.${digits},usuario_id.eq.${userId}`
      : `cnpj.eq.${digits}`;
    const { data: existentes } = await (supabaseAdmin as any)
      .from("distribuidor_lojistas")
      .select("*")
      .eq("distribuidor_id", companyId)
      .or(filtro)
      .limit(1);

    let linha = Array.isArray(existentes) ? existentes[0] : undefined;

    // Segunda chance: o documento pode estar gravado com máscara.
    if (!linha) {
      const { data: todos } = await (supabaseAdmin as any)
        .from("distribuidor_lojistas")
        .select("*")
        .eq("distribuidor_id", companyId)
        .limit(2000);
      linha = (Array.isArray(todos) ? todos : []).find(
        (l: any) =>
          (userId && l?.usuario_id === userId) ||
          (l?.cnpj && onlyDocumentDigits(String(l.cnpj)) === digits),
      );
    }

    // Mantém o status aprovado quando já estava aprovado; senão, deixa o
    // pedido pendente para a distribuidora aprovar na aba "Lojistas".
    const statusAtual = String(linha?.status ?? "").toLowerCase();
    const status = statusAtual === "aprovado" ? "aprovado" : "pendente";

    if (linha?.id) {
      await (supabaseAdmin as any)
        .from("distribuidor_lojistas")
        .update({
          ...(userId ? { usuario_id: userId } : {}),
          nome_loja: cliente.nome || linha.nome_loja || null,
          cnpj: digits,
          telefone: cliente.telefone || linha.telefone || null,
          status,
          updated_at: new Date().toISOString(),
        })
        .eq("id", linha.id);
    } else {
      await (supabaseAdmin as any).from("distribuidor_lojistas").insert({
        distribuidor_id: companyId,
        ...(userId ? { usuario_id: userId } : {}),
        nome_loja: cliente.nome || null,
        cnpj: digits,
        telefone: cliente.telefone || null,
        status,
      });
    }
  } catch (e) {
    console.error("[store] ativação: vínculo na loja:", e);
  }

  try {
    if (digits.length === 14 || digits.length === 11) {
      // Mantém o espelho já aprovado; senão grava como pendente.
      const { data: atual } = await (supabaseAdmin as any)
        .from("acessos_loja")
        .select("status")
        .eq("empresa_id", companyId)
        .eq("cnpj", digits)
        .maybeSingle();
      const jaAprovado = String(atual?.status ?? "").toLowerCase() === "aprovado";

      await (supabaseAdmin as any)
        .from("acessos_loja")
        .upsert(
          {
            empresa_id: companyId,
            ...(userId ? { user_id: userId } : {}),
            cnpj: digits,
            nome_contato: cliente.nome || "Cliente",
            email: email || "",
            telefone: cliente.telefone || null,
            status: jaAprovado ? "aprovado" : "pendente",
          },
          { onConflict: "empresa_id,cnpj" },
        );
    }
  } catch (e) {
    console.error("[store] ativação: espelho em acessos_loja:", e);
    try {
      await (supabaseAdmin as any)
        .from("acessos_loja")
        .upsert(
          {
            empresa_id: companyId,
            ...(userId ? { user_id: userId } : {}),
            cnpj: digits,
            status: "pendente",
          },
          { onConflict: "empresa_id,cnpj" },
        );
    } catch (e2) {
      console.error("[store] ativação: espelho mínimo em acessos_loja:", e2);
    }
  }
}
