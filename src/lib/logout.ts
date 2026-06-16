import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

// Flag global para sinalizar que o usuário está saindo manualmente do CRM.
// O guard de sessão em /app/$slug consulta esta flag para não redirecionar
// para /auth durante o logout — assim o destino final é sempre a home (/).
let loggingOut = false;

export function isLoggingOut() {
  return loggingOut;
}

/**
 * Fluxo centralizado de logout do CRM:
 * 1. Marca a flag para neutralizar o guard de sessão.
 * 2. Mostra toast de confirmação.
 * 3. Faz signOut no Supabase.
 * 4. Redireciona para a página inicial (/) com um hard redirect,
 *    garantindo estado limpo e ignorando qualquer guard.
 */
export async function performLogout() {
  if (loggingOut) return;
  loggingOut = true;
  toast.success("Você saiu do CRM. Até logo!");
  try {
    await supabase.auth.signOut();
  } catch {
    // ignora — vamos redirecionar de qualquer forma
  }
  // pequena pausa para o toast aparecer antes do redirect
  setTimeout(() => {
    window.location.replace("/");
  }, 350);
}
