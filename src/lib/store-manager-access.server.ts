import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

/**
 * Autoriza a gestão de lojistas com o cliente do próprio chamador (RLS).
 * Nenhum identificador de usuário ou empresa do corpo da requisição é usado
 * como prova de identidade: o usuário vem do middleware autenticado.
 */
export async function requireStoreManager(
  supabase: SupabaseClient<Database>,
  userId: string,
  companyId: string,
): Promise<void> {
  const { data: platformAdmin, error: adminError } = await supabase.rpc("has_role", {
    _user_id: userId,
    _role: "admin",
  });
  if (adminError) throw new Error("Não foi possível verificar seu acesso.");
  if (platformAdmin) return;

  const { data: membership, error: membershipError } = await supabase
    .from("memberships")
    .select("id, role, is_manager")
    .eq("user_id", userId)
    .eq("company_id", companyId)
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (membershipError) throw new Error("Não foi possível verificar seu acesso.");
  if (!membership) throw new Error("Acesso negado.");

  if (membership.role === "OWNER" || membership.is_manager) return;

  const { data: permissions, error: permissionError } = await supabase
    .from("member_permissions")
    .select("permission_key, allowed")
    .eq("membership_id", membership.id)
    .in("permission_key", ["customize_storefront", "manage_access_requests"]);
  if (permissionError) throw new Error("Não foi possível verificar sua permissão.");
  if (!permissions?.some((permission) => permission.allowed)) {
    throw new Error("Você não tem permissão para gerenciar os acessos desta loja.");
  }
}
