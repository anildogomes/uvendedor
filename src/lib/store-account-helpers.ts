/**
 * HELPERS DE SERVIDOR PARA A CONTA DO LOJISTA (loja virtual privada).
 *
 * Este módulo NÃO importa o cliente do Supabase (para poder ser usado
 * dentro de server functions sem vazar a service role para o navegador).
 *
 * POR QUE EXISTE: o projeto Supabase pode estar com:
 *  - auto-cadastro por e-mail DESABILITADO no Auth; e/ou
 *  - `smtp_host` vazio (nenhum e-mail de confirmação é enviado).
 *
 * Nesses casos o fluxo "criar conta" do navegador nunca devolve sessão e o
 * lojista fica preso na tela "confirme o seu e-mail" — sem NENHUM pedido de
 * acesso gravado. As funções abaixo garatem a conta no servidor
 * (`email_confirm: true`), autenticam e devolvem a sessão pronta.
 */

/** Remove tudo que não for dígito. */
export const onlyDigits = (value: string): string => value.replace(/\D/g, "");

/** CNPJ válido (14 dígitos + dígitos verificadores). */
export function isValidCnpjDigits(cnpj: string): boolean {
  const digits = onlyDigits(cnpj);
  if (digits.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(digits)) return false;

  const calc = (base: string, weights: number[]) => {
    let sum = 0;
    for (let i = 0; i < base.length; i += 1) sum += Number(base[i]) * weights[i];
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };

  const d1 = calc(digits.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calc(digits.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return Number(digits[12]) === d1 && Number(digits[13]) === d2;
}

/** Procura o id de um usuário do Auth pelo e-mail (service role). */
export async function findAuthUserIdByEmail(
  supabaseAdmin: any,
  email: string,
): Promise<string | null> {
  for (let page = 1; page <= 5; page += 1) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) break;
    const users = (data?.users ?? []) as any[];
    const found = users.find(
      (user) => String(user?.email ?? "").toLowerCase() === email,
    );
    if (found?.id) return found.id;
    if (users.length < 200) break;
  }
  return null;
}

export type EnsureAccountResult =
  | {
      ok: true;
      userId: string;
      /** `true` quando a conta foi criada agora. */
      contaCriada: boolean;
      accessToken: string | null;
      refreshToken: string | null;
    }
  | { ok: false; mensagem: string };

/**
 * Garante a conta do lojista e devolve a sessão.
 *
 *  - conta nova: criada já com o e-mail CONFIRMADO (`email_confirm: true`);
 *  - conta existente: a senha informada precisa ser a CORRETA (a senha
 *    nunca é alterada — evita sequestro de conta por e-mail);
 *  - conta existente e ainda não confirmada (sem SMTP no projeto): o
 *    e-mail é confirmado no servidor e o login é refeito.
 */
export async function ensureAccountAndSession(
  supabaseAdmin: any,
  input: { email: string; password: string; name?: string | null },
): Promise<EnsureAccountResult> {
  const email = input.email.trim().toLowerCase();
  const password = input.password;

  let userId: string | null = null;
  let contaCriada = false;

  const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: input.name ? { name: input.name } : undefined,
  });

  if (created?.user) {
    contaCriada = true;
    userId = created.user.id;
  } else if (createError) {
    const raw = String(createError.message ?? "").toLowerCase();
    const alreadyExists =
      (raw.includes("already") || raw.includes("registered") || raw.includes("exist")) &&
      !raw.includes("password");
    if (!alreadyExists) {
      console.error("[store] createUser:", createError.message);
      return {
        ok: false,
        mensagem: "Não foi possível criar a sua conta agora. Tente novamente em instantes.",
      };
    }
    userId = await findAuthUserIdByEmail(supabaseAdmin, email);
  }

  // Autentica no servidor (devolve a sessão pronta para o navegador).
  const first = await supabaseAdmin.auth.signInWithPassword({ email, password });
  if (!first.error && first.data?.session) {
    return {
      ok: true,
      userId: first.data.session.user.id,
      contaCriada,
      accessToken: first.data.session.access_token ?? null,
      refreshToken: first.data.session.refresh_token ?? null,
    };
  }

  // Conta existente e NUNCA confirmada (o projeto não envia e-mail de
  // confirmação): confirma no servidor e tenta o login de novo.
  const rawError = String(first.error?.message ?? "").toLowerCase();
  if (!contaCriada && userId && rawError.includes("email not confirmed")) {
    try {
      await supabaseAdmin.auth.admin.updateUserById(userId, { email_confirm: true });
    } catch (e) {
      console.error("[store] updateUserById:", e);
    }
    const second = await supabaseAdmin.auth.signInWithPassword({ email, password });
    if (!second.error && second.data?.session) {
      return {
        ok: true,
        userId: second.data.session.user.id,
        contaCriada: false,
        accessToken: second.data.session.access_token ?? null,
        refreshToken: second.data.session.refresh_token ?? null,
      };
    }
  }

  if (!contaCriada) {
    return {
      ok: false,
      mensagem:
        "Já existe uma conta com este e-mail. Entre na aba “Já sou cliente” com a sua senha e depois solicite o acesso a esta loja.",
    };
  }

  return {
    ok: false,
    mensagem:
      "A sua conta foi criada, mas não foi possível entrar agora. Tente entrar na aba “Já sou cliente”.",
  };
}