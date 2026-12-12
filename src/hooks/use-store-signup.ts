import { useCallback } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { createStoreCustomerAccount } from "@/lib/store-signup.functions";

/**
 * Cadastro do LOJISTA na loja virtual privada.
 *
 * O `supabase.auth.signUp()` do navegador falha quando o projeto Supabase
 * está com o cadastro por e-mail DESABILITADO ("Email signups are
 * disabled"). Nesse caso o cadastro é feito pelo SERVIDOR (service role,
 * `createStoreCustomerAccount`) e a sessão é aberta em seguida com
 * e-mail e senha — assim o fluxo do lojista nunca trava por causa de uma
 * configuração do Auth.
 *
 * A solicitação de acesso ao preço continua dependendo da APROVAÇÃO da
 * distribuidora: criar a conta não libera preço nenhum.
 */

export type StoreSignupResult =
  | { ok: true; /** `true` quando já há sessão ativa (preços podem ser reidratados). */ session: boolean }
  | { ok: false; mensagem: string };

/** O Auth do Supabase está com o auto-cadastro por e-mail desligado? */
function isSignupsDisabled(message: string): boolean {
  const raw = message.toLowerCase();
  return (
    raw.includes("signups are disabled") ||
    raw.includes("signups not allowed") ||
    raw.includes("email signups") ||
    raw.includes("signup is disabled")
  );
}

/** Traduz os erros do Auth para português claro (sem expor mensagem crua). */
export function translateAuthError(message: string): string {
  const raw = message.toLowerCase();
  if (raw.includes("email not confirmed")) {
    return "Confirme o seu e-mail para continuar. Enviamos um link de confirmação.";
  }
  if (raw.includes("already registered") || raw.includes("already been registered")) {
    return "Já existe uma conta com este e-mail. Tente entrar com a sua senha.";
  }
  if (raw.includes("invalid login credentials")) {
    return "E-mail ou senha incorretos. Confira os dados e tente novamente.";
  }
  if (raw.includes("password should be at least")) {
    return "A senha precisa ter ao menos 6 caracteres.";
  }
  if (raw.includes("rate limit") || raw.includes("too many")) {
    return "Muitas tentativas. Aguarde um instante e tente novamente.";
  }
  if (isSignupsDisabled(raw)) {
    return "O cadastro por e-mail está desativado nesta loja. Use o Google ou fale com a distribuidora.";
  }
  return "Não foi possível concluir agora. Tente novamente em instantes.";
}

export function useStoreSignup() {
  const createAccountFn = useServerFn(createStoreCustomerAccount);

  return useCallback(
    async (input: { email: string; password: string; name?: string | null }): Promise<StoreSignupResult> => {
      const email = input.email.trim();
      const password = input.password;

      // 1) Caminho padrão: auto-cadastro público do Supabase.
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { name: input.name?.trim() || undefined } },
      });

      if (!error) {
        // Sem sessão = o Auth exige confirmação de e-mail antes do primeiro acesso.
        return { ok: true, session: Boolean(data.session) };
      }

      // 2) Autocadastro desativado no Auth → cria pelo servidor e entra.
      if (isSignupsDisabled(error.message)) {
        try {
          await createAccountFn({
            data: { email, password, name: input.name?.trim() || undefined },
          });
        } catch (e) {
          const mensagem =
            e instanceof Error && e.message
              ? e.message
              : "Não foi possível criar a sua conta agora. Tente novamente em instantes.";
          return { ok: false, mensagem };
        }

        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) {
          return {
            ok: false,
            mensagem:
              "Sua conta foi criada, mas não foi possível entrar automaticamente. Tente entrar na aba “Já sou cliente”.",
          };
        }
        return { ok: true, session: true };
      }

      return { ok: false, mensagem: translateAuthError(error.message) };
    },
    [createAccountFn],
  );
}
