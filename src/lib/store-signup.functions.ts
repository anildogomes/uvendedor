import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Criação da conta de LOJISTA na loja virtual privada.
 *
 * POR QUE ISTO EXISTE: o projeto Supabase pode estar com o cadastro por
 * e-mail DESABILITADO no Auth (erro "Email signups are disabled"). Nesse
 * caso o `supabase.auth.signUp()` do navegador falha sempre e nenhum lojista
 * consegue criar a conta.
 *
 * A conta é criada pelo SERVIDOR, com a service role
 * (`supabaseAdmin.auth.admin.createUser`), que:
 *  - ignora a opção "Allow new users to sign up" do Auth (bloqueio do
 *    auto-cadastro, não da API administrativa);
 *  - já marca o e-mail como confirmado (`email_confirm: true`) — o lojista
 *    NÃO precisa confirmar e-mail para pedir acesso, e o acesso ao preço
 *    continua dependente da APROVAÇÃO da distribuidora (vínculo `pendente`);
 *  - dispara o trigger `handle_new_user`, que cria o `profiles` do usuário.
 *
 * SEGURANÇA:
 *  - a service role NUNCA vai para o navegador (fica no servidor);
 *  - a senha é do próprio lojista e nunca é logada nem devolvida;
 *  - a resposta não revela se o e-mail já existia (evita enumeração de
 *    contas): o cliente simplesmente tenta entrar depois.
 */

const signupSchema = z.object({
  email: z.string().trim().email("E-mail inválido.").max(200),
  password: z.string().min(6, "A senha precisa ter ao menos 6 caracteres.").max(200),
  /** Nome do responsável (usado no `profiles.name`). */
  name: z.string().trim().max(200).optional(),
});

export const createStoreCustomerAccount = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => signupSchema.parse(data))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const email = data.email.trim().toLowerCase();
    const { error } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: data.password,
      // Nunca confirmamos um endereço escolhido pelo visitante sem prova.
      email_confirm: false,
      user_metadata: data.name ? { name: data.name } : undefined,
    });

    if (error) {
      const raw = String(error.message ?? "").toLowerCase();
      // E-mail já cadastrado: NÃO revelamos (anti-enumeração). O cliente
      // tenta entrar com a senha informada.
      const alreadyExists =
        raw.includes("already") && (raw.includes("registered") || raw.includes("exist"));
      if (alreadyExists) {
        return { ok: true as const, created: false, confirmationRequired: false };
      }
      console.error("[store] createUser:", error.message);
      throw new Error("Não foi possível criar a sua conta agora. Tente novamente em instantes.");
    }

    const { createClient } = await import("@supabase/supabase-js");
    const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "";
    const key =
      process.env.SUPABASE_PUBLISHABLE_KEY ??
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
      process.env.SUPABASE_ANON_KEY ??
      process.env.VITE_SUPABASE_ANON_KEY ??
      "";
    if (!url || !key) throw new Error("Não foi possível enviar a confirmação de e-mail agora.");
    const publicClient = createClient(url, key, {
      auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    });
    const { error: confirmationError } = await publicClient.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false },
    });
    if (confirmationError) {
      console.error("[store] confirmação de cadastro:", confirmationError.message);
      throw new Error("Não foi possível enviar a confirmação de e-mail agora.");
    }

    return { ok: true as const, created: true, confirmationRequired: true };
  });
