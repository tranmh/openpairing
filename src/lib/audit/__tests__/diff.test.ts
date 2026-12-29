/// <reference types="vitest/globals" />
import { describe, test, expect } from "vitest";
import { pickChanged, diffArrays } from "@/lib/audit/diff";

describe("pickChanged", () => {
  test("returns only fields whose value differs in `to`", () => {
    const a = { name: "Alice", rating: 1800, active: true };
    const b = { name: "Alice", rating: 1850, active: true };
    expect(pickChanged(a, b)).toEqual({ rating: 1800 });
  });

  test("returns an empty object when nothing changed", () => {
    const a = { name: "Alice", rating: 1800 };
    expect(pickChanged(a, { ...a })).toEqual({});
  });

  test("treats undefined and missing keys equivalently", () => {
    expect(pickChanged({ a: 1, b: undefined }, { a: 1 })).toEqual({});
    expect(pickChanged({ a: 1 }, { a: 1, b: undefined })).toEqual({});
  });

  test("captures fields added or removed (null vs value)", () => {
    expect(pickChanged({ note: null }, { note: "hello" })).toEqual({ note: null });
    expect(pickChanged({ note: "hello" }, { note: null })).toEqual({ note: "hello" });
  });

  test("compares Date values by timestamp, not reference", () => {
    const t = new Date("2026-05-01T00:00:00Z");
    expect(pickChanged({ at: t }, { at: new Date("2026-05-01T00:00:00Z") })).toEqual({});
    expect(pickChanged({ at: t }, { at: new Date("2026-05-02T00:00:00Z") })).toEqual({ at: t });
  });

  test("compares nested objects/arrays by deep equality", () => {
    expect(
      pickChanged({ tags: ["a", "b"] }, { tags: ["a", "b"] }),
    ).toEqual({});
    expect(
      pickChanged({ tags: ["a", "b"] }, { tags: ["a", "c"] }),
    ).toEqual({ tags: ["a", "b"] });
    expect(
      pickChanged({ meta: { x: 1 } }, { meta: { x: 1 } }),
    ).toEqual({});
    expect(
      pickChanged({ meta: { x: 1 } }, { meta: { x: 2 } }),
    ).toEqual({ meta: { x: 1 } });
  });

  test("handles null inputs as 'nothing on that side'", () => {
    expect(pickChanged(null, { a: 1 })).toEqual({});
    expect(pickChanged({ a: 1 }, null)).toEqual({ a: 1 });
    expect(pickChanged(null, null)).toEqual({});
  });
});

describe("diffArrays", () => {
  test("identifies added, removed, and changed items by key", () => {
    const a = [
      { id: "p1", name: "Alice", rating: 1800 },
      { id: "p2", name: "Bob", rating: 1700 },
      { id: "p3", name: "Carol", rating: 1900 },
    ];
    const b = [
      { id: "p1", name: "Alice", rating: 1850 }, // changed
      { id: "p3", name: "Carol", rating: 1900 }, // unchanged
      { id: "p4", name: "Dan", rating: 1600 },   // added
      // p2 removed
    ];
    const result = diffArrays(a, b, "id");
    expect(result.added).toEqual([{ id: "p4", name: "Dan", rating: 1600 }]);
    expect(result.removed).toEqual([{ id: "p2", name: "Bob", rating: 1700 }]);
    expect(result.changed).toEqual([
      {
        key: "p1",
        before: { rating: 1800 },
        after: { rating: 1850 },
      },
    ]);
  });

  test("returns empty arrays when both inputs are equal", () => {
    const a = [{ id: 1, v: "a" }, { id: 2, v: "b" }];
    expect(diffArrays(a, [...a], "id")).toEqual({ added: [], removed: [], changed: [] });
  });

  test("handles empty arrays on either side", () => {
    expect(diffArrays([], [{ id: 1, v: "a" }], "id")).toEqual({
      added: [{ id: 1, v: "a" }],
      removed: [],
      changed: [],
    });
    expect(diffArrays([{ id: 1, v: "a" }], [], "id")).toEqual({
      added: [],
      removed: [{ id: 1, v: "a" }],
      changed: [],
    });
  });
});
