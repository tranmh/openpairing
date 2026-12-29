// src/lib/export/__tests__/excel-bulk-entries.test.ts
import { describe, it, expect } from "vitest";
import {
  maxExcelBulkEntries,
  parseExcelBulkEntries,
} from "@/lib/export/excel-bulk-entries";
import { REPORT_TYPES } from "@/lib/reports/format";
import { EXCEL_REPORTS } from "@/lib/export/excel-reports";

describe("parseExcelBulkEntries", () => {
  it("parses type[:round] entries in order", () => {
    expect(parseExcelBulkEntries("starting-rank,pairings:2,standings:1")).toEqual([
      { type: "starting-rank", round: undefined },
      { type: "pairings", round: 2 },
      { type: "standings", round: 1 },
    ]);
  });

  it("keeps the first of identical entries", () => {
    expect(parseExcelBulkEntries("standings:1,starting-rank,standings:1,standings:1")).toEqual([
      { type: "standings", round: 1 },
      { type: "starting-rank", round: undefined },
    ]);
  });

  it("compares rounds after parsing them", () => {
    expect(parseExcelBulkEntries("standings:1,standings:01,standings:1.5")).toEqual([
      { type: "standings", round: 1 },
    ]);
    expect(parseExcelBulkEntries("standings:x,standings:y")).toHaveLength(1);
  });

  it("keeps standings and standings-2col of the same round apart", () => {
    expect(parseExcelBulkEntries("standings:1,standings-2col:1")).toEqual([
      { type: "standings", round: 1 },
      { type: "standings-2col", round: 1 },
    ]);
  });

  it("keeps a round-less entry apart from an explicit round of a round-specific type", () => {
    expect(parseExcelBulkEntries("standings,standings:3")).toEqual([
      { type: "standings", round: undefined },
      { type: "standings", round: 3 },
    ]);
  });

  it("drops the round of a type that is not round-specific (its builder ignores it)", () => {
    expect(parseExcelBulkEntries("player-cards:1,player-cards,player-cards:7,crosstable:2")).toEqual([
      { type: "player-cards", round: undefined },
      { type: "crosstable", round: undefined },
    ]);
  });

  it("passes unknown types through (the route skips them)", () => {
    expect(parseExcelBulkEntries("nope:1,nope:1,nope:2")).toEqual([
      { type: "nope", round: 1 },
      { type: "nope", round: 2 },
    ]);
  });
});

describe("maxExcelBulkEntries", () => {
  const buildable = REPORT_TYPES.filter((r) => EXCEL_REPORTS[r.key] !== null);
  const perRound = buildable.filter((r) => r.roundSpecific).length;
  const flat = buildable.length - perRound;

  // A round-less entry of a round-specific type is skipped (as in bulk
  // print), so it no longer takes a slot.
  it("is one per type without a round plus, per round-specific type, every round (a league division)", () => {
    for (const rounds of [0, 1, 3, 15]) {
      expect(maxExcelBulkEntries(rounds, { leagueDivision: true })).toBe(flat + perRound * rounds);
    }
  });

  it("is 13 + 4 per round for a league division, 11 + 4 per round otherwise (the league reports are not offered)", () => {
    expect(buildable).toHaveLength(17);
    expect(maxExcelBulkEntries(0, { leagueDivision: true })).toBe(13);
    expect(maxExcelBulkEntries(3, { leagueDivision: true })).toBe(25);
    expect(maxExcelBulkEntries(0)).toBe(11);
    expect(maxExcelBulkEntries(2)).toBe(19);
  });
});
