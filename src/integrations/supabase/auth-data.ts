import { supabase } from "@/integrations/supabase/client";
import type { AppProfile, Membership } from "@/hooks/use-auth";

export interface AuthDataResult {
  profile: AppProfile | null;
  memberships: Membership[];
  profileError: Error | null;
  membershipsError: Error | null;
}

/**
 * Centraliza a leitura dos dados associados à sessão autenticada.
 *
 * A função não altera estado React e pode ser reutilizada por hooks e fluxos
 * que precisam recarregar o contexto do usuário sem duplicar queries.
 */
export async function loadAuthData(userId: string): Promise<AuthDataResult> {
  const [profileResult, membershipsResult] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, name, email, role, company_id, avatar_url")
      .eq("id", userId)
      .maybeSingle(),
    supabase
      .from("memberships")
      .select("id, user_id, company_id, role, status, company:companies(id, name, slug, access_blocked)")
      .eq("user_id", userId)
      .eq("status", "ACTIVE"),
  ]);

  return {
    profile: (profileResult.data as AppProfile | null) ?? null,
    memberships: (membershipsResult.data as unknown as Membership[]) ?? [],
    profileError: profileResult.error,
    membershipsError: membershipsResult.error,
  };
}
