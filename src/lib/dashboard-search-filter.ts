export type DashboardSearchFilter =
  | { mode: "brands"; value: string | null }
  | { mode: "categories"; value: string | null };

/** Restore old filters without leaving an invisible second filter active. */
export function restoreDashboardSearchFilter(saved: unknown): DashboardSearchFilter {
  if (!saved || typeof saved !== "object") return { mode: "brands", value: null };
  const record = saved as Record<string, unknown>;
  const category = typeof record.category === "string" && /^[0-9a-f-]{36}$/i.test(record.category)
    ? record.category : null;
  const brand = typeof record.brand === "string" && record.brand ? record.brand : null;
  if (record.searchMode === "categories" || (!record.searchMode && category)) {
    return { mode: "categories", value: category };
  }
  return { mode: "brands", value: brand };
}

export function changeDashboardSearchMode(
  current: DashboardSearchFilter,
  mode: DashboardSearchFilter["mode"],
): DashboardSearchFilter {
  return current.mode === mode ? current : { mode, value: null };
}