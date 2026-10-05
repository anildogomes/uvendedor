import { supabase } from "@/integrations/supabase/client";

/**
 * Broker de OAuth da Lovable.
 *
 * Usa o fluxo `web_message` (iframe-safe) na preview do editor e redirect
 * full-page fora dela, evitando o erro 403 que ocorria quando a URL da
 * preview não estava na allowlist de Redirect URLs do Supabase.
 */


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

/** Detecta se o app está rodando dentro de um iframe (preview do editor). */
function isInsideIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function saveTarget(target: string): void {
  try {
    sessionStorage.setItem(TARGET_KEY, target);
  } catch {
    // sessionStorage indisponível: segue sem preservar o destino.
  }
}

function clearTarget(): void {
  try {
    sessionStorage.removeItem(TARGET_KEY);
  } catch {
    // ignora
  }
}

/**
 * Inicia o login com Google.
 *
 * Dentro da preview do Lovable (iframe), o Google recusa abrir em frames
 * (ERR_BLOCKED_BY_RESPONSE / X-Frame-Options). Nesse caso, geramos a URL de
 * OAuth do Supabase sem redirect automático e a abrimos em uma NOVA ABA,
 * onde o fluxo completa fora do iframe e retorna para a origem do app.
 *
 * Fora de iframe, usa redirect full-page normal do Supabase.
 *
 * - `target` deve ser um path interno seguro (ex.: "/dashboard"); é salvo em
 *   sessionStorage porque o fluxo full-page navega para o Google e retorna
 *   sem contexto.
 * - Se o broker retornar tokens (fluxo web_message), a sessão é aplicada via
 *   `supabase.auth.setSession` e o redirecionamento fica a cargo do efeito
 *   de sessão da página chamadora.
 */
export async function signInWithGoogle(target: string): Promise<void> {
  saveTarget(target);

  // Sempre exigir a tela de seleção de conta do Google: sem `prompt=select_account`
  // o Google reutiliza a sessão anterior e entra direto, sem chance de trocar de conta.
  const queryParams = { prompt: "select_account" };

  if (isInsideIframe()) {
    const redirectTo = `${window.location.origin}${target}`;
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo, skipBrowserRedirect: true, queryParams },
    });

    if (error || !data?.url) {
      clearTarget();
      throw error ?? new Error("Não foi possível gerar a URL de login do Google.");
    }

    const popup = window.open(data.url, "_blank", "noopener,noreferrer");
    if (!popup) {
      // Popup bloqueado: último recurso é navegar a própria aba.
      window.location.href = data.url;
    }
    return;
  }

  // Site publicado / domínio próprio: redirect full-page direto pelo Supabase.
  // O broker da Lovable (/~oauth/callback) só funciona com o Google gerenciado
  // pelo Lovable Cloud; este projeto usa Supabase próprio, cujo cliente Google
  // só reconhece o callback do Supabase (redirect_uri_mismatch no broker).
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${window.location.origin}${target}`, queryParams },
  });

  if (error) {
    clearTarget();
    throw error;
  }
}
