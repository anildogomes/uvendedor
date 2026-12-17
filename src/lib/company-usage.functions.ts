import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Visão por distribuidora — exclusivo do administrador do SaaS.
 *
 * Somente leitura. Agrega no banco (função admin_company_overview) o retrato
 * de cada empresa: usuários, lojistas, produtos com/sem miniatura, espaço no
 * Storage, banco estimado e egress dos últimos 30 dias.
 */

type AuthCtx = {
  supabase: { rpc: (fn: "has_role", args: { _user_id: string; _role: "admin" }) => PromiseLike<{ data: unknown }> };
  userId: string;
};

async function assertAdmin(context: unknown) {
  const ctx = context as AuthCtx;
  const { data } = await ctx.supabase.rpc("has_role", { _user_id: ctx.userId, _role: "admin" });
  if (!data) throw new Error("Apenas o administrador do sistema pode ver os dados das distribuidoras.");
}

export interface CompanyUsageRow {
  companyId: string;
  name: string;
  slug: string;
  plan: string;
  accessBlocked: boolean;
  createdAt: string | null;
  usersCount: number;
  activeUsersCount: number;
  lojistasCount: number;
  productsTotal: number;
  productsWithImage: number;
  productsWithoutThumbnail: number;
  storageBytes: number;
  storageFiles: number;
  snapshotsBytes: number;
  databaseBytesEstimated: number;
  trafficDays: number;
  browserEgressBytes30d: number;
  serverEgressBytes30d: number;
  imageViews30d: number;
  lastUsageDate: string | null;
  lastCollectedAt: string | null;
}

export interface CompanyUsageResult {
  companies: CompanyUsageRow[];
  generatedAt: string;
}

type RawRow = {
  company_id: string;
  name: string;
  slug: string;
  plan: string | null;
  access_blocked: boolean | null;
  created_at: string | null;
  users_count: number | string | null;
  active_users_count: number | string | null;
  lojistas_count: number | string | null;
  products_total: number | string | null;
  products_with_image: number | string | null;
  products_without_thumbnail: number | string | null;
  storage_bytes: number | string | null;
  storage_files: number | string | null;
  snapshots_bytes: number | string | null;
  database_bytes_estimated: number | string | null;
  traffic_days: number | string | null;
  browser_egress_bytes_30d: number | string | null;
  server_egress_bytes_30d: number | string | null;
  image_views_30d: number | string | null;
  last_usage_date: string | null;
  last_collected_at: string | null;
};

const num = (v: number | string | null | undefined): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export const getCompanyUsage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CompanyUsageResult> => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Função criada em supabase/migrations/20261220000000_admin_company_overview.sql
    const { data, error } = await (supabaseAdmin as unknown as {
      rpc: (fn: string) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
    }).rpc("admin_company_overview");
    if (error) throw new Error(error.message);

    const rows = (data ?? []) as RawRow[];
    const companies: CompanyUsageRow[] = rows.map((r) => ({
      companyId: r.company_id,
      name: r.name,
      slug: r.slug,
      plan: r.plan ?? "free",
      accessBlocked: Boolean(r.access_blocked),
      createdAt: r.created_at,
      usersCount: num(r.users_count),
      activeUsersCount: num(r.active_users_count),
      lojistasCount: num(r.lojistas_count),
      productsTotal: num(r.products_total),
      productsWithImage: num(r.products_with_image),
      productsWithoutThumbnail: num(r.products_without_thumbnail),
      storageBytes: num(r.storage_bytes),
      storageFiles: num(r.storage_files),
      snapshotsBytes: num(r.snapshots_bytes),
      databaseBytesEstimated: num(r.database_bytes_estimated),
      trafficDays: num(r.traffic_days),
      browserEgressBytes30d: num(r.browser_egress_bytes_30d),
      serverEgressBytes30d: num(r.server_egress_bytes_30d),
      imageViews30d: num(r.image_views_30d),
      lastUsageDate: r.last_usage_date,
      lastCollectedAt: r.last_collected_at,
    }));

    return { companies, generatedAt: new Date().toISOString() };
  });
