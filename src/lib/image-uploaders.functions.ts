import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { firstImageUploads, type ImageUploadEvent } from "@/lib/image-uploader-stats";

/**
 * Eventos de inserção de imagem para o painel "Quem está inserindo imagens".
 *
 * Regra: só conta a PRIMEIRA imagem de cada produto. Reenviar/trocar a imagem
 * de um produto que já tinha imagem não é inserção e não entra na contagem.
 *
 * A regra é aplicada aqui (no servidor, com acesso completo ao `audit_log`)
 * para não depender da versão da RPC `company_image_uploads` instalada no banco:
 * assim o comportamento é o mesmo em qualquer ambiente.
 */

const schema = z.object({
  companyId: z.string().uuid(),
  from: z.string(),
  to: z.string(),
});

const PAGE = 1000;

type UploadRow = {
  user_id: string | null;
  user_name: string | null;
  entity_id: string | null;
  created_at: string;
  metadata: unknown;
};

async function fetchAllRows(
  supabaseAdmin: any,
  build: (query: any) => any,
): Promise<UploadRow[]> {
  const rows: UploadRow[] = [];
  for (let offset = 0; ; offset += PAGE) {
    // Ignora registros anônimos (user_id nulo): o trigger do banco em `products`
    // grava uma linha `product.image.upload` sem usuário e sem metadata quando o
    // servidor atualiza `image_url`; ela nasce ANTES do registro completo do
    // envio e, se fosse considerada, "consumiria" a primeira imagem do produto
    // com um usuário nulo, fazendo o envio real (com o nome do usuário) sumir
    // do painel "Quem está inserindo imagens".
    const { data, error } = await build(
      supabaseAdmin
        .from("audit_log")
        .select("user_id, user_name, entity_id, created_at, metadata")
        .eq("action", "product.image.upload")
        .not("user_id", "is", null)
        .order("created_at", { ascending: true })
        .range(offset, offset + PAGE - 1),
    );
    if (error) throw new Error(error.message);
    const batch = (data ?? []) as UploadRow[];
    rows.push(...batch);
    if (batch.length < PAGE) return rows;
  }
}

function hadPreviousImage(metadata: unknown): boolean | null {
  if (!metadata || typeof metadata !== "object") return null;
  const value = (metadata as Record<string, unknown>).had_previous_image;
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  return null;
}

export const fetchImageUploadEvents = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => schema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const userId = (context as { userId?: string }).userId ?? null;
    if (!userId) throw new Error("Não foi possível identificar o usuário.");

    const { data: membership, error: membershipError } = await supabaseAdmin
      .from("memberships")
      .select("id")
      .eq("user_id", userId)
      .eq("company_id", data.companyId)
      .eq("status", "ACTIVE")
      .maybeSingle();
    if (membershipError) throw new Error("Não foi possível verificar seu acesso.");
    if (!membership) throw new Error("Acesso negado.");

    const from = new Date(data.from).toISOString();
    const to = new Date(data.to).toISOString();

    // 1) Envios registrados dentro do período selecionado.
    const periodRows = await fetchAllRows(supabaseAdmin, (query: any) =>
      query.eq("company_id", data.companyId).gte("created_at", from).lt("created_at", to),
    );

    const entityIds = [...new Set(periodRows.map((row) => row.entity_id).filter((id): id is string => Boolean(id)))];
    if (entityIds.length === 0) return [];

    // 2) Primeiro envio de cada um desses produtos em todo o histórico.
    const firstRows: UploadRow[] = [];
    for (let index = 0; index < entityIds.length; index += 200) {
      const batch = entityIds.slice(index, index + 200);
      firstRows.push(
        ...(await fetchAllRows(supabaseAdmin, (query: any) =>
          query.eq("company_id", data.companyId).in("entity_id", batch),
        )),
      );
    }

    // Ordem cronológica global (lotes podem vir fora de ordem entre si).
    firstRows.sort((a, b) => a.created_at.localeCompare(b.created_at));

    const events: ImageUploadEvent[] = firstRows.filter((row) => Boolean(row.user_id)).map((row) => ({
      user_id: row.user_id,
      user_name: row.user_name,
      entity_id: row.entity_id,
      created_at: row.created_at,
      had_previous_image: hadPreviousImage(row.metadata),
    }));

    // 3) Só a primeira inserção de cada produto conta, e apenas se ela caiu no período.
    return firstImageUploads(events)
      .filter((event) => event.created_at >= from && event.created_at < to)
      .map((event) => ({
        user_id: event.user_id,
        user_name: event.user_name,
        entity_id: event.entity_id,
        created_at: event.created_at,
      }));
  });
