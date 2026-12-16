import { describe, expect, it } from "vitest";
import { ideaFiltersFrom } from "./ideaFilters";

describe("Idéer filters from the address", () => {
  it("default to everything", () =>
    expect(ideaFiltersFrom({})).toEqual({ query: "", status: null, category: null, visibility: null, page: 0 }));

  it("keep known values", () => {
    const f = ideaFiltersFrom({ q: "  skate ", status: "not_now", kategori: "ute", synlighet: "held", sida: "2" });
    expect(f).toEqual({ query: "skate", status: "not_now", category: "ute", visibility: "held", page: 2 });
  });

  it("drop unknown values", () => {
    const f = ideaFiltersFrom({ status: "nope", kategori: "x", synlighet: "secret", sida: "-4" });
    expect(f).toEqual({ query: "", status: null, category: null, visibility: null, page: 0 });
  });

  it("take the first of repeated values and limit length and page", () => {
    const f = ideaFiltersFrom({ q: ["a".repeat(300), "b"], sida: "999999" });
    expect(f.query).toHaveLength(100);
    expect(f.page).toBe(10_000);
  });
});
