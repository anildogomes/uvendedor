import { describe, expect, it } from "vitest";
import { changeDashboardSearchMode, restoreDashboardSearchFilter } from "../dashboard-search-filter";

describe("Dashboard search mode", () => {
  it("clears the brand when switching to categories", () => {
    expect(changeDashboardSearchMode({ mode: "brands", value: "Marca A" }, "categories")).toEqual({ mode: "categories", value: null });
  });
  it("clears the category when switching to brands", () => {
    expect(changeDashboardSearchMode({ mode: "categories", value: "category-a" }, "brands")).toEqual({ mode: "brands", value: null });
  });
  it("keeps the selection when the mode does not change", () => {
    expect(changeDashboardSearchMode({ mode: "brands", value: "Marca A" }, "brands")).toEqual({ mode: "brands", value: "Marca A" });
  });
  it("restores a saved category without applying the old brand too", () => {
    const category = "12345678-1234-1234-1234-123456789abc";
    expect(restoreDashboardSearchFilter({ brand: "Marca A", category })).toEqual({ mode: "categories", value: category });
  });
  it("restores the explicitly selected brands mode", () => {
    expect(restoreDashboardSearchFilter({ searchMode: "brands", brand: "Marca A", category: "12345678-1234-1234-1234-123456789abc" })).toEqual({ mode: "brands", value: "Marca A" });
  });
});