/// <reference types="vitest/globals" />
import { describe, test, expect } from "vitest";
import { pickChanged, diffArrays } from "@/lib/audit/diff";

/**
 * Edge cases for the diff helpers — these are subtle corners that the
 * happy-path tests miss but appear regularly when Prisma rows include
 * nullable scalars and optional relations.
 */
describe("pickChanged edge cases", () => {
  test("treats `{ a: undefined }` and `{}` as equal — undefined is 'missing'", () => {
    expect(pickChanged({ a: undefined }, {})).toEqual({});
    expect(pickChanged({}, { a: undefined })).toEqual({});
    expect(pickChanged({ a: undefined }, { a: undefined })).toEqual({});
  });

  test("preserves explicit-null vs missing as distinct from explicit-value", () => {
    // `from` had null, `to` got a value → record the change.
    expect(pickChanged({ a: null }, { a: 5 })).toEqual({ a: null });
    // `from` had a value, `to` got null (cleared) → record the prior value.
    expect(pickChanged({ a: 5 }, { a: null })).toEqual({ a: 5 });
  });

  test("deeply equal arrays of dates do not register as changed", () => {
    const t1 = [new Date("2026-05-01"), new Date("2026-05-02")];
    const t2 = [new Date("2026-05-01"), new Date("2026-05-02")];
    expect(pickChanged({ list: t1 }, { list: t2 })).toEqual({});
  });

  test("a single deep field change yields the exact subset", () => {
    const before = { meta: { x: 1, y: { z: 10 } }, name: "alice" };
    const after = { meta: { x: 1, y: { z: 11 } }, name: "alice" };
    expect(pickChanged(before, after)).toEqual({ meta: { x: 1, y: { z: 10 } } });
  });

  test("does not throw when given mixed-type objects", () => {
    expect(pickChanged({ a: "1" }, { a: 1 })).toEqual({ a: "1" });
    expect(pickChanged({ a: 1 }, { a: "1" })).toEqual({ a: 1 });
  });

  test("treats explicit `false` and `0` as real values, not as 'missing'", () => {
    expect(pickChanged({ active: false }, { active: true })).toEqual({ active: false });
    expect(pickChanged({ count: 0 }, { count: 5 })).toEqual({ count: 0 });
  });
});

describe("diffArrays edge cases", () => {
  test("ignores key ordering — semantically equal arrays produce no changes", () => {
    const a = [
      { id: "1", v: "a" },
      { id: "2", v: "b" },
    ];
    const b = [
      { id: "2", v: "b" },
      { id: "1", v: "a" },
    ];
    const r = diffArrays(a, b, "id");
    expect(r.added).toEqual([]);
    expect(r.removed).toEqual([]);
    expect(r.changed).toEqual([]);
  });

  test("numeric keys work as well as string keys", () => {
    const a = [{ id: 1, v: "x" }, { id: 2, v: "y" }];
    const b = [{ id: 1, v: "x" }, { id: 2, v: "z" }];
    const r = diffArrays(a, b, "id");
    expect(r.changed).toHaveLength(1);
    expect(r.changed[0].key).toBe(2);
  });

  test("an item added AND removed across keys reports both, not 'changed'", () => {
    const a = [{ id: "1", v: "old" }];
    const b = [{ id: "2", v: "new" }];
    const r = diffArrays(a, b, "id");
    expect(r.added).toEqual([{ id: "2", v: "new" }]);
    expect(r.removed).toEqual([{ id: "1", v: "old" }]);
    expect(r.changed).toEqual([]);
  });
});
