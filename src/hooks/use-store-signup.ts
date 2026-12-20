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
  | {
      ok: true;
      /** `true` quando já há sessão ativa (preços podem ser reidratados). */
      session: boolean;
      /**
       * A conta JÁ EXISTIA e o e-mail está confirmado. O pedido de acesso
       * deve ser registrado mesmo assim (o servidor identifica a conta pelo
       * e-mail), então o fluxo continua em vez de abortar.
       */
      contaExistente?: boolean;
      /** Aviso a exibir junto do pedido (ex.: conta já existente). */
      aviso?: string;
    }
  | { ok: false; mensagem: string };

/** O Auth do Supabase está com o auto-cadastro por e-mail desligado? */
export function isSignupsDisabled(message: string): boolean {
  const raw = message.toLowerCase();
  return (
    raw.includes("signups are disabled") ||
    raw.includes("signups not allowed") ||
    raw.includes("email signups") ||
    raw.includes("signup is disabled")
  );
}

/** A conta já existe no Auth (e-mail cadastrado). */
export function isAlreadyRegistered(message: string): boolean {
  const raw = message.toLowerCase();
  return (
    raw.includes("already registered") ||
    raw.includes("already been registered") ||
    raw.includes("user already exists") ||
    raw.includes("already exists")
  );
}

/** Traduz os erros do Auth para português claro (sem expor mensagem crua). */
export function translateAuthError(message: string): string {
  const raw = message.toLowerCase();
  if (raw.includes("email not confirmed")) {
    return "Confirme o seu e-mail para continuar. Enviamos um link de confirmação.";
  }
  if (raw.includes("invalid login credentials") || raw.includes("invalid credentials")) {
    return "E-mail ou senha incorretos. Confira os dados e tente novamente.";
  }
  if (raw.includes("user not found") || raw.includes("no user found")) {
    return "Não encontramos uma conta com este e-mail. Use a aba “Ainda não sou cliente” para solicitar o acesso.";
  }
  if (raw.includes("email logins are disabled") || raw.includes("email login is disabled")) {
    return "Não foi possível entrar com este e-mail. Use o CNPJ/CPF já cadastrado, ative seu acesso ou fale com a distribuidora.";
  }
  if (raw.includes("unable to validate email") || raw.includes("invalid email")) {
    return "E-mail inválido. Confira o endereço digitado.";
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

      // 2) A conta JÁ EXISTE: o cadastro é bloqueado pelo Auth, mas o PEDIDO
      //    DE ACESSO não pode se perder. Tentamos entrar com a senha
      //    informada; se entrar, há sessão e o pedido é gravado com prova
      //    de posse. Se a senha não conferir, devolvemos `contaExistente`
      //    para que o chamadorAINDA registre o pedido (o servidor
      //    identifica a conta pelo e-mail). Antes, esse caminho abortava
      //    com a mensagem "Já existe uma conta com este e-mail..." e o
      //    lojista ficava SEM NENHUM registro na aba "Lojistas" do CRM.
      if (isAlreadyRegistered(error.message)) {
        const { data: sessionData, error: signInError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (!signInError && sessionData?.session) {
          return { ok: true, session: true };
        }
        return {
          ok: true,
          session: false,
          contaExistente: true,
          aviso:
            "Já existe uma conta com este e-mail. Enviamos o seu pedido de acesso para a distribuidora — entre com a sua senha na aba “Já sou cliente” para ver os preços assim que for aprovado.",
        };
      }

      // 3) Autocadastro desativado no Auth → cria pelo servidor e entra.
      if (isSignupsDisabled(error.message)) {
        try {
          const created = await createAccountFn({
            data: { email, password, name: input.name?.trim() || undefined },
          });
          if (created.confirmationRequired) {
            return {
              ok: true,
              session: false,
              aviso: "Sua conta foi criada. Confirme o e-mail recebido antes de entrar e solicitar o acesso.",
            };
          }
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
            ok: true,
            session: false,
            contaExistente: true,
            aviso:
              "Sua conta foi criada. Confirme o e-mail recebido e depois entre na aba “Já sou cliente” para solicitar o acesso.",
          };
        }
        return { ok: true, session: true };
      }

      return { ok: false, mensagem: translateAuthError(error.message) };
    },
    [createAccountFn],
  );
}
