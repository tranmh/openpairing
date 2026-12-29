import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import { berlinCount } from "@/lib/knockout/team-tiebreak";
import { buildTeamContext } from "../team-context";
import { berlinBoardWeight, berlinMatchCount, calculateTeamBerlin } from "../team-berlin";
import { rankTeamStandings } from "../team-ranking";
import { teamTiebreakRegistry } from "../team-registry";
import { TEAM_TIEBREAK_TYPES } from "../types";
import type { TeamData, TeamPairingData, TeamRoundData, TeamTournamentSettings } from "../team-types";
import { loadFixture, replay } from "./league-fixture";

const settings: TeamTournamentSettings = {
  pairingsAccordingTo: "MATCH_POINTS_2_1_0",
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 0,
  matchPointsForBye: 0,
  boardCount: 4,
};

const team = (id: string, startingRank: number, withdrawn = false): TeamData => ({
  id,
  name: id,
  shortName: null,
  startingRank,
  averageRating: 0,
  ...(withdrawn ? { withdrawn: true } : {}),
});

type Code = "W" | "L" | "D" | "+" | "-" | "x" | "open";

/**
 * A match from the home team's side, board 1 first: W / L / D played, "+" home
 * forfeit win against an empty seat, "-" away forfeit win against an empty
 * seat, "x" double forfeit with both seated, "open" not played yet.
 */
function match(home: string, away: string, codes: Code[]): TeamPairingData {
  const boardPairings = codes.map((c, i) => {
    const boardNumber = i + 1;
    const h = `${home}-${boardNumber}`;
    const a = `${away}-${boardNumber}`;
    const seated = (result: GameResult) => ({ boardNumber, whitePlayerId: h, blackPlayerId: a, result, whiteIsHome: true });
    switch (c) {
      case "W":
        return seated("WHITE_WIN");
      case "L":
        return seated("BLACK_WIN");
      case "D":
        return seated("DRAW");
      case "x":
        return seated("DOUBLE_FORFEIT");
      case "open":
        return seated("NOT_PLAYED");
      case "+":
        return { boardNumber, whitePlayerId: h, blackPlayerId: null, result: "WHITE_WIN_FORFEIT" as const, whiteIsHome: true };
      case "-":
        return { boardNumber, whitePlayerId: a, blackPlayerId: null, result: "WHITE_WIN_FORFEIT" as const, whiteIsHome: false };
    }
  });
  const score = (side: "home" | "away") =>
    codes.reduce((s, c) => {
      const homePts = c === "W" || c === "+" ? 1 : c === "D" ? 0.5 : 0;
      const awayPts = c === "L" || c === "-" ? 1 : c === "D" ? 0.5 : 0;
      return s + (side === "home" ? homePts : awayPts);
    }, 0);
  return { homeTeamId: home, awayTeamId: away, homeScore: score("home"), awayScore: score("away"), boardPairings };
}

const bye = (id: string): TeamPairingData => ({ homeTeamId: id, awayTeamId: null, homeScore: 0, awayScore: 0, boardPairings: [] });

function ctxOf(teams: TeamData[], rounds: TeamPairingData[][]) {
  const data: TeamRoundData[] = rounds.map((teamPairings, i) => ({ roundNumber: i + 1, scheduled: true, teamPairings }));
  return buildTeamContext(teams, data, settings);
}

describe("berlinBoardWeight / berlinMatchCount", () => {
  it("weighs board 1 of n boards n, the last board 1 (DSB 4-3-2-1; 8 boards 8..1)", () => {
    expect([1, 2, 3, 4].map((b) => berlinBoardWeight(b, 4))).toEqual([4, 3, 2, 1]);
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((b) => berlinBoardWeight(b, 8))).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
    // A board beyond the board count still weighs 1.
    expect(berlinBoardWeight(6, 4)).toBe(1);
  });

  it("counts a win at its weight and a draw at half of it, for each side", () => {
    expect(berlinMatchCount(match("A", "B", ["W", "D", "L", "W"]).boardPairings, 4)).toEqual({ home: 4 + 1.5 + 1, away: 1.5 + 2 });
  });

  it("counts a forfeit win against an empty seat for the side that was there, nothing for a double forfeit or an open board", () => {
    expect(berlinMatchCount(match("A", "B", ["+", "-", "x", "open"]).boardPairings, 4)).toEqual({ home: 4, away: 3 });
  });

  it("is the knockout Berlin count of the same match (one shared definition)", () => {
    const m = match("A", "B", ["W", "D", "L", "-"]);
    const one = berlinMatchCount(m.boardPairings, 4);
    expect(berlinCount([{ ...m, koBracketSlot: 1 }], 1, "A", 4)).toEqual({ a: one.home, b: one.away });
  });
});

/** The Berlin count over every match (`allMatches`; without it TEAM_BERLIN counts the direct encounters, SVW WTO § 15 (2)). */
const ALL = { allMatches: true };

describe("TEAM_BERLIN { allMatches } (calculateTeamBerlin)", () => {
  it("is registered and offered for team tournaments", () => {
    expect(teamTiebreakRegistry.TEAM_BERLIN).toBe(calculateTeamBerlin);
    expect(TEAM_TIEBREAK_TYPES).toContain("TEAM_BERLIN");
  });

  it("sums the Berlin count over all of a team's matches, home and away", () => {
    const ctx = ctxOf([team("A", 1), team("B", 2), team("C", 3)], [
      [match("A", "B", ["W", "W", "L", "D"])], // A 4+3+0.5, B 2+0.5
      [match("C", "A", ["L", "D", "W", "W"])], // A 4+1.5, C 1.5+2+1
      [match("B", "C", ["D", "D", "D", "D"])], // 5 each
    ]);
    expect(calculateTeamBerlin(ctx, "A", ALL)).toBe(7.5 + 5.5);
    expect(calculateTeamBerlin(ctx, "B", ALL)).toBe(2.5 + 5);
    expect(calculateTeamBerlin(ctx, "C", ALL)).toBe(4.5 + 5);
  });

  it("is 0 for a team without opponents (no rounds, or only a bye)", () => {
    expect(calculateTeamBerlin(ctxOf([team("A", 1)], []), "A", ALL)).toBe(0);
    expect(calculateTeamBerlin(ctxOf([team("A", 1), team("B", 2)], [[bye("A"), bye("B")]]), "A", ALL)).toBe(0);
  });

  it("gives each side half of every board when all games are drawn", () => {
    const ctx = ctxOf([team("A", 1), team("B", 2)], [[match("A", "B", ["D", "D", "D", "D"])]]);
    expect(calculateTeamBerlin(ctx, "A", ALL)).toBe(5);
    expect(calculateTeamBerlin(ctx, "B", ALL)).toBe(5);
  });

  it("counts forfeit wins (a whole match not come to: 4+3+2+1) and skips byes", () => {
    const ctx = ctxOf([team("A", 1), team("B", 2), team("C", 3)], [
      [match("A", "B", ["+", "+", "+", "+"]), bye("C")],
      [match("C", "A", ["-", "x", "W", "D"])],
    ]);
    expect(calculateTeamBerlin(ctx, "A", ALL)).toBe(10 + 4 + 0.5);
    expect(calculateTeamBerlin(ctx, "B", ALL)).toBe(0);
    expect(calculateTeamBerlin(ctx, "C", ALL)).toBe(2 + 0.5);
  });

  it("keeps a withdrawn team's Berlin count of the matches it played", () => {
    const ctx = ctxOf([team("A", 1), team("B", 2, true)], [
      [match("A", "B", ["L", "D", "W", "W"])], // played: B 4 + 1.5
      [match("B", "A", ["-", "-", "-", "-"])], // B did not come
    ]);
    expect(calculateTeamBerlin(ctx, "B", ALL)).toBe(5.5);
    expect(calculateTeamBerlin(ctx, "A", ALL)).toBe(1.5 + 2 + 1 + 10);
  });

  it("breaks a tie on match points and board points in the standings", () => {
    const teams = [team("A", 2), team("B", 1)];
    const ctx = ctxOf(teams, [[match("A", "B", ["W", "D", "D", "L"])]]); // 2:2, A 4+1.5+1, B 1.5+1+1
    const { rows, tiebreakColumns } = rankTeamStandings(ctx, teams, [
      { tiebreakType: "TEAM_GAME_POINTS" },
      { tiebreakType: "TEAM_BERLIN", parameters: ALL },
    ]);
    expect(rows.map((r) => [r.teamId, r.rank])).toEqual([["A", 1], ["B", 2]]);
    expect(tiebreakColumns.map((c) => c.abbreviation)).toEqual(["GP", "BCT"]);
    // Without it the two share the place.
    const shared = rankTeamStandings(ctx, teams, [{ tiebreakType: "TEAM_GAME_POINTS" }]).rows;
    expect(shared.map((r) => r.rank)).toEqual([1, 1]);
  });

  it("separates the level pair of the real Schachbundesliga 2024/25 table (SV Deggendorf 230.5, SC Heimbach-Weis-Neuwied 208)", () => {
    const fixture = loadFixture(join(__dirname, "fixtures/real/schachbundesliga/bl-2024-25.json"));
    const { teams, rounds, settings: s } = replay(fixture, ["T16"]);
    const ctx = buildTeamContext(teams, rounds, s);
    expect(fixture.teams.find((t) => t.id === "T10")?.name).toBe("SV Deggendorf");
    expect(calculateTeamBerlin(ctx, "T10", ALL)).toBe(230.5);
    expect(calculateTeamBerlin(ctx, "T11", ALL)).toBe(208);
  });
});

describe("TEAM_BERLIN without a parameter: the direct encounters (SVW WTO § 15 (2), finding F5)", () => {
  // A and B level on MP (2 each) and BP; A beat B 2.5:1.5 on the top boards,
  // B scored its Berlin count against C.
  const teams = [team("A", 1), team("B", 2), team("C", 3)];
  const rounds = [
    [match("A", "B", ["W", "W", "L", "D"]), bye("C")],
    [match("B", "C", ["W", "W", "W", "W"]), bye("A")],
    [match("C", "A", ["L", "L", "L", "W"]), bye("B")],
  ];

  it("counts only the matches against the other teams of the tie group", () => {
    const ctx = ctxOf(teams, rounds);
    expect(calculateTeamBerlin(ctx, "A", { directEncounterOnly: true, groupTeamIds: ["A", "B"] })).toBe(4 + 3 + 0.5);
    expect(calculateTeamBerlin(ctx, "B", { directEncounterOnly: true, groupTeamIds: ["A", "B"] })).toBe(2 + 0.5);
    // Without the parameter: every match.
    // Without a parameter the same (the WTO meaning; `directEncounterOnly` is a no-op alias) …
    expect(calculateTeamBerlin(ctx, "A", { groupTeamIds: ["A", "B"] })).toBe(4 + 3 + 0.5);
    // … and `allMatches` counts every match, the tie group ignored.
    expect(calculateTeamBerlin(ctx, "B", { allMatches: true, groupTeamIds: ["A", "B"] })).toBe(2.5 + 10);
  });

  it("the ranking passes the tie group to it, as to the direct encounter", () => {
    // A and B level on 2 MP (A beat B), C on 4, D on 0; byes are worth nothing.
    const four = [team("A", 1), team("B", 2), team("C", 3), team("D", 4)];
    const ctx = ctxOf(four, [
      [match("A", "B", ["W", "W", "L", "D"]), match("C", "D", ["W", "W", "W", "W"])],
      [match("B", "D", ["W", "W", "W", "W"]), bye("A"), bye("C")],
      [match("C", "D", ["W", "W", "W", "W"]), bye("A"), bye("B")],
    ]);
    const all = rankTeamStandings(ctx, four, [{ tiebreakType: "TEAM_BERLIN", parameters: { allMatches: true } }]);
    const direct = rankTeamStandings(ctx, four, [{ tiebreakType: "TEAM_BERLIN" }]);
    // All matches: B's 10 against D put it ahead of A; direct encounters only: A (7.5 : 2.5).
    expect(all.rows.map((r) => r.teamId)).toEqual(["C", "B", "A", "D"]);
    expect(direct.rows.map((r) => r.teamId)).toEqual(["C", "A", "B", "D"]);
    expect(direct.rows.find((r) => r.teamId === "A")?.tiebreaks[0].value).toBe(7.5);
  });

  it("review finding 7: separates the group only when every pair met, equally often", () => {
    // Mid-season: A met B and C, B and C not yet → nobody separated.
    const ctx = ctxOf(teams, [[match("A", "B", ["W", "W", "L", "D"]), bye("C")], [match("C", "A", ["L", "L", "L", "W"]), bye("B")]]);
    const group = { directEncounterOnly: true, groupTeamIds: ["A", "B", "C"] };
    expect(["A", "B", "C"].map((id) => calculateTeamBerlin(ctx, id, group))).toEqual([0, 0, 0]);
    // A double round robin in its second leg: A–B twice, the others once → nobody separated.
    const second = ctxOf(teams, [...rounds, [match("B", "A", ["W", "W", "W", "W"]), bye("C")]]);
    expect(["A", "B", "C"].map((id) => calculateTeamBerlin(second, id, group))).toEqual([0, 0, 0]);
    // Every pair once: counted.
    const full = ctxOf(teams, rounds);
    expect(calculateTeamBerlin(full, "A", group)).toBeGreaterThan(0);
  });
});
