import { z } from "zod";

export const importProductSchema = z.object({
  name: z.string().trim().min(1).max(500),
  sku: z.string().trim().min(1).max(200),
  brand: z.string().trim().max(200).nullable(),
  internal_code: z.string().trim().max(200).default(""),
  price: z.number().finite().nonnegative(),
  stock: z.number().int().nonnegative().nullable(),
  cost_price: z.number().finite().nonnegative().optional(),
});

export type ImportProduct = z.infer<typeof importProductSchema>;
export const IMPORT_UPLOAD_BATCH = 1000;

export function importProgress(processed: number, total: number): number {
  return total > 0 ? Math.min(100, Math.round(processed / total * 100)) : 0;
}

export function isImportActive(status: string): boolean {
  return ["queued", "processing", "deleting"].includes(status);
}

export const importStatusLabels: Record<string, string> = {
  uploading: "Enviando", ready: "Aguardando confirmação", queued: "Na fila",
  processing: "Processando", deleting: "Finalizando exclusões", completed: "Concluído",
  failed: "Falhou", cancelled: "Cancelado",
};

export function formatImportDate(value: string | null): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short", timeStyle: "medium", timeZone: "America/Fortaleza",
  }).format(new Date(value));
}