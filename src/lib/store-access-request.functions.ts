import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * PEDIDO DE ACESSO DO LOJISTA — REGISTRO NO SERVIDOR (SEM DEPENDER DE SESSÃO).
 *
 * POR QUE ISTO EXISTE: as RPCs `loja_solicitar_vinculo` e
 * `loja_solicitar_acesso` exigem `auth.uid()` (sem sessão => 42501).
 * Quando o novo usuário criava a conta e o login automático falhava
 * DEPOIS da criação da conta (o Auth exige confirmação de e-mail), o fluxo
 * abortava antes de gravar o pedido — e a solicitação NUNCA aparecia no
 * CRM (aba "Lojistas / Solicitações de acesso").
 *
 * Aqui tudo acontece no servidor (service role):
 *  1) garante a conta do lojista (idempotente, `email_confirm: true`);
 *  2) autentica o lojista no servidor e devolve a sessão para o navegador
 *     (o erro "não foi possível entrar automaticamente" deixa de existir);
 *  3) grava o vínculo `distribuidor_lojistas` (status `pendente`) — é a
 *     fonte da aba "Lojistas / Solicitações de acesso" do CRM;
 *  4) grava o pedido `acessos_loja` (status `pendente`) — fila por CNPJ,
 *     usada pelas lojas com PREÇOS privados (`legacy: true`);
 *  5) vincula o usuário ao CNPJ em `acessos_loja_cnpj_links`.
 *
 * SEGURANÇA:
 *  - a service role NUNCA vai para o navegador (fica no servidor);
 *  - a senha do lojista é usada só para criar/entrar na conta e nunca é
 *    devolvida;
 *  - a aprovação continua MANUAL no CRM (o status gravado é sempre
 *    `pendente`);
 *  - tabelas ausentes (migration não aplicada) não quebram o fluxo.
 */

const requestSchema = z.object({
  /** Distribuidora dona da loja virtual. */
  companyId: z.string().trim().min(1, "Distribuidora inválida."),
  /** E-mail do lojista. */
  email: z.string().trim().email("E-mail inválido.").max(200),
  /** Senha escolhida pelo lojista (mín. 6). */
  password: z.string().min(6, "A senha precisa ter ao menos 6 caracteres.").max(200),
  /** Nome do responsável. */
  name: z.string().trim().max(200).optional(),
  /** CNPJ (aceita com máscara; validado em 14 dígitos). */
  cnpj: z.string().trim().max(30),
  /** Razão social / nome da loja. */
  razaoSocial: z.string().trim().max(200).optional(),
  /** Nome fantasia da loja do lojista. */
  nomeFantasia: z.string().trim().max(200).optional(),
  /** Nome de exibição da loja do lojista. */
  nomeLoja: z.string().trim().max(200).optional(),
  /** Nome do contato. */
  nomeContato: z.string().trim().max(200).optional(),
  /** Telefone / WhatsApp. */
  telefone: z.string().trim().max(40).optional(),
  /**
   * A loja usa PREÇOS privados: o pedido também entra na fila legada por
   * CNPJ (`acessos_loja`), que é a fila de aprovação desse modo no CRM.
   */
  legacy: z.boolean().optional(),
});

const onlyDigits = (value: string) => value.replace(/\D/g, "");

/** A tabela/RPC não existe neste banco (migration ausente)? */
function isMissingRelation(error: unknown): boolean {
  const code = String((error as { code?: string })?.code ?? "");
  const message = String((error as { message?: string })?.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    code === "42883" ||
    code === "PGRST202" ||
    message.includes("does not exist") ||
    message.includes("não existe") ||
    message.includes("schema cache")
  );
}

/** Procura o id de um usuário do Auth pelo e-mail (service role). */
async function findAuthUserIdByEmail(
  supabaseAdmin: any,
  email: string,
): Promise<string | null> {
  for (let page = 1; page <= 5; page += 1) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) break;
    const users = (data?.users ?? []) as Array<{ id: string; email?: string }>;
    const found = users.find((user) => (user.email ?? "").toLowerCase() === email);
    if (found) return found.id;
    if (users.length < 200) break;
  }
  return null;
}

/**
 * Registra o pedido de acesso do lojista e devolve a sessão (quando
 * possível) para o navegador abrir a loja já autenticado.
 */
export const submitStoreAccessRequestServer = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => requestSchema.parse(data))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const email = data.email.trim().toLowerCase();
    const cnpj = onlyDigits(data.cnpj);
    const nomeContato =
      (data.nomeContato ?? data.nomeFantasia ?? data.name ?? "").trim() || "Lojista";
    const razaoSocial = (data.razaoSocial ?? data.name ?? "").trim() || nomeContato;
    const nomeFantasia =
      (data.nomeFantasia ?? data.nomeLoja ?? data.razaoSocial ?? "").trim() || razaoSocial;
    const nomeLoja =
      (data.nomeLoja ?? data.nomeFantasia ?? data.razaoSocial ?? "").trim() || razaoSocial;
    const telefone = (data.telefone ?? "").trim() || null;
    /** A loja usa PREÇOS privados (fila legada `acessos_loja`)? */
    const legacy = data.legacy === true;

    if (cnpj.length !== 14) {
      throw new Error("CNPJ inválido: informe os 14 dígitos do CNPJ.");
    }

    // A distribuidora precisa existir.
    const { data: empresa, error: empresaError } = await supabaseAdmin
      .from("companies")
      .select("id")
      .eq("id", data.companyId)
      .maybeSingle();
    if (empresaError || !empresa) {
      throw new Error("Distribuidora não encontrada.");
    }

    // 1) Conta do lojista (idempotente).
    let contaCriada = false;
    let userIdFromCreate: string | null = null;
    const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: data.password,
      email_confirm: true,
      user_metadata: { name: razaoSocial },
    });
    if (created?.user) {
      contaCriada = true;
      // A conta acabou de ser criada por NÓS: podemos registrar o vínculo
      // com segurança (prova de posse da conta).
      userIdFromCreate = created.user.id;
    } else if (createError) {
      const raw = createError.message?.toLowerCase() ?? "";
      const alreadyExists =
        raw.includes("already") || raw.includes("registered") || raw.includes("exists");
      if (!alreadyExists) {
        console.error("[store] createUser:", createError.message);
        throw new Error("Não foi possível criar a sua conta agora. Tente novamente em instantes.");
      }
    }

    // 2) Sessão do lojista (login no servidor: o navegador recebe a sessão
    //    pronta e os preços podem ser reidratados sem novo login).
    let userId: string | null = null;
    let accessToken: string | null = null;
    let refreshToken: string | null = null;

    const { data: signInData, error: signInError } = await supabaseAdmin.auth.signInWithPassword({
      email,
      password: data.password,
    });
    if (!signInError && signInData?.session) {
      userId = signInData.session.user.id;
      accessToken = signInData.session.access_token ?? null;
      refreshToken = signInData.session.refresh_token ?? null;
    } else if (!userId) {
      // A conta pode já existir com outra senha (ou o login pode ter sido
      // bloqueado): ainda assim o pedido é registrado, pelo id do usuário.
      userId = await findAuthUserIdByEmail(supabaseAdmin, email);
    }

    // O pedido só é gravado quando provamos a posse da conta: ou a conta
    // acabou de ser criada aqui, ou o lojista entrou com a senha certa.
    // Sem isso, qualquer visitante poderia abrir um pedido em nome de
    // terceiros apenas informando o e-mail alheio.
    const podeRegistrar = Boolean(accessToken) || contaCriada;
    if (!accessToken && userIdFromCreate) {
      userId = userIdFromCreate;
    }

    // 3) Vínculo com a distribuidora (`distribuidor_lojistas`) — é a fonte
    //    da aba "Lojistas / Solicitações de acesso" do CRM.
    let vinculoGravado = false;
    /** Motivo da não-gravação (usado pelo front para orientar o lojista). */
    let motivo: "conta_existente" | "falha_gravacao" | null = null;
    if (podeRegistrar && userId) {
      const { data: vinculo, error: vinculoError } = await (supabaseAdmin as any)
        .from("distribuidor_lojistas")
        .select("id,status")
        .eq("distribuidor_id", data.companyId)
        .eq("usuario_id", userId)
        .maybeSingle();

      if (vinculoError && !isMissingRelation(vinculoError)) {
        console.error("[store] distribuidor_lojistas select:", vinculoError.message);
      } else if (!vinculo) {
        const { error: insertError } = await (supabaseAdmin as any).from("distribuidor_lojistas").insert({
          distribuidor_id: data.companyId,
          usuario_id: userId,
          nome_loja: nomeLoja,
          razao_social: razaoSocial,
          nome_fantasia: nomeFantasia,
          cnpj,
          telefone,
          status: "pendente",
        });
        if (insertError && !isMissingRelation(insertError)) {
          console.error("[store] distribuidor_lojistas insert:", insertError.message);
          motivo = "falha_gravacao";
        } else if (!insertError) {
          vinculoGravado = true;
        }
      } else if (vinculo.status === "pendente") {
        const { error: updateError } = await (supabaseAdmin as any)
          .from("distribuidor_lojistas")
          .update({
            nome_loja: nomeLoja,
            razao_social: razaoSocial,
            nome_fantasia: nomeFantasia,
            cnpj,
            telefone,
          })
          .eq("id", vinculo.id);
        if (updateError && !isMissingRelation(updateError)) {
          console.error("[store] distribuidor_lojistas update:", updateError.message);
          motivo = "falha_gravacao";
        } else if (!updateError) {
          vinculoGravado = true;
        }
      } else {
        // Já aprovado ou bloqueado: o pedido já existe (nada a gravar).
        vinculoGravado = true;
      }
    }

    // 4) Fila de pedidos por CNPJ (`acessos_loja`) — usada pelas lojas com
    //    PREÇOS privados (modo legado de aprovação por CNPJ). Nas lojas
    //    privadas o pedido vive em `distribuidor_lojistas` (aba "Lojistas").
    if (legacy && podeRegistrar) {
      const { data: pedido, error: pedidoError } = await (supabaseAdmin as any)
        .from("acessos_loja")
        .select("id,status")
        .eq("empresa_id", data.companyId)
        .eq("cnpj", cnpj)
        .maybeSingle();

      if (pedidoError && !isMissingRelation(pedidoError)) {
        console.error("[store] acessos_loja select:", pedidoError.message);
      } else if (!pedido) {
        const { error: insertError } = await (supabaseAdmin as any).from("acessos_loja").insert({
          empresa_id: data.companyId,
          user_id: userId,
          cnpj,
          razao_social: razaoSocial,
          nome_contato: nomeContato,
          email,
          telefone,
          status: "pendente",
        });
        if (insertError && !isMissingRelation(insertError)) {
          console.error("[store] acessos_loja insert:", insertError.message);
        }
      } else if (pedido.status === "pendente") {
        // `user_id` só é reescrito quando temos o id do usuário: caso
        // contrário mantemos o vínculo já existente.
        await (supabaseAdmin as any)
          .from("acessos_loja")
          .update({
            ...(userId ? { user_id: userId } : {}),
            razao_social: razaoSocial,
            nome_contato: nomeContato,
            email,
            telefone,
          })
          .eq("id", pedido.id);
      }

      // 5) Vínculo usuário ↔ CNPJ (base da liberação de preço por CNPJ).
      if (userId) {
        const { error: linkError } = await (supabaseAdmin as any)
          .from("acessos_loja_cnpj_links")
          .upsert(
            { empresa_id: data.companyId, cnpj, user_id: userId },
            { onConflict: "empresa_id,cnpj,user_id", ignoreDuplicates: true },
          );
        if (linkError && !isMissingRelation(linkError)) {
          console.error("[store] acessos_loja_cnpj_links insert:", linkError.message);
        }
      }
    }

    if (!vinculoGravado && !motivo) {
      // Não houve prova de posse da conta (o e-mail já existe com outra
      // senha): o pedido NÃO é gravado para não abrir pedidos em nome de
      // terceiros.
      motivo = "conta_existente";
    }

    return {
      ok: true as const,
      status: "pendente" as const,
      contaCriada,
      /** `true` quando o pedido foi de fato gravado no banco. */
      vinculoRegistrado: vinculoGravado,
      /** Motivo pelo qual o pedido não foi gravado (null = gravado). */
      motivo,
      /** `true` quando o navegador ainda precisa autenticar (aba "Já sou cliente"). */
      precisaEntrar: !accessToken,
      accessToken,
      refreshToken,
    };
  });
