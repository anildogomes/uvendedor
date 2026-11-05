export type DashboardSearchFilter = { mode: "brands"; value: string | null };

/** Restore old filters without leaving an invisible second filter active. */
export function restoreDashboardSearchFilter(saved: unknown): DashboardSearchFilter {
  if (!saved || typeof saved !== "object") return { mode: "brands", value: null };
  const record = saved as Record<string, unknown>;
  const brand = typeof record.brand === "string" && record.brand ? record.brand : null;
  if (record.searchMode === "categories" || (!record.searchMode && record.category)) {
    return { mode: "brands", value: null };
  }
  return { mode: "brands", value: brand };
}
