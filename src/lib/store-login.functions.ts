import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

type LoginInput = {
  companyId: string;
  identifier: string;
  password: string;
};

type LoginResult = {
  ok: boolean;
  /** Mensagem em portugues (chave usada pelo modal). */
  mensagem: string;
  /** Mesma mensagem em ingles, para compatibilidade com chamadas antigas. */
  message: string;
  email?: string;
  accessToken?: string;
  refreshToken?: string;
};

function envUrl(): string {
  return (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.PUBLIC_SUPABASE_URL ||
    ""
  );
}

function envAnonKey(): string {
  return (
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.PUBLIC_SUPABASE_ANON_KEY ||
    ""
  );
}

function anonClient() {
  return createClient(envUrl(), envAnonKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Login da loja virtual privada.
 *
 * Aceita E-MAIL ou CNPJ/CPF do cliente autorizado daquela distribuidora.
 * A senha e conferida direto no hash guardado no Auth (funcao
 * `store_customer_login_check`), sem depender do login por e-mail do
 * navegador — por isso funciona mesmo com o provider de e-mail desligado.
 * A sessao e emitida para o usuario correto, respeitando o escopo da
 * distribuidora da loja.
 */
export const signInStoreCustomer = createServerFn({ method: "POST" })
  .inputValidator((data: LoginInput) => data)
  .handler(async ({ data }): Promise<LoginResult> => {
    const companyId = (data?.companyId || "").trim();
    const identifier = (data?.identifier || "").trim();
    const password = data?.password || "";

    const fail = (mensagem: string): LoginResult => ({
      ok: false,
      mensagem,
      message: mensagem,
    });

    if (!companyId) {
      return fail("Loja não identificada. Recarregue a página e tente novamente.");
    }
    if (!identifier) {
      return fail("Informe o seu e-mail (ou o CNPJ já cadastrado) para entrar.");
    }
    if (!password) {
      return fail("Informe a sua senha para entrar.");
    }

    // 1) Confere cliente + vinculo aprovado + senha, no escopo da loja.
    const { data: rows, error: rpcError } = await (supabaseAdmin as any).rpc(
      "store_customer_login_check",
      { p_company_id: companyId, p_identifier: identifier, p_password: password },
    );

    if (rpcError) {
      console.error("[store] login: store_customer_login_check:", rpcError.message);
      return fail(
        "Não foi possível confirmar seu acesso agora. Tente novamente em instantes ou fale com a distribuidora.",
      );
    }

    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row || !row.user_id) {
      return fail(
        "Não encontramos um cliente autorizado com esses dados nesta loja. Confira o e-mail ou o CNPJ cadastrado.",
      );
    }
    if (row.password_ok === false) {
      return fail("Senha incorreta. Confira a senha e tente novamente.");
    }

    const email = String(row.customer_email ?? "").trim().toLowerCase();
    if (!email) {
      return fail(
        "Não encontramos um e-mail de contato validado para este cadastro. Fale com a distribuidora para regularizar seus dados.",
      );
    }

    const client = anonClient();
    let session: { access_token?: string; refresh_token?: string } | null = null;

    // 2) Emissao da sessao sem depender do provider de e-mail:
    // link de uso unico trocado por sessao.
    try {
      const { data: link, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
        type: "magiclink",
        email,
      });
      if (!linkError && link?.properties?.hashed_token) {
        for (const tipo of ["magiclink", "email"] as const) {
          const { data: otpData, error: otpError } = await client.auth.verifyOtp({
            token_hash: link.properties.hashed_token,
            type: tipo,
          });
          if (!otpError && otpData?.session) {
            session = otpData.session;
            break;
          }
        }
      }
    } catch (e) {
      console.error("[store] login: generateLink:", e);
    }

    // 3) Fallback: senha no Auth (funciona quando o provider esta ativo).
    if (!session) {
      const { data: passData, error: passError } = await client.auth.signInWithPassword({
        email,
        password,
      });
      if (!passError && passData?.session) session = passData.session;
    }

    if (!session?.access_token) {
      return fail(
        "Sua senha está correta, mas não foi possível abrir sua sessão agora. Use o botão Google ou fale com a distribuidora.",
      );
    }

    return {
      ok: true,
      mensagem: "Acesso liberado. Bem-vindo à loja virtual!",
      message: "Acesso liberado. Bem-vindo à loja virtual!",
      email,
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
    };
  });
