import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const deleteMyAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Apaga dados do app vinculados ao usuário (em ordem segura).
    // As empresas do usuário (owner) e suas dependências caem em cascata via FKs
    // quando o profile é removido, mas garantimos limpeza explícita aqui.
    // Empresas onde o usuário é OWNER (via memberships).
    const { data: ownerMemberships } = await supabaseAdmin
      .from("memberships")
      .select("company_id")
      .eq("user_id", userId)
      .eq("role", "OWNER")
      .eq("status", "ACTIVE")
      .eq("is_manager", false);
    const ownedIds = (ownerMemberships ?? []).map((m) => m.company_id);

    // Só apaga a empresa quando o usuário é o único proprietário ativo dela.
    // Gerentes, convites pendentes e empresas com outro proprietário ficam intactos.
    let companyIds: string[] = [];
    if (ownedIds.length) {
      const { data: otherOwners, error: otherError } = await supabaseAdmin
        .from("memberships")
        .select("company_id")
        .in("company_id", ownedIds)
        .eq("role", "OWNER")
        .eq("status", "ACTIVE")
        .eq("is_manager", false)
        .neq("user_id", userId);
      if (otherError) throw new Error("Não foi possível verificar as empresas da conta.");
      const shared = new Set((otherOwners ?? []).map((m) => m.company_id));
      companyIds = ownedIds.filter((id) => !shared.has(id));
    }

    if (companyIds.length) {
      // Tabelas que referenciam company_id
      const tables = [
        "customers", "products", "product_conversions", "product_demands",
        "price_lists", "quote_items", "quotes", "goals", "sales_metrics",
        "invites", "memberships",
      ] as const;
      for (const t of tables) {
        await supabaseAdmin.from(t).delete().in("company_id", companyIds);
      }
      await supabaseAdmin.from("companies").delete().in("id", companyIds);
    }

    // Remove vínculos do usuário em empresas de terceiros
    await supabaseAdmin.from("memberships").delete().eq("user_id", userId);
    await supabaseAdmin.from("profiles").delete().eq("id", userId);

    // Por fim, remove o usuário do Auth (irreversível)
    const { error } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (error) throw new Error(error.message);

    return { ok: true };
  });
