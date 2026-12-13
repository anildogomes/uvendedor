import { queryOptions } from "@tanstack/react-query";
import { fetchImageUploadEvents } from "@/lib/image-uploaders.functions";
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
    // Poll the membership-checked server function: audit-log subscriptions exclude sellers.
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
      // A regra "conta apenas a primeira imagem de cada produto" é aplicada no
      // servidor: reenviar/trocar a imagem de um produto que já tinha imagem
      // não entra na contagem.
      const response = (await fetchImageUploadEvents({
        data: { companyId, from: from.toISOString(), to: to.toISOString() },
      })) as unknown;
      const rows = Array.isArray(response)
        ? (response as ImageUploadEvent[])
        : ((response as { data?: ImageUploadEvent[] })?.data ?? []);
      return rows;
    },
  });
}
