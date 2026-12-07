export function safeDatabaseMessage(error: { code?: string }, fallback: string): string {
  return error.code === "23505" ? "Já existe um registro com esses dados." : fallback;
}