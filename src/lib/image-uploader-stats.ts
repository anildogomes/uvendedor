/** Per-user image upload stats. Gaps above SESSION_GAP_MS are pauses, not work intervals. */
export const SESSION_GAP_MS = 30 * 60 * 1000;

export interface ImageUploadEvent {
  user_id: string | null;
  user_name: string | null;
  created_at: string;
  entity_id?: string | null;
  /** true quando o produto já tinha imagem antes deste envio (troca de imagem). */
  had_previous_image?: boolean | null;
}

/**
 * Mantém apenas a PRIMEIRA inserção de imagem de cada produto.
 * - Eventos devem vir ordenados do mais antigo para o mais novo.
 * - `had_previous_image === true` significa que o produto já tinha imagem antes
 *   daquele envio: nem esse evento é uma inserção.
 */
export function firstImageUploads(events: ImageUploadEvent[]): ImageUploadEvent[] {
  const seen = new Set<string>();
  const kept: ImageUploadEvent[] = [];
  for (const e of events) {
    if (!e.entity_id) continue; // sem produto identificado não dá para aplicar a regra
    if (seen.has(e.entity_id)) continue; // já houve uma inserção deste produto
    seen.add(e.entity_id);
    if (e.had_previous_image === true) continue; // o produto já tinha imagem antes
    kept.push(e);
  }
  return kept;
}
export interface ImageUploaderStat { key: string; name: string; uploads: number; avgIntervalMs: number | null; lastAt: string }

export function imageUploaderStats(events: ImageUploadEvent[]): ImageUploaderStat[] {
  // A regra de "primeira imagem de cada produto" já é aplicada antes (no servidor,
  // em `fetchImageUploadEvents`); a deduplicação abaixo é uma rede de segurança.
  interface Group { name: string; byProduct: Map<string, number>; loose: number[] }
  const groups = new Map<string, Group>();
  for (const e of events) {
    // A agregação pública do painel não expõe IDs de usuários/produtos:
    // nesse formato, o nome de exibição é a chave estável do agrupamento.
    const key = e.user_id ?? `name:${e.user_name?.trim().toLowerCase() || "unknown"}`;
    const g: Group = groups.get(key) ?? { name: e.user_name?.trim() || "Usuário não identificado", byProduct: new Map<string, number>(), loose: [] };
    const time = new Date(e.created_at).getTime();
    if (e.entity_id) g.byProduct.set(e.entity_id, Math.max(g.byProduct.get(e.entity_id) ?? 0, time));
    else g.loose.push(time);
    groups.set(key, g);
  }
  return [...groups.entries()].map(([key, g]) => {
    const t = [...g.byProduct.values(), ...g.loose].sort((a, b) => a - b);
    const gaps: number[] = [];
    for (let i = 1; i < t.length; i++) { const d = t[i] - t[i - 1]; if (d > 0 && d <= SESSION_GAP_MS) gaps.push(d); }
    return {
      key, name: g.name, uploads: t.length,
      avgIntervalMs: gaps.length ? gaps.reduce((s, d) => s + d, 0) / gaps.length : null,
      lastAt: new Date(t[t.length - 1]).toISOString(),
    };
  }).sort((a, b) => b.uploads - a.uploads);
}

export function formatInterval(ms: number | null): string {
  if (ms === null) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60), r = s % 60;
  return r ? `${m}min ${r}s` : `${m}min`;
}
