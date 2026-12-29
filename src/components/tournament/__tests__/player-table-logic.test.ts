import { describe, it, expect } from "vitest";
import {
  canMovePlayers,
  checksPlayerStartingOrder,
  isSortedByCurrentRating,
  selectedRowIds,
  skippedReinstateList,
} from "../player-table-logic";

const ALL_TYPES = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const;

const DEFAULTS = { rrSortOrder: "rank", rrMode: "standard", rrGrouped: false };

describe("checksPlayerStartingOrder (pre-R1 starting-order notice scope)", () => {
  it.each([
    ["SWISS", true],
    ["ROUND_ROBIN", true],
    ["WAM", true],
    ["KNOCKOUT", false],
    // Team types: the team list decides round 1, never the player list.
    ["SWISS_TEAM", false],
    ["RR_TEAM", false],
    ["KNOCKOUT_TEAM", false],
  ] as const)("%s with the default settings → %s", (type, expected) => {
    expect(checksPlayerStartingOrder(type, DEFAULTS)).toBe(expected);
  });

  it("covers every tournament type", () => {
    expect(ALL_TYPES.map((type) => checksPlayerStartingOrder(type, DEFAULTS))).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
  });

  it("follows the round-robin generator branches", () => {
    const rr = (s: Partial<typeof DEFAULTS>) => checksPlayerStartingOrder("ROUND_ROBIN", { ...DEFAULTS, ...s });
    expect(rr({ rrSortOrder: "rating" })).toBe(false);
    expect(rr({ rrSortOrder: "random" })).toBe(false);
    expect(rr({ rrMode: "manual" })).toBe(false);
    expect(rr({ rrMode: "scheveningen", rrSortOrder: "rating" })).toBe(true);
    expect(rr({ rrMode: "simultaneous", rrSortOrder: "random" })).toBe(true);
    // Grouped stage: rrSortOrder applies for every rrMode.
    expect(rr({ rrMode: "scheveningen", rrSortOrder: "rating", rrGrouped: true })).toBe(false);
    expect(rr({ rrMode: "scheveningen", rrSortOrder: "rank", rrGrouped: true })).toBe(true);
  });

  it("ignores the round-robin settings for the other types", () => {
    for (const type of ALL_TYPES.filter((t) => t !== "ROUND_ROBIN")) {
      const variants = [
        DEFAULTS,
        { rrSortOrder: "rating", rrMode: "manual", rrGrouped: true },
        { rrSortOrder: "random", rrMode: "scheveningen", rrGrouped: false },
      ];
      const results = new Set(variants.map((v) => checksPlayerStartingOrder(type, v)));
      expect(results.size, type).toBe(1);
    }
  });

  it("an unknown or missing type never checks", () => {
    expect(checksPlayerStartingOrder(undefined, DEFAULTS)).toBe(false);
    expect(checksPlayerStartingOrder("", DEFAULTS)).toBe(false);
  });
});

describe("canMovePlayers", () => {
  // Phase 4 (docs/plans/arbiter-flexibility.md): a move after the start is
  // allowed — the server explains it (withdraw and copy, late entry).
  it("needs an editable tournament with a move target, before or after the start", () => {
    expect(canMovePlayers({ readOnly: false, moveTargetCount: 1 })).toBe(true);
    expect(canMovePlayers({ readOnly: true, moveTargetCount: 1 })).toBe(false);
    expect(canMovePlayers({ readOnly: false, moveTargetCount: 0 })).toBe(false);
  });
});

describe("selectedRowIds", () => {
  it("keeps only the selected ids, in key order", () => {
    expect(selectedRowIds({})).toEqual([]);
    expect(selectedRowIds({ p2: true, p1: false, p3: true })).toEqual(["p2", "p3"]);
  });
});

describe("isSortedByCurrentRating", () => {
  it("is true only for the live rating columns", () => {
    expect(isSortedByCurrentRating([])).toBe(false);
    expect(isSortedByCurrentRating([{ id: "ratingNationalStart", desc: true }])).toBe(false);
    expect(isSortedByCurrentRating([{ id: "ratingNationalCurrent", desc: false }])).toBe(true);
    expect(
      isSortedByCurrentRating([
        { id: "name", desc: false },
        { id: "ratingInternationalCurrent", desc: true },
      ]),
    ).toBe(true);
  });
});

describe("skippedReinstateList (activate all: who stayed withdrawn because a move made them active elsewhere)", () => {
  it("names each skipped player with the tournament they are active in", () => {
    expect(
      skippedReinstateList([
        { id: "a", name: "Anna Berg", tournamentId: "tB", tournamentName: "Open B" },
        { id: "c", name: "Carl Dorn", tournamentId: "tC", tournamentName: "Blitz" },
      ]),
    ).toBe("Anna Berg (Open B), Carl Dorn (Blitz)");
  });

  it("nothing skipped (or an older server without the field): empty", () => {
    expect(skippedReinstateList([])).toBe("");
    expect(skippedReinstateList(undefined)).toBe("");
  });
});
