import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export async function requireCompanyAccess(supabase: SupabaseClient<Database>, userId: string, companyId: string) {
  const { data, error } = await supabase.from("memberships")
    .select("id,role,is_manager").eq("company_id", companyId)
    .eq("user_id", userId).eq("status", "ACTIVE").maybeSingle();
  if (error || !data) throw new Error("Sem acesso a esta empresa.");
  return { membership: data };
}

export async function requireCompanyOwner(supabase: SupabaseClient<Database>, userId: string, companyId: string) {
  const access = await requireCompanyAccess(supabase, userId, companyId);
  if (access.membership.role !== "OWNER") throw new Error("Apenas o proprietário pode acessar estes dados.");
  return access;
}