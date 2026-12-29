// src/lib/reports/__tests__/report-data.test.ts
// The report data the reports page and the Excel export share
// (src/lib/reports/report-data.ts). End-to-end parity of the two surfaces:
// src/app/api/tournaments/[id]/export/__tests__/excel-html-parity.test.tsx.
import { describe, it, expect } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import type { PlayerNormEligibility } from "@/lib/fide/title-norm";
import {
  achievedNormLabel,
  arbiterReportCounts,
  buildNormEligibilities,
  buildPlayerCards,
  normAchievers,
  sortNormEligibilities,
  type PlayerCardPlayer,
} from "../report-data";

function player(id: string, over: Partial<PlayerCardPlayer> = {}): PlayerCardPlayer {
  return {
    id,
    name: `Player ${id}`,
    title: null,
    ratingNational: 1800,
    ratingInternational: 2000,
    dwzIndex: null,
    fideId: null,
    nationalId: null,
    federation: "GER",
    club: null,
    sex: "m",
    active: true,
    birthDate: null,
    startingRank: 1,
    ...over,
  };
}

const ROSTER = [
  player("a", { sex: "w", startingRank: 1 }),
  player("b", { ratingInternational: 2400, title: "IM", federation: "FRA", startingRank: 2 }),
  player("c", { ratingInternational: 2300, active: false, startingRank: 3 }),
  player("d", { startingRank: 4 }),
  // Withdrew before round 1: never paired, never listed.
  player("e", { active: false, startingRank: 5 }),
];
const byId = new Map(ROSTER.map((p) => [p.id, p]));

function game(white: string, black: string | null, result: GameResult) {
  const w = byId.get(white)!;
  const b = black ? byId.get(black)! : null;
  return {
    whitePlayerId: white,
    blackPlayerId: black,
    result,
    whitePlayer: { name: w.name, ratingInternational: w.ratingInternational },
    blackPlayer: b ? { name: b.name, ratingInternational: b.ratingInternational } : null,
  };
}

describe("buildNormEligibilities", () => {
  const completed = [
    { roundNumber: 1, pairings: [game("a", "b", "WHITE_WIN"), game("d", null, "BYE")] },
    { roundNumber: 2, pairings: [game("c", "a", "DRAW"), game("b", "d", "BLACK_WIN_FORFEIT")] },
    { roundNumber: 3, pairings: [game("a", "d", "NOT_PLAYED")] },
  ];

  it("lists active players and withdrawn players who played; scores played games only", () => {
    const result = buildNormEligibilities(ROSTER, completed);
    expect(result.map((e) => e.playerId)).toEqual(["a", "b", "c", "d"]);
    const [a, b, c, d] = result;
    // a: win vs b + draw vs the withdrawn c; NOT_PLAYED ignored.
    expect(a).toMatchObject({ score: 1.5, gameCount: 2 });
    expect(a.norms.map((n) => n.normType)).toEqual(["GM", "IM", "WGM", "WIM"]);
    expect(b).toMatchObject({ score: 0, gameCount: 1 });
    expect(c).toMatchObject({ score: 0.5, gameCount: 1 });
    // d: a bye and a forfeit win are no norm games and score nothing here.
    expect(d).toMatchObject({ score: 0, gameCount: 0 });
  });

  it("reads round.pairings only, so a team round contributes nothing", () => {
    const [a] = buildNormEligibilities(ROSTER, [{ pairings: [] }]);
    expect(a).toMatchObject({ playerId: "a", score: 0, gameCount: 0 });
  });
});

describe("sortNormEligibilities / normAchievers / achievedNormLabel", () => {
  const entry = (id: string, achieved: boolean[], perf: number): PlayerNormEligibility => ({
    playerName: id,
    playerId: id,
    fideRating: 2000,
    score: 0,
    gameCount: 0,
    norms: (["GM", "IM", "WGM", "WIM"] as const).slice(0, achieved.length).map((normType, i) => ({
      normType,
      achieved: achieved[i],
      performanceRating: perf,
      checks: [],
    })),
  });

  it("puts achievers first, then sorts by performance descending, in place", () => {
    const list = [entry("low", [false, false], 2100), entry("ach", [false, true], 2000), entry("high", [false, false], 2500)];
    const sorted = sortNormEligibilities(list);
    expect(sorted).toBe(list);
    expect(sorted.map((e) => e.playerId)).toEqual(["ach", "high", "low"]);
  });

  it("keeps the achievers in input order and labels every achieved norm", () => {
    const list = [entry("x", [false, false], 2100), entry("y", [false, true, true, true], 2450)];
    expect(normAchievers(list).map((e) => e.playerId)).toEqual(["y"]);
    expect(achievedNormLabel(list[1])).toBe("IM, WGM, WIM");
  });
});

describe("buildPlayerCards", () => {
  const rounds = [
    { roundNumber: 1, pairings: [game("a", "b", "WHITE_WIN"), game("c", "d", "DRAW")] },
    { roundNumber: 2, pairings: [game("c", "a", "WHITE_WIN_FORFEIT")] },
    { roundNumber: 3, pairings: [game("b", null, "BYE")] },
    // Not played yet: a pending game and a bye that is already set.
    { roundNumber: 4, pairings: [game("a", "b", "NOT_PLAYED"), game("d", null, "HALF_POINT_BYE")] },
  ];

  it("lists active players and withdrawn players who appear in a pairing", () => {
    const cards = buildPlayerCards(ROSTER, rounds, false);
    expect(cards.map((c) => c.name)).toEqual(["Player a", "Player b", "Player c", "Player d"]);
  });

  it("shows every pairing of every round and no row for an unpaired round", () => {
    const [a, b, , d] = buildPlayerCards(ROSTER, rounds, false);
    expect(a.rounds).toEqual([
      { roundNumber: 1, opponentName: "Player b", opponentRating: 2400, color: "W", result: "WHITE_WIN" },
      { roundNumber: 2, opponentName: "Player c", opponentRating: 2300, color: "B", result: "WHITE_WIN_FORFEIT" },
      { roundNumber: 4, opponentName: "Player b", opponentRating: 2400, color: "W", result: "NOT_PLAYED" },
    ]);
    // Total over entered results; the forfeit loss is a game without rating figures.
    expect(a).toMatchObject({ totalScore: 1, gameCount: 2, norms: null });
    expect(b.rounds.map((r) => r.roundNumber)).toEqual([1, 3, 4]);
    expect(b).toMatchObject({ totalScore: 1, gameCount: 2 });
    // The bye of the unplayed round already counts.
    expect(d).toMatchObject({ totalScore: 1, gameCount: 2 });
  });

  it("adds the norm check when the tournament is FIDE-rated", () => {
    const [a] = buildPlayerCards(ROSTER, rounds, true);
    expect(a.norms?.map((n) => n.normType)).toEqual(["GM", "IM", "WGM", "WIM"]);
  });
});

describe("arbiterReportCounts", () => {
  it("counts every registered player and the FIDE-rated ones", () => {
    expect(arbiterReportCounts(ROSTER)).toEqual({ playerCount: 5, fideRatedCount: 5 });
    expect(arbiterReportCounts([{ ratingInternational: 0 }, { ratingInternational: 1500 }])).toEqual({
      playerCount: 2,
      fideRatedCount: 1,
    });
  });
});
