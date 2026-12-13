import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { PLANS } from "@/lib/subscribers.functions";

/**
 * Gestão das CONTAS dos clientes do SaaS — exclusivo do administrador do
 * sistema (profiles.role = 'admin').
 *
 * Aqui o objeto do administrador é a conta do cliente (usuários do Auth com
 * perfil, vínculo e assinatura), e não a empresa/distribuidora.
 */

export const ACCOUNT_ROLES = ["admin", "owner", "seller"] as const;
export const MEMBERSHIP_ROLES = ["OWNER", "SELLER"] as const;
export const MEMBERSHIP_STATUSES = ["ACTIVE", "INVITED"] as const;

type AuthCtx = {
  supabase: { rpc: (fn: "has_role", args: { _user_id: string; _role: "admin" }) => PromiseLike<{ data: unknown }> };
  userId: string;
};

async function assertAdmin(context: unknown) {
  const ctx = context as AuthCtx;
  const { data } = await ctx.supabase.rpc("has_role", { _user_id: ctx.userId, _role: "admin" });
  if (!data) throw new Error("Apenas o administrador do sistema pode gerenciar contas de clientes.");
}

export interface AccountRow {
  id: string;
  email: string;
  name: string;
  role: string;
  company_id: string | null;
  company_name: string | null;
  company_slug: string | null;
  membership_role: string | null;
  membership_status: string | null;
  membership_company_id: string | null;
  plan: string | null;
  access_blocked: boolean | null;
  created_at: string | null;
  last_sign_in_at: string | null;
  email_confirmed: boolean;
  banned: boolean;
  has_membership: boolean;
}

export interface AdminCompany {
  id: string;
  name: string;
  slug: string;
  plan: string;
  access_blocked: boolean;
}

type AuthUserRaw = {
  id: string;
  email?: string;
  created_at?: string;
  last_sign_in_at?: string | null;
  email_confirmed_at?: string | null;
  banned?: boolean;
  banned_until?: string | null;
};

/** Conta suspensa: flag no perfil (fonte de verdade) ou ban no Auth. */
function isBanned(auth?: AuthUserRaw | null): boolean {
  if (!auth) return false;
  if (auth.banned) return true;
  if (auth.banned_until) {
    const until = new Date(auth.banned_until).getTime();
    return Number.isFinite(until) && until > Date.now();
  }
  return false;
}

/** Lista todas as contas de clientes do SaaS com empresa, vínculo e status. */
export const listClientAccounts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [profilesRes, membershipsRes, companiesRes] = await Promise.all([
      supabaseAdmin.from("profiles").select("id, name, email, role, company_id, created_at, suspended"),
      supabaseAdmin.from("memberships").select("id, user_id, company_id, role, status"),
      supabaseAdmin.from("companies").select("id, name, slug, plan, access_blocked"),
    ]);
    if (profilesRes.error) throw new Error(profilesRes.error.message);
    if (membershipsRes.error) throw new Error(membershipsRes.error.message);
    if (companiesRes.error) throw new Error(companiesRes.error.message);

    const companies = (companiesRes.data ?? []) as AdminCompany[];
    const companyById = new Map(companies.map((c) => [c.id, c]));

    // Usuários do Auth (service role) — traz e-mail confirmado e último acesso.
    const authUsers = new Map<string, AuthUserRaw>();
    for (let page = 1; page <= 10; page += 1) {
      const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
      if (error) throw new Error(error.message);
      const users = (data?.users ?? []) as unknown as AuthUserRaw[];
      users.forEach((u) => authUsers.set(u.id, u));
      if (users.length < 200) break;
    }

    const profiles = profilesRes.data ?? [];
    const memberships = membershipsRes.data ?? [];

    const accounts: AccountRow[] = profiles.map((p) => {
      const auth = authUsers.get(p.id);
      const membership =
        memberships.find((m) => m.user_id === p.id && m.status === "ACTIVE") ??
        memberships.find((m) => m.user_id === p.id);
      const company = p.company_id ? companyById.get(p.company_id) : undefined;
      return {
        id: p.id,
        email: p.email || auth?.email || "",
        name: p.name || auth?.email || "Sem nome",
        role: p.role,
        company_id: p.company_id,
        company_name: company?.name ?? null,
        company_slug: company?.slug ?? null,
        membership_role: membership?.role ?? null,
        membership_status: membership?.status ?? null,
        membership_company_id: membership?.company_id ?? null,
        plan: company?.plan ?? null,
        access_blocked: company?.access_blocked ?? null,
        created_at: p.created_at ?? auth?.created_at ?? null,
        last_sign_in_at: auth?.last_sign_in_at ?? null,
        email_confirmed: Boolean(auth?.email_confirmed_at),
        banned: Boolean(p.suspended) || isBanned(auth),
        has_membership: Boolean(membership),
      };
    });

    // Contas sem profile (usuário do Auth criado fora do app) também entram.
    profiles.forEach(() => undefined);
    for (const [id, auth] of authUsers) {
      if (accounts.some((a) => a.id === id)) continue;
      accounts.push({
        id,
        email: auth.email ?? "",
        name: auth.email ?? "Sem nome",
        role: "seller",
        company_id: null,
        company_name: null,
        company_slug: null,
        membership_role: null,
        membership_status: null,
        membership_company_id: null,
        plan: null,
        access_blocked: null,
        created_at: auth.created_at ?? null,
        last_sign_in_at: auth.last_sign_in_at ?? null,
        email_confirmed: Boolean(auth.email_confirmed_at),
        banned: isBanned(auth),
        has_membership: false,
      });
    }

    accounts.sort((a, b) => {
      const da = a.created_at ? new Date(a.created_at).getTime() : 0;
      const db = b.created_at ? new Date(b.created_at).getTime() : 0;
      return db - da;
    });

    return { accounts, companies };
  });

/** Altera uma conta de cliente: nome, e-mail, papel, vínculo, plano e acesso. */
export const updateClientAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        userId: z.string().uuid(),
        name: z.string().min(2).max(120).optional(),
        email: z.string().email().optional(),
        role: z.enum(ACCOUNT_ROLES).optional(),
        companyId: z.string().uuid().nullable().optional(),
        membershipRole: z.enum(MEMBERSHIP_ROLES).optional(),
        membershipStatus: z.enum(MEMBERSHIP_STATUSES).optional(),
        plan: z.enum(PLANS).optional(),
        accessBlocked: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    if (data.userId === context.userId && data.role && data.role !== "admin") {
      throw new Error("Você não pode remover o próprio acesso de administrador.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("id, name, email, role, company_id")
      .eq("id", data.userId)
      .maybeSingle();
    if (profileError) throw new Error(profileError.message);

    const profilePatch: {
      name?: string;
      email?: string;
      role?: "admin" | "owner" | "seller";
      company_id?: string | null;
    } = {};
    if (data.name !== undefined) profilePatch.name = data.name.trim();
    if (data.email !== undefined) profilePatch.email = data.email.trim().toLowerCase();
    if (data.role !== undefined) profilePatch.role = data.role;
    if (data.companyId !== undefined) profilePatch.company_id = data.companyId;

    if (Object.keys(profilePatch).length) {
      const { error } = await supabaseAdmin.from("profiles").update(profilePatch).eq("id", data.userId);
      if (error) throw new Error(error.message);
    }

    // E-mail no Auth (a conta de login) — mantém o login funcionando.
    if (data.email !== undefined && data.email.trim().toLowerCase() !== profile?.email) {
      const { error } = await supabaseAdmin.auth.admin.updateUserById(data.userId, {
        email: data.email.trim().toLowerCase(),
        email_confirm: true,
      });
      if (error) throw new Error(`Não foi possível alterar o e-mail de acesso: ${error.message}`);
    }

    // Vínculo com a empresa (OWNER/SELLER e status).
    if (data.companyId !== undefined || data.membershipRole !== undefined || data.membershipStatus !== undefined) {
      const { data: memberships } = await supabaseAdmin
        .from("memberships")
        .select("id, company_id, role, status")
        .eq("user_id", data.userId);
      const current = (memberships ?? [])[0];

      if (!current && data.companyId) {
        const { error } = await supabaseAdmin.from("memberships").insert({
          user_id: data.userId,
          company_id: data.companyId,
          role: data.membershipRole ?? "SELLER",
          status: data.membershipStatus ?? "ACTIVE",
        });
        if (error) throw new Error(error.message);
      } else if (current) {
        // Desvincular da empresa: o vínculo é removido.
        if (data.companyId === null) {
          const { error } = await supabaseAdmin.from("memberships").delete().eq("id", current.id);
          if (error) throw new Error(error.message);
        } else {
          const patch: {
            company_id?: string;
            role?: "OWNER" | "SELLER";
            status?: "ACTIVE" | "INVITED";
          } = {};
          if (data.companyId !== undefined) patch.company_id = data.companyId;
          if (data.membershipRole !== undefined) patch.role = data.membershipRole;
          if (data.membershipStatus !== undefined) patch.status = data.membershipStatus;
          const { error } = await supabaseAdmin.from("memberships").update(patch).eq("id", current.id);
          if (error) throw new Error(error.message);
        }
      }
    }

    // Plano e bloqueio de acesso da empresa vinculada.
    const targetCompany =
      data.companyId !== undefined ? data.companyId : (profile?.company_id ?? null);
    if (targetCompany && (data.plan !== undefined || data.accessBlocked !== undefined)) {
      const patch: { plan?: string; access_blocked?: boolean } = {};
      if (data.plan !== undefined) patch.plan = data.plan;
      if (data.accessBlocked !== undefined) patch.access_blocked = data.accessBlocked;
      const { error } = await supabaseAdmin.from("companies").update(patch).eq("id", targetCompany);
      if (error) throw new Error(error.message);
    }

    return { ok: true };
  });

/** Suspende ou reativa o acesso de uma conta de cliente. */
export const setAccountSuspension = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ userId: z.string().uuid(), suspended: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    if (data.userId === context.userId) {
      throw new Error("Você não pode suspender a própria conta.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Fonte de verdade: flag no perfil (lida pelo app para negar o acesso).
    const { error } = await supabaseAdmin
      .from("profiles")
      .update({ suspended: data.suspended })
      .eq("id", data.userId);
    if (error) throw new Error(error.message);

    // Reforço no Auth: ban impede o login da conta.
    try {
      const payload = { ban_duration: data.suspended ? "876000h" : "none" } as never;
      await supabaseAdmin.auth.admin.updateUserById(data.userId, payload);
    } catch (authError) {
      console.error("[setAccountSuspension] ban no Auth:", authError);
    }

    // Reflecte a suspensão também no vínculo, negando o acesso ao CRM.
    if (data.suspended) {
      await supabaseAdmin
        .from("memberships")
        .update({ status: "INVITED" })
        .eq("user_id", data.userId)
        .eq("status", "ACTIVE");
    } else {
      await supabaseAdmin
        .from("memberships")
        .update({ status: "ACTIVE" })
        .eq("user_id", data.userId)
        .eq("status", "INVITED");
    }
    return { ok: true };
  });

/** Exclui definitivamente a conta de um cliente (Auth + dados vinculados). */
export const deleteClientAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ userId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    if (data.userId === context.userId) {
      throw new Error("Você não pode excluir a própria conta.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const id = data.userId;

    // distributor_lojistas.usuario_id não tem FK para auth.users: limpeza manual.
    await (supabaseAdmin as any).from("distribuidor_lojistas").delete().eq("usuario_id", id);
    // Demais referências com CASCADE caem junto ao usuário do Auth.
    await (supabaseAdmin as any).from("acessos_loja_cnpj_links").delete().eq("user_id", id);
    await supabaseAdmin.from("customer_profiles").delete().eq("user_id", id);
    await supabaseAdmin.from("crm_seller_profiles").delete().eq("user_id", id);
    await supabaseAdmin.from("crm_notifications").delete().eq("user_id", id);
    await supabaseAdmin.from("memberships").delete().eq("user_id", id);
    await supabaseAdmin.from("profiles").delete().eq("id", id);

    const { error } = await supabaseAdmin.auth.admin.deleteUser(id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
