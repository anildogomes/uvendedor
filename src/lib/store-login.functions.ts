import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  rateLimit,
  requestClientIp,
  resetRateLimit,
} from "@/lib/rate-limit.server";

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

const soDigitos = (valor: string) => String(valor ?? "").replace(/\D/g, "");

/**
 * Localiza o cliente AUTORIZADO dentro da distribuidora da loja.
 *
 * Usa a RPC `store_customer_login_check` (que já valida o vinculo e a
 * senha). Se a RPC nao estiver disponivel no banco (ou falhar), faz a
 * mesma conferencia em etapas:
 *   1) encontra o vinculo aprovado (aba "Lojistas" do CRM ou fila
 *      `acessos_loja`) dentro DA DISTRIBUIDORA da loja;
 *   2) confere a senha no hash guardado no Auth.
 */
async function localizarClienteAprovado(
  companyId: string,
  identifier: string,
  password: string,
): Promise<{
  userId: string;
  email: string;
  passwordOk: boolean;
  hasPassword: boolean;
} | null> {
  const ident = identifier.trim().toLowerCase();
  const digitos = soDigitos(ident);

  // 1) RPC principal (dados + senha em uma chamada).
  const { data: rows, error: rpcError } = await (supabaseAdmin as any).rpc(
    "store_customer_login_check",
    { p_company_id: companyId, p_identifier: identifier, p_password: password },
  );
  if (!rpcError) {
    const row = Array.isArray(rows) ? rows[0] : null;
    if (row?.user_id) {
      return {
        userId: String(row.user_id),
        email: String(row.customer_email ?? "").trim().toLowerCase(),
        passwordOk: row.password_ok !== false,
        hasPassword: row.has_password !== false,
      };
    }
    // A RPC respondeu que nao ha cliente autorizado: nao ha fallback a fazer.
    return null;
  }
  console.warn(
    "[store] login: store_customer_login_check indisponivel:",
    rpcError.message,
  );

  // 2) Fallback: vinculo aprovado dentro da distribuidora.
  let userId: string | null = null;
  let email = "";

  const { data: vinculos } = await (supabaseAdmin as any)
    .from("distribuidor_lojistas")
    .select("usuario_id, usuario_email, cnpj, status")
    .eq("distribuidor_id", companyId)
    .eq("status", "aprovado")
    .limit(50);
  for (const vinculo of Array.isArray(vinculos) ? vinculos : []) {
    const doc = soDigitos(String(vinculo?.cnpj ?? ""));
    const mail = String(vinculo?.usuario_email ?? "").trim().toLowerCase();
    const bate =
      (digitos !== "" && doc !== "" && doc === digitos) ||
      (ident !== "" && mail !== "" && mail === ident);
    if (!bate) continue;
    userId = vinculo?.usuario_id ? String(vinculo.usuario_id) : null;
    email = mail;
    break;
  }

  if (!userId) {
    const { data: acessos } = await (supabaseAdmin as any)
      .from("acessos_loja")
      .select("user_id, email, cnpj, status")
      .eq("empresa_id", companyId)
      .eq("status", "aprovado")
      .limit(50);
    for (const acesso of Array.isArray(acessos) ? acessos : []) {
      const doc = soDigitos(String(acesso?.cnpj ?? ""));
      const mail = String(acesso?.email ?? "").trim().toLowerCase();
      const bate =
        (digitos !== "" && doc !== "" && doc === digitos) ||
        (ident !== "" && mail !== "" && mail === ident);
      if (!bate) continue;
      userId = acesso?.user_id ? String(acesso.user_id) : null;
      email = mail;
      break;
    }
  }

  if (!userId) return null;

  // 3) E-mail da conta (necessario para emitir a sessao).
  if (!email) {
    try {
      const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(userId);
      email = String(authUser?.user?.email ?? "").trim().toLowerCase();
    } catch (e) {
      console.error("[store] login: getUserById:", e);
    }
  }

  // 4) Conference da senha no hash do Auth.
  let passwordOk = false;
  if (email) {
    const { data: conferido, error: checkError } = await (supabaseAdmin as any).rpc(
      "store_customer_password_check",
      { p_email: email, p_password: password },
    );
    if (!checkError && conferido) passwordOk = true;
  }
  if (!passwordOk) {
    // Ultimo recurso: a senha pode ter sido trocada depois do cadastro;
    // tenta o login direto no Auth (funciona quando o provider esta ativo).
    const client = anonClient();
    const { data: sessao } = await client.auth.signInWithPassword({
      email,
      password,
    });
    if (sessao?.session) {
      return { userId, email, passwordOk: true, hasPassword: true };
    }
  }

  return { userId, email, passwordOk, hasPassword: true };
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
      return fail(
        "Informe o seu e-mail (ou o CNPJ já cadastrado) para entrar.",
      );
    }
    if (!password) {
      return fail("Informe a sua senha para entrar.");
    }

    // 0) Proteção contra força bruta: limita tentativas por conta e por IP.
    const chaveConta = `store-login:${companyId}:${identifier.toLowerCase()}`;
    const ip = await requestClientIp();
    const limiteConta = rateLimit(chaveConta, {
      limit: 5,
      windowMs: 10 * 60_000,
      blockMs: 15 * 60_000,
    });
    const limiteIp = rateLimit(`store-login-ip:${ip}`, {
      limit: 50,
      windowMs: 10 * 60_000,
      blockMs: 10 * 60_000,
    });
    if (!limiteConta.ok || !limiteIp.ok) {
      const espera = Math.max(limiteConta.retryAfterMs ?? 0, limiteIp.retryAfterMs ?? 0);
      const minutos = Math.max(1, Math.ceil(espera / 60_000));
      return fail(
        `Muitas tentativas de acesso. Aguarde ${minutos} minuto(s) e tente novamente.`,
      );
    }

    // 1) Confere cliente + vinculo aprovado + senha, no escopo da loja.
    let cliente: {
      userId: string;
      email: string;
      passwordOk: boolean;
      hasPassword: boolean;
    } | null = null;
    try {
      cliente = await localizarClienteAprovado(companyId, identifier, password);
    } catch (e) {
      console.error("[store] login: consulta do cliente:", e);
      return fail(
        "Não foi possível confirmar seu acesso agora. Tente novamente em instantes ou fale com a distribuidora.",
      );
    }

    if (!cliente) {
      const pareceDocumento = soDigitos(identifier).length >= 11;
      return fail(
        pareceDocumento
          ? "Não encontramos um cliente autorizado com este CNPJ/CPF nesta loja. Se o acesso já foi aprovado no CRM, confira o número digitado ou fale com a distribuidora."
          : "Não encontramos um cliente autorizado com esses dados nesta loja. Confira o e-mail ou o CNPJ cadastrado.",
      );
    }
    if (!cliente.passwordOk) {
      if (cliente.hasPassword === false) {
        return fail(
          "Este acesso ainda não tem senha definida. Use 'Ativar acesso' para criar sua senha.",
        );
      }
      return fail("Senha incorreta. Confira a senha e tente novamente.");
    }

    const email = cliente.email;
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

    // Login bem-sucedido: zera a contagem de tentativas daquela conta.
    resetRateLimit(chaveConta);

    return {
      ok: true,
      mensagem: "Acesso liberado. Bem-vindo à loja virtual!",
      message: "Acesso liberado. Bem-vindo à loja virtual!",
      email,
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
    };
  });
