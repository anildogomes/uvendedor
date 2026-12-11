import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Entrega o SQL da migration do modo de acesso da loja virtual para quem pode
 * decidir esse modo (dono da distribuidora, administrador da plataforma ou
 * membro ATIVO com `customize_storefront` / `manage_access_requests`).
 *
 * Motivo: a coluna `companies.store_access_mode` e as políticas de RLS do
 * catálogo só existem no banco depois que a migration é aplicada, e o app
 * não tem (e não deve ter) permissão para executar DDL. Esta função apenas
 * devolve o TEXTO do script pronto para colar no SQL Editor do Supabase —
 * nada é executado aqui, nenhuma permissão é concedida e nenhuma tabela é
 * duplicada.
 */

type AuthCtx = { supabase: import("@supabase/supabase-js").SupabaseClient; userId: string };

/**
 * Mesma regra do banco (`b2b_can_manage_store_access`): OWNER/gerente da
 * empresa ou membro ATIVO com a permissão explícita.
 */
async function requireCanManageStoreAccess(ctx: AuthCtx, companyId: string) {
  const { data, error } = await ctx.supabase
    .from("memberships")
    .select("id, role, is_manager")
    .eq("user_id", ctx.userId)
    .eq("company_id", companyId)
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (error) throw new Error("Não foi possível verificar seu acesso.");
  if (!data) throw new Error("Acesso negado.");

  const isManager = data.role === "OWNER" || Boolean(data.is_manager);
  if (isManager) return;

  const { data: perm, error: permError } = await ctx.supabase
    .from("member_permissions")
    .select("permission_key, allowed")
    .eq("membership_id", data.id)
    .in("permission_key", ["customize_storefront", "manage_access_requests"]);
  if (permError) throw new Error("Não foi possível verificar sua permissão.");
  if (!perm?.some((p) => p.allowed)) {
    throw new Error(
      "Apenas o dono da distribuidora ou um usuário autorizado pode alterar o acesso da loja virtual.",
    );
  }
}

const setupSchema = z.object({ companyId: z.string().uuid() });

export const getStoreAccessModeSetupSql = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => setupSchema.parse(d))
  .handler(async ({ data, context }) => {
    await requireCanManageStoreAccess(context as unknown as AuthCtx, data.companyId);

    const { STORE_ACCESS_MODE_MIGRATION_SQL } = await import(
      "@/lib/generated/store-access-mode-migration"
    );

    return {
      sql: STORE_ACCESS_MODE_MIGRATION_SQL,
      file: "supabase/migrations/20261208130000_store_access_mode.sql",
    };
  });
