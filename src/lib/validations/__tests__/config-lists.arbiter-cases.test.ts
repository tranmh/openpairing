/**
 * Arbiter view of the replace-all configuration lists of a tournament:
 * prizes, tiebreaks, round schedule, forbidden pairs and categories. Each PUT
 * deletes the old rows and writes the new list; a list the database's unique
 * key refuses must be a 400 here, not a failed write (500).
 */
import { describe, expect, it } from "vitest";
import { prizeConfigListSchema, prizeConfigSchema } from "../prize";
import { tiebreakConfigPutSchema } from "../tiebreak";
import { schedulePutSchema } from "../schedule";
import { forbiddenPairsPutSchema } from "../forbidden-pair";
import { categoryConfigPutSchema } from "../category";

const thisYear = new Date().getFullYear();

describe("prizes", () => {
  it.each([
    [{ place: 1, amount: 500 }, true],
    [{ place: 100, amount: 0 }, true],
    [{ place: 3, amount: 12.5 }, true],
    [{ place: 0, amount: 100 }, false],
    [{ place: 101, amount: 100 }, false],
    [{ place: 1.5, amount: 100 }, false],
    [{ place: 1, amount: -1 }, false],
    [{ place: 1, amount: "100" }, false],
    [{ place: 1 }, false],
  ])("%j → valid %s", (row, valid) => {
    expect(prizeConfigSchema.safeParse(row).success).toBe(valid);
  });

  it("the same place twice is refused (unique place per tournament)", () => {
    const r = prizeConfigListSchema.safeParse({
      prizes: [
        { place: 1, amount: 300 },
        { place: 2, amount: 200 },
        { place: 1, amount: 100 },
      ],
    });
    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues[0].path).toEqual(["prizes"]);
  });

  it("places 1..100 all distinct are accepted, in any order", () => {
    const prizes = Array.from({ length: 100 }, (_, i) => ({ place: 100 - i, amount: i }));
    expect(prizeConfigListSchema.safeParse({ prizes }).success).toBe(true);
  });

  it("gaps between places are allowed (1st and 3rd prize only)", () => {
    expect(
      prizeConfigListSchema.safeParse({ prizes: [{ place: 1, amount: 100 }, { place: 3, amount: 20 }] }).success,
    ).toBe(true);
  });

  it("an empty list clears all prizes", () => {
    expect(prizeConfigListSchema.safeParse({ prizes: [] }).success).toBe(true);
  });
});

describe("tiebreaks", () => {
  it("a typical Swiss order (Buchholz Cut 1, Buchholz, Sonneborn-Berger) is accepted", () => {
    const r = tiebreakConfigPutSchema.safeParse({
      tiebreaks: [
        { type: "BUCHHOLZ_CUT1", priority: 1 },
        { type: "BUCHHOLZ", priority: 2 },
        { type: "SONNEBORN_BERGER", priority: 3 },
      ],
    });
    expect(r.success).toBe(true);
  });

  it("two tiebreaks with the same priority are refused (ambiguous order, unique key)", () => {
    const r = tiebreakConfigPutSchema.safeParse({
      tiebreaks: [
        { type: "BUCHHOLZ", priority: 1 },
        { type: "SONNEBORN_BERGER", priority: 1 },
      ],
    });
    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues[0].path).toEqual(["tiebreaks"]);
  });

  it.each([
    [0, false],
    [-1, false],
    [1.5, false],
    [1, true],
    [42, true],
  ])("priority %s → valid %s", (priority, valid) => {
    expect(tiebreakConfigPutSchema.safeParse({ tiebreaks: [{ type: "BUCHHOLZ", priority }] }).success).toBe(valid);
  });

  it.each([["buchholz"], ["MEDIAN"], [""]])("refuses the unknown tiebreak %j", (type) => {
    expect(tiebreakConfigPutSchema.safeParse({ tiebreaks: [{ type, priority: 1 }] }).success).toBe(false);
  });

  it("parameters may be null, omitted or an object", () => {
    for (const parameters of [null, undefined, { cut: 1 }]) {
      expect(
        tiebreakConfigPutSchema.safeParse({ tiebreaks: [{ type: "BUCHHOLZ", priority: 1, parameters }] }).success,
      ).toBe(true);
    }
  });

  it("parameters as an array or a string are refused", () => {
    for (const parameters of [[1], "cut1"]) {
      expect(
        tiebreakConfigPutSchema.safeParse({ tiebreaks: [{ type: "BUCHHOLZ", priority: 1, parameters }] }).success,
      ).toBe(false);
    }
  });

  it("an empty list (no tiebreaks: points only) is accepted", () => {
    expect(tiebreakConfigPutSchema.safeParse({ tiebreaks: [] }).success).toBe(true);
  });
});

describe("round schedule", () => {
  const at = (roundNumber: number, dateTime = "2026-05-01T09:00:00.000Z") => ({ roundNumber, dateTime });

  it("the same round scheduled twice is refused (unique round per tournament)", () => {
    const r = schedulePutSchema.safeParse({ schedules: [at(1), at(2), at(1, "2026-05-03T09:00:00.000Z")] });
    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues[0].path).toEqual(["schedules"]);
  });

  it("two rounds on the same day and time are fine (a double round)", () => {
    expect(schedulePutSchema.safeParse({ schedules: [at(1), at(2)] }).success).toBe(true);
  });

  it("a round scheduled earlier than the previous one is not refused here (order is the arbiter's call)", () => {
    expect(
      schedulePutSchema.safeParse({ schedules: [at(1, "2026-05-02T09:00:00Z"), at(2, "2026-05-01T09:00:00Z")] })
        .success,
    ).toBe(true);
  });

  it.each([
    ["2026-05-01T09:00:00Z", true],
    ["2026-05-01T09:00:00.000Z", true],
    ["2024-02-29T18:30:00Z", true],
    ["2026-05-01", false], // a date without time
    ["2026-05-01T09:00", false], // datetime-local without zone
    ["2026-05-01T09:00:00+02:00", true], // an offset names the same instant (decision D5/5)
    ["01.05.2026 09:00", false],
    ["", false],
  ])("dateTime %j → valid %s", (dateTime, valid) => {
    expect(schedulePutSchema.safeParse({ schedules: [at(1, dateTime)] }).success).toBe(valid);
  });

  it.each([[0], [-1], [1.5]])("round number %s is refused", (roundNumber) => {
    expect(schedulePutSchema.safeParse({ schedules: [at(roundNumber)] }).success).toBe(false);
  });
});

describe("forbidden pairs", () => {
  const pair = (player1Id: string, player2Id: string) => ({ player1Id, player2Id });

  it("the same pair twice is refused (unique key)", () => {
    expect(forbiddenPairsPutSchema.safeParse({ pairs: [pair("a", "b"), pair("a", "b")] }).success).toBe(false);
  });

  it("the reversed pair forbids the same game and is refused as a duplicate", () => {
    expect(forbiddenPairsPutSchema.safeParse({ pairs: [pair("a", "b"), pair("b", "a")] }).success).toBe(false);
  });

  it("one player in several pairs is fine (siblings a-b, a-c, b-c)", () => {
    expect(
      forbiddenPairsPutSchema.safeParse({ pairs: [pair("a", "b"), pair("a", "c"), pair("b", "c")] }).success,
    ).toBe(true);
  });

  it("ids that only look alike after concatenation are distinct pairs", () => {
    expect(forbiddenPairsPutSchema.safeParse({ pairs: [pair("ab", "c"), pair("a", "bc")] }).success).toBe(true);
  });

  it("a player paired with themself is refused", () => {
    expect(forbiddenPairsPutSchema.safeParse({ pairs: [pair("a", "a")] }).success).toBe(false);
  });

  it("an empty list clears every forbidden pair", () => {
    expect(forbiddenPairsPutSchema.safeParse({ pairs: [] }).success).toBe(true);
  });
});

describe("categories", () => {
  const put = (...categories: Record<string, unknown>[]) => categoryConfigPutSchema.safeParse({ categories });
  const cat = (patch: Record<string, unknown>) => ({ type: "RATING", name: "U1600", maxValue: 1599, priority: 0, ...patch });

  it.each([
    // AGE / AGE_MIN: maxValue is a birth year, 1920..this year
    [{ type: "AGE", name: "U18", maxValue: thisYear - 17 }, true],
    [{ type: "AGE", name: "U8", maxValue: thisYear }, true],
    [{ type: "AGE", name: "x", maxValue: thisYear + 1 }, false],
    [{ type: "AGE_MIN", name: "Ü65", maxValue: 1920 }, true],
    [{ type: "AGE_MIN", name: "x", maxValue: 1919 }, false],
    [{ type: "AGE", name: "U18", maxValue: 18 }, false], // an age, not a birth year
    // RATING: 0..9999 (9999 = "everyone")
    [{ type: "RATING", maxValue: 9999 }, true],
    [{ type: "RATING", maxValue: 10000 }, false],
    [{ type: "RATING", maxValue: 0 }, false], // positive only
    [{ type: "RATING", maxValue: 1999, minValue: 1800 }, true],
    [{ type: "RATING", maxValue: 1800, minValue: 1800 }, true],
    [{ type: "RATING", maxValue: 1799, minValue: 1800 }, false],
    [{ type: "RATING", maxValue: 1999, minValue: -1 }, false],
    // GRADE: school grades 1..13
    [{ type: "GRADE", name: "Klasse 5-7", maxValue: 7, minValue: 5 }, true],
    [{ type: "GRADE", name: "Klasse 13", maxValue: 13, minValue: 13 }, true],
    [{ type: "GRADE", name: "x", maxValue: 14 }, false],
    [{ type: "GRADE", name: "x", maxValue: 7, minValue: 0 }, false],
    [{ type: "GRADE", name: "x", maxValue: 5, minValue: 7 }, false],
  ])("%j → valid %s", (patch, valid) => {
    expect(put(cat(patch)).success).toBe(valid);
  });

  it.each([
    ["F", "F"],
    ["M", "M"],
    ["", null],
    [null, null],
  ])("gender filter %j is stored as %j", (genderFilter, stored) => {
    const r = put(cat({ genderFilter }));
    expect(r.success && r.data.categories[0].genderFilter).toBe(stored);
  });

  it.each([["W"], ["f"], ["X"]])("gender filter %j is refused", (genderFilter) => {
    expect(put(cat({ genderFilter })).success).toBe(false);
  });

  it.each([
    ["", false],
    ["x".repeat(50), true],
    ["x".repeat(51), false],
  ])("name %j → valid %s", (name, valid) => {
    expect(put(cat({ name })).success).toBe(valid);
  });

  it("the same name twice in one type is refused, across types it is fine", () => {
    expect(put(cat({ name: "Jugend" }), cat({ name: "Jugend" })).success).toBe(false);
    expect(
      put(cat({ name: "Jugend" }), { type: "AGE", name: "Jugend", maxValue: thisYear - 17, priority: 0 }).success,
    ).toBe(true);
  });

  it("negative or fractional priorities are refused", () => {
    expect(put(cat({ priority: -1 })).success).toBe(false);
    expect(put(cat({ priority: 0.5 })).success).toBe(false);
  });
});
