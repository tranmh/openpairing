import { describe, test, expect } from "vitest";
import { filterListsByType } from "../filter-by-type";

const lists = [
  { id: "s1", type: "FIDE_STANDARD", validityPeriod: "2026-05" },
  { id: "r1", type: "FIDE_RAPID", validityPeriod: "2026-05" },
  { id: "b1", type: "FIDE_BLITZ", validityPeriod: "2026-05" },
  { id: "n1", type: "NATIONAL", validityPeriod: null },
  { id: "d1", type: "DWZ", validityPeriod: "2026-Q2" },
];

describe("filterListsByType", () => {
  test("returns matching FIDE list + national/DWZ for FIDE_STANDARD tournament", () => {
    const result = filterListsByType(lists, "FIDE_STANDARD", false);
    expect(result.map((l) => l.id)).toEqual(["s1", "n1", "d1"]);
  });

  test("returns Rapid list + national/DWZ for FIDE_RAPID tournament", () => {
    const result = filterListsByType(lists, "FIDE_RAPID", false);
    expect(result.map((l) => l.id)).toEqual(["r1", "n1", "d1"]);
  });

  test("returns Blitz list + national/DWZ for FIDE_BLITZ tournament", () => {
    const result = filterListsByType(lists, "FIDE_BLITZ", false);
    expect(result.map((l) => l.id)).toEqual(["b1", "n1", "d1"]);
  });

  test("returns all lists when showAll is true", () => {
    expect(filterListsByType(lists, "FIDE_STANDARD", true)).toEqual(lists);
    expect(filterListsByType(lists, "FIDE_RAPID", true)).toEqual(lists);
  });

  test("returns all lists when fideRatingType is null or undefined", () => {
    expect(filterListsByType(lists, null, false)).toEqual(lists);
    expect(filterListsByType(lists, undefined, false)).toEqual(lists);
  });

  test("returns empty array when input is empty", () => {
    expect(filterListsByType([], "FIDE_STANDARD", false)).toEqual([]);
  });

  test("filter is type-preserving (returns the input element type)", () => {
    type RichEntry = { id: string; type: string; validityPeriod: string | null; importedAt?: string };
    const rich: RichEntry[] = [{ id: "x", type: "FIDE_STANDARD", validityPeriod: null, importedAt: "2026-05-01" }];
    const out = filterListsByType(rich, "FIDE_STANDARD", false);
    expect(out[0].importedAt).toBe("2026-05-01");
  });
});
