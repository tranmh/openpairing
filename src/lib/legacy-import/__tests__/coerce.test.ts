import { describe, test, expect } from "vitest";
import {
  isFlagSet,
  toDateOrNull,
  toFloatOrNull,
  toIntOrNull,
  toStringOrNull,
  toYearOrNull,
} from "../coerce";

describe("toStringOrNull", () => {
  test.each([
    ["  Mustermann  ", "Mustermann"],
    ["", null],
    ["   ", null],
    [null, null],
    [undefined, null],
    [42, "42"],
  ])("%s → %s", (input, expected) => {
    expect(toStringOrNull(input)).toBe(expected);
  });
});

describe("toIntOrNull", () => {
  test.each([
    [7, 7],
    ["7", 7],
    [" 7 ", 7],
    [7.9, 7],
    ["", null],
    ["abc", null],
    [null, null],
    [Number.NaN, null],
  ])("%s → %s", (input, expected) => {
    expect(toIntOrNull(input)).toBe(expected);
  });
});

describe("toFloatOrNull", () => {
  test.each([
    [4.5, 4.5],
    ["4.50", 4.5],
    ["", null],
    ["x", null],
    [null, null],
  ])("%s → %s", (input, expected) => {
    expect(toFloatOrNull(input)).toBe(expected);
  });
});

describe("toDateOrNull", () => {
  test("parses MySQL DATE / DATETIME strings as UTC", () => {
    expect(toDateOrNull("2019-04-07")).toEqual(
      new Date("2019-04-07T00:00:00.000Z"),
    );
    expect(toDateOrNull("2019-04-07 21:15:00")).toEqual(
      new Date("2019-04-07T21:15:00.000Z"),
    );
  });

  test("pins mysql2-style local-TZ Dates to UTC wall-clock and rejects invalid ones", () => {
    // mysql2 parses DATE/DATETIME columns via `new Date(y, m-1, d, …)` in the
    // process TZ, so the *local* components carry the legacy values. The
    // coerced result must hold that same wall-clock in UTC regardless of the
    // operator's TZ (run with TZ=Europe/Berlin to see the difference).
    expect(toDateOrNull(new Date(2013, 4, 4))).toEqual(
      new Date("2013-05-04T00:00:00.000Z"),
    );
    expect(toDateOrNull(new Date(2019, 3, 7, 21, 15, 0))).toEqual(
      new Date("2019-04-07T21:15:00.000Z"),
    );
    expect(toDateOrNull(new Date("nope"))).toBeNull();
  });

  test.each(["0000-00-00", "0000-00-00 00:00:00", "", "   ", null])(
    "treats %s as unknown",
    (input) => {
      expect(toDateOrNull(input)).toBeNull();
    },
  );
});

describe("toYearOrNull", () => {
  test.each([
    ["1975-04-03", 1975],
    ["1975", 1975],
    ["0000-00-00", null],
    ["1499-01-01", null],
    [null, null],
  ])("%s → %s", (input, expected) => {
    expect(toYearOrNull(input)).toBe(expected);
  });
});

describe("isFlagSet", () => {
  test.each([1, true, "1", "true", "Y", "j", "JA"])("%s is set", (input) => {
    expect(isFlagSet(input)).toBe(true);
  });
  test.each([0, false, "0", "", "N", "nein", null, undefined])(
    "%s is not set",
    (input) => {
      expect(isFlagSet(input)).toBe(false);
    },
  );
  test("handles BIT(1) buffers", () => {
    expect(isFlagSet(Buffer.from([1]))).toBe(true);
    expect(isFlagSet(Buffer.from([0]))).toBe(false);
  });
});
