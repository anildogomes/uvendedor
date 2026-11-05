import { describe, expect, it } from "vitest";
import { restoreDashboardSearchFilter } from "../dashboard-search-filter";

describe("Dashboard search mode", () => {
  it("discards saved category mode and stale brands", () => {
    expect(restoreDashboardSearchFilter({ searchMode: "categories", category: "12345678-1234-1234-1234-123456789abc", brand: "Marca A" })).toEqual({ mode: "brands", value: null });
  });
  it("discards legacy category selections", () => {
    const category = "12345678-1234-1234-1234-123456789abc";
    expect(restoreDashboardSearchFilter({ brand: "Marca A", category })).toEqual({ mode: "brands", value: null });
  });
  it("restores the explicitly selected brands mode", () => {
    expect(restoreDashboardSearchFilter({ searchMode: "brands", brand: "Marca A", category: "12345678-1234-1234-1234-123456789abc" })).toEqual({ mode: "brands", value: "Marca A" });
  });
  it("restores legacy brands", () => {
    expect(restoreDashboardSearchFilter({ brand: "Marca A" })).toEqual({ mode: "brands", value: "Marca A" });
  });
  it("defaults to all brands for invalid saved data", () => {
    expect(restoreDashboardSearchFilter(null)).toEqual({ mode: "brands", value: null });
  });
});