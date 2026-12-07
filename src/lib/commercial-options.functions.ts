import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getCompanyLegalDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value: unknown) => z.object({ companyId: z.string().uuid() }).parse(value))
  .handler(async ({ data, context }) => {
    const { requireCompanyOwner } = await import("@/lib/commercial-access.server");
    await requireCompanyOwner(context.supabase, context.userId, data.companyId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: details, error } = await supabaseAdmin.from("companies")
      .select("tax_id,legal_name").eq("id", data.companyId).maybeSingle();
    if (error || !details) throw new Error("Não foi possível carregar os dados fiscais.");
    return details;
  });