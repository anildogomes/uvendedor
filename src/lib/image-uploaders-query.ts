import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { ImageUploadEvent } from "@/lib/image-uploader-stats";

export type ImageUploadPeriod = "today" | "yesterday" | "7d" | "30d";

function range(period: ImageUploadPeriod): { from: Date; to: Date } {
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  if (period === "yesterday") from.setDate(from.getDate() - 1);
  if (period === "7d") from.setDate(from.getDate() - 6);
  if (period === "30d") from.setDate(from.getDate() - 29);
  const to = new Date(from);
  to.setDate(to.getDate() + (period === "7d" ? 7 : period === "30d" ? 30 : 1));
  return { from, to };
}

export function imageUploadersQueryOptions(companyId: string | null, period: ImageUploadPeriod) {
  return queryOptions({
    queryKey: ["image-uploaders", companyId, period],
    enabled: Boolean(companyId),
    staleTime: 0,
    // Poll the membership-checked RPC: audit-log subscriptions exclude sellers.
    // Hidden tabs pause polling and refresh immediately when the user returns.
    refetchInterval: 10_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    refetchOnMount: "always",
    queryFn: async (): Promise<ImageUploadEvent[]> => {
      if (!companyId) return [];
      // Recalculate on every fetch, including when an open dashboard crosses midnight.
      const { from, to } = range(period);
      const events: ImageUploadEvent[] = [];
      const pageSize = 1000;
      // PostgREST caps RPC responses too; a SQL LIMIT alone cannot fetch all rows.
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await supabase.rpc("company_image_uploads", {
          _company: companyId, _from: from.toISOString(), _to: to.toISOString(),
        }).range(offset, offset + pageSize - 1);
        if (error) throw error;
        const rows = data ?? [];
        events.push(...rows);
        if (rows.length < pageSize) return events;
      }
    },
  });
}