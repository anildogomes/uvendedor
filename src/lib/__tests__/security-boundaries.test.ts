import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireCompanyOwner } from "@/lib/commercial-access.server";
import { safeDatabaseMessage } from "@/lib/quote-security";

function membershipClient(member: { id: string; role: string; is_manager: boolean } | null) {
  const filters = vi.fn();
  const query = {
    select: () => query,
    eq: (column: string, value: string) => { filters(column, value); return query; },
    maybeSingle: async () => ({ data: member, error: null }),
  };
  const client = { from: () => query } as unknown as SupabaseClient<Database>;
  return { client, filters };
}

describe("protected tax identity and backup authorization", () => {
  it("requires the active owner membership for the exact user and company", async () => {
    const { client, filters } = membershipClient({ id: "membership", role: "OWNER", is_manager: false });
    const access = await requireCompanyOwner(client, "owner-user", "owner-company");
    expect(access.membership.role).toBe("OWNER");
    expect(filters).toHaveBeenCalledWith("user_id", "owner-user");
    expect(filters).toHaveBeenCalledWith("company_id", "owner-company");
    expect(filters).toHaveBeenCalledWith("status", "ACTIVE");
  });

  it("denies a revoked membership even if the caller was previously owner", async () => {
    const { client } = membershipClient(null);
    await expect(requireCompanyOwner(client, "revoked-user", "company")).rejects.toThrow();
  });

  it.each([false, true])("does not give owner-only backup download access to manager=%s", async (isManager) => {
    const { client } = membershipClient({ id: "membership", role: "SELLER", is_manager: isManager });
    await expect(requireCompanyOwner(client, "staff-user", "company")).rejects.toThrow();
  });
});

describe("database error disclosure", () => {
  it("does not expose a duplicate constraint through the public logo error", () => {
    const error = { code: "23505", message: 'duplicate key violates "brand_logos_company_id_brand_name_key"' };
    const result = safeDatabaseMessage(error, "Unable to save");
    expect(result).not.toContain("brand_logos_company_id_brand_name_key");
    expect(result).not.toContain("duplicate key");
  });

  it("does not expose foreign key metadata through a generic fallback", () => {
    const error = { code: "23503", message: 'violates "quotes_customer_id_fkey"' };
    const result = safeDatabaseMessage(error, "Unable to save");
    expect(result).not.toContain("quotes_customer_id_fkey");
    expect(result).not.toContain("violates");
  });
});