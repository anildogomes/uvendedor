import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { ImageUploadEvent } from "@/lib/image-uploader-stats";

const schema = z.object({
  companyId: z.string().uuid(),
  from: z.string().datetime(),
  to: z.string().datetime(),
});

type SummaryRow = { user_name: string | null; created_at: string };
type SummaryClient = {
  rpc: (
    fn: "company_image_upload_summary",
    args: { _company: string; _from: string; _to: string },
  ) => PromiseLike<{ data: SummaryRow[] | null; error: { message: string } | null }>;
};

/**
 * Painel "Quem está inserindo imagens".
 *
 * O banco verifica a membership ativa, desduplica pela primeira imagem de
 * cada produto e devolve somente nome de exibição e horário. IDs de contas,
 * produtos, metadados e registros brutos de auditoria não saem do banco.
 */
export const fetchImageUploadEvents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => schema.parse(d))
  .handler(async ({ data, context }) => {
    const fromDate = new Date(data.from);
    const toDate = new Date(data.to);
    if (toDate <= fromDate || toDate.getTime() - fromDate.getTime() > 40 * 24 * 60 * 60 * 1000) {
      throw new Error("Período de consulta inválido.");
    }

    const client = context.supabase as unknown as SummaryClient;
    const { data: rows, error } = await client.rpc("company_image_upload_summary", {
      _company: data.companyId,
      _from: fromDate.toISOString(),
      _to: toDate.toISOString(),
    });
    if (error) {
      console.error("[image-uploaders] agregação protegida:", error.message);
      throw new Error("Não foi possível carregar as inserções de imagens.");
    }

    return (rows ?? []).map(
      (row): ImageUploadEvent => ({
        user_id: null,
        user_name: row.user_name,
        entity_id: null,
        created_at: row.created_at,
      }),
    );
  });
