import { createLovableAuth } from "@lovable.dev/cloud-auth-js";
import { supabase } from "@/integrations/supabase/client";

/**
 * Broker de OAuth da Lovable.
 *
 * Usa o fluxo `web_message` (iframe-safe) na preview do editor e redirect
 * full-page fora dela, evitando o erro 403 que ocorria quando a URL da
 * preview não estava na allowlist de Redirect URLs do Supabase.
 */
export const lovable = { auth: createLovableAuth() };

const TARGET_KEY = "oauth_redirect_target";

/** Lê e remove o destino salvo antes do redirect de OAuth. */
export function consumeOAuthRedirectTarget(): string | null {
  try {
    const target = sessionStorage.getItem(TARGET_KEY);
    if (target) sessionStorage.removeItem(TARGET_KEY);
    return target;
  } catch {
    return null;
  }
}

/**
 * Inicia o login com Google via broker da Lovable.
 *
 * - `target` deve ser um path interno seguro (ex.: "/dashboard"); é salvo em
 *   sessionStorage porque, no fluxo full-page, a página navega para o Google
 *   e retorna para a origem sem contexto.
 * - Se o broker retornar tokens (fluxo web_message na preview), a sessão é
 *   aplicada via `supabase.auth.setSession` e o redirecionamento fica a
 *   cargo do efeito de sessão da página chamadora.
 * - Se `redirected` for true, a página já está navegando para o Google.
 */
export async function signInWithGoogle(target: string): Promise<void> {
  try {
    sessionStorage.setItem(TARGET_KEY, target);
  } catch {
    // sessionStorage indisponível: segue sem preservar o destino.
  }

  const { tokens, error, redirected } = await lovable.auth.signInWithOAuth("google", {
    redirect_uri: window.location.origin,
  });

  if (error) {
    try {
      sessionStorage.removeItem(TARGET_KEY);
    } catch {
      // ignora
    }
    throw error;
  }

  if (redirected) return;

  if (tokens) {
    const { error: sessionError } = await supabase.auth.setSession(tokens);
    if (sessionError) {
      try {
        sessionStorage.removeItem(TARGET_KEY);
      } catch {
        // ignora
      }
      throw sessionError;
    }
  }
}
