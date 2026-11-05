/** Per-user image upload stats. Gaps above SESSION_GAP_MS are pauses, not work intervals. */
export const SESSION_GAP_MS = 30 * 60 * 1000;

export interface ImageUploadEvent { user_id: string | null; user_name: string | null; created_at: string }
export interface ImageUploaderStat { key: string; name: string; uploads: number; avgIntervalMs: number | null; lastAt: string }

export function imageUploaderStats(events: ImageUploadEvent[]): ImageUploaderStat[] {
  const groups = new Map<string, { name: string; times: number[] }>();
  for (const e of events) {
    const key = e.user_id ?? "unknown";
    const g = groups.get(key) ?? { name: e.user_name?.trim() || "Usuário não identificado", times: [] };
    g.times.push(new Date(e.created_at).getTime());
    groups.set(key, g);
  }
  return [...groups.entries()].map(([key, g]) => {
    const t = g.times.sort((a, b) => a - b);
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
