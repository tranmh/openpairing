/**
 * Arbiter cases for the order of teams and of boards: the team list sorted by
 * average rating before round 1, the pre-pairing check that the list is
 * sorted, the board-order check, and the team rating the Swiss team engine
 * pairs with (C.04.6: TPN by strength).
 *
 * Rules: teams by average rating descending, equal averages by name
 * ascending (src/lib/team/check-order.ts); boards by rating descending,
 * equal ratings are in order; the engine's team rating is the rounded mean
 * of the members on boards 1..boardCount (`teamsToPairingInput`), the
 * round-1 rating snapshot winning over the live rating once it is > 0.
 */
import { describe, expect, it } from "vitest";
import { findBoardOrderViolations, isTeamListSortedByAvgRating } from "../check-order";
import { getTeamAverageRating, sortTeams, type TeamForSort } from "../sort";
import { teamsToPairingInput } from "@/lib/pairing/converter";

const p = (nat: number, int = 0) => ({ ratingNational: nat, ratingInternational: int });
const team = (id: string, name: string, ratings: number[]): TeamForSort => ({
  id,
  name,
  members: ratings.map((r) => ({ player: p(r) })),
});

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("sortTeams — the team list before round 1", () => {
  it("an unrated player pulls the average down: 2000+0 → 1000 ranks below a 1500 team", () => {
    const sorted = sortTeams([team("a", "A", [2000, 0]), team("b", "B", [1500, 1500])], "rating_avg", "NATIONAL_RATING");
    expect(sorted.map((t) => t.id)).toEqual(["b", "a"]);
  });

  it("averages that round to the same number are ordered by name", () => {
    // 2001 + 2000 → 2000.5 → 2001; 2001 → 2001.
    const sorted = sortTeams([team("z", "Zug", [2001, 2000]), team("a", "Aachen", [2001])], "rating_avg", "NATIONAL_RATING");
    expect(sorted.map((t) => t.name)).toEqual(["Aachen", "Zug"]);
  });

  it("all teams unrated: purely alphabetical", () => {
    const sorted = sortTeams(
      [team("1", "Ulm", [0, 0]), team("2", "Bonn", [0]), team("3", "Essen", [])],
      "rating_avg",
      "NATIONAL_RATING",
    );
    expect(sorted.map((t) => t.name)).toEqual(["Bonn", "Essen", "Ulm"]);
  });

  it("alphabetical with an umlaut: Ärzte-SV sorts next to A, not after Z", () => {
    const sorted = sortTeams(
      [team("1", "Zwickau", []), team("2", "Ärzte-SV", []), team("3", "Berlin", []), team("4", "Aachen", [])],
      "alphabetical",
      "NATIONAL_RATING",
    );
    expect(sorted.map((t) => t.name).indexOf("Ärzte-SV")).toBeLessThan(sorted.map((t) => t.name).indexOf("Berlin"));
  });

  it("an empty team list stays empty in every mode", () => {
    for (const mode of ["alphabetical", "rating_avg", "manual", "random"] as const) {
      expect(sortTeams([], mode, "NATIONAL_RATING", [])).toEqual([]);
    }
  });

  it("random mode keeps every team exactly once", () => {
    const input = ["a", "b", "c", "d", "e"].map((id) => team(id, id, [1000]));
    const out = sortTeams(input, "random", "NATIONAL_RATING");
    expect(out.map((t) => t.id).sort()).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("a rating sort is accepted by the pre-pairing check (seeded random fields)", () => {
    const rand = mulberry32(77);
    for (let k = 0; k < 40; k++) {
      const n = 1 + Math.floor(rand() * 8);
      const teams = Array.from({ length: n }, (_, i) =>
        team(`t${i}`, `Team ${String.fromCharCode(65 + Math.floor(rand() * 6))}${i}`, Array.from({ length: Math.floor(rand() * 5) }, () => Math.floor(rand() * 4) * 500)),
      );
      for (const display of ["NATIONAL_RATING", "INTERNATIONAL_RATING", "RATING_MAX", "NAT_THEN_INT_RATING"]) {
        const sorted = sortTeams(teams, "rating_avg", display).map((t, i) => ({ ...t, startingRank: i + 1 }));
        expect(isTeamListSortedByAvgRating(sorted, display)).toBe(true);
      }
    }
  });
});

describe("isTeamListSortedByAvgRating", () => {
  const ranked = (id: string, name: string, rank: number, ratings: number[]) => ({ ...team(id, name, ratings), startingRank: rank });

  it("two teams with the same name and average are in order either way", () => {
    expect(isTeamListSortedByAvgRating([ranked("a", "SK", 1, [1800]), ranked("b", "SK", 2, [1800])], "NATIONAL_RATING")).toBe(true);
  });

  it("a team that got stronger after a member was added is flagged", () => {
    expect(
      isTeamListSortedByAvgRating([ranked("a", "A", 1, [1800]), ranked("b", "B", 2, [1800, 2200])], "NATIONAL_RATING"),
    ).toBe(false);
  });

  it("counts every registered member, reserves included", () => {
    // A: 2000 on boards 1-2, a 1000 reserve → avg 1667; B: 1700.
    expect(isTeamListSortedByAvgRating([ranked("a", "A", 1, [2000, 2000, 1000]), ranked("b", "B", 2, [1700])], "NATIONAL_RATING")).toBe(
      false,
    );
  });

  it("an inversion between ranks 9 and 10 among ten teams is found", () => {
    const teams = Array.from({ length: 10 }, (_, i) => ranked(`t${i}`, `T${i}`, i + 1, [2500 - i * 50]));
    teams[9] = ranked("t9", "T9", 10, [2200]);
    expect(isTeamListSortedByAvgRating(teams, "NATIONAL_RATING")).toBe(false);
  });
});

describe("findBoardOrderViolations", () => {
  const boards = (id: string, ratings: [number, number][]) => ({
    id,
    name: `Team ${id}`,
    members: ratings.map(([board, r]) => ({ boardNumber: board, player: p(r) })),
  });

  it("an unrated player on board 1 above a rated one is flagged", () => {
    expect(findBoardOrderViolations([boards("x", [[1, 0], [2, 1600]])], "NATIONAL_RATING")).toEqual([
      { teamId: "x", teamName: "Team x" },
    ]);
  });

  it("an unrated player on the last board is fine", () => {
    expect(findBoardOrderViolations([boards("x", [[1, 1600], [2, 1500], [3, 0]])], "NATIONAL_RATING")).toEqual([]);
  });

  it("a team with several inversions is named once", () => {
    expect(findBoardOrderViolations([boards("x", [[1, 1000], [2, 1500], [3, 1200], [4, 1900]])], "NATIONAL_RATING")).toHaveLength(1);
  });

  it("an inversion between a regular and the reserve counts (board order binds the reserves too)", () => {
    expect(findBoardOrderViolations([boards("x", [[1, 2000], [2, 1900], [3, 1800], [4, 1700], [5, 1750]])], "NATIONAL_RATING")).toHaveLength(1);
  });

  it("the rating criterion decides: in order by national, out of order by international", () => {
    const t = {
      id: "x",
      name: "X",
      members: [
        { boardNumber: 1, player: p(2000, 1800) },
        { boardNumber: 2, player: p(1900, 2100) },
      ],
    };
    expect(findBoardOrderViolations([t], "NATIONAL_RATING")).toEqual([]);
    expect(findBoardOrderViolations([t], "INTERNATIONAL_RATING")).toHaveLength(1);
  });

  it("INT_THEN_NAT: a player without Elo is compared by DWZ", () => {
    const t = {
      id: "x",
      name: "X",
      members: [
        { boardNumber: 1, player: p(1700, 0) },
        { boardNumber: 2, player: p(1500, 1600) },
      ],
    };
    expect(findBoardOrderViolations([t], "INT_THEN_NAT_RATING")).toEqual([]);
  });
});

describe("getTeamAverageRating", () => {
  const m = (board: number, nat: number, int = 0) => ({ boardNumber: board, player: p(nat, int) });

  it("a reserve beyond the board count does not count", () => {
    expect(getTeamAverageRating([m(1, 2000), m(2, 2000), m(3, 1000)], 2, "NATIONAL_RATING")).toBe(2000);
  });

  it("RATING_MAX takes the higher rating per player before averaging", () => {
    expect(getTeamAverageRating([m(1, 1800, 2000), m(2, 2100, 1900)], 2, "RATING_MAX")).toBe(2050);
  });

  it("an unknown criterion falls back to national first", () => {
    expect(getTeamAverageRating([m(1, 1800, 2000), m(2, 0, 1900)], 2, "NOT_A_CRITERION")).toBe(1850);
  });
});

describe("teamsToPairingInput — the team rating the Swiss team engine pairs with", () => {
  const member = (board: number, nat: number, natAtStart: number | null = null) => ({
    boardNumber: board,
    player: { ratingNational: nat, ratingInternational: 0, ratingNationalAtStart: natAtStart, ratingInternationalAtStart: null },
  });

  it("the mean of boards 1..boardCount, reserves left out", () => {
    const [t] = teamsToPairingInput([{ id: "A", members: [member(1, 2000), member(2, 1800), member(3, 1000)] }], 2, "NATIONAL_RATING");
    expect(t).toEqual({ id: "A", rating: 1900 });
  });

  it("the round-1 snapshot wins over a live rating changed mid-event", () => {
    const [t] = teamsToPairingInput([{ id: "A", members: [member(1, 2200, 2000), member(2, 1800, 1800)] }], 2, "NATIONAL_RATING");
    expect(t.rating).toBe(1900);
  });

  it("a snapshot of 0 (unrated at the start) falls back to the live rating", () => {
    const [t] = teamsToPairingInput([{ id: "A", members: [member(1, 1600, 0)] }], 1, "NATIONAL_RATING");
    expect(t.rating).toBe(1600);
  });

  it("a lone member numbered beyond the boards is the one the lineup seats: rated by it", () => {
    const [t] = teamsToPairingInput([{ id: "A", members: [member(5, 2000)] }], 4, "NATIONAL_RATING");
    expect(t.rating).toBe(2000);
  });

  it("keeps the teams' order and marks only withdrawn teams", () => {
    const out = teamsToPairingInput(
      [
        { id: "A", members: [member(1, 1500)] },
        { id: "B", withdrawn: true, members: [member(1, 1400)] },
        { id: "C", withdrawn: false, members: [] },
      ],
      1,
      "NATIONAL_RATING",
    );
    expect(out).toEqual([
      { id: "A", rating: 1500 },
      { id: "B", rating: 1400, withdrawn: true },
      { id: "C", rating: 0 },
    ]);
  });
});
