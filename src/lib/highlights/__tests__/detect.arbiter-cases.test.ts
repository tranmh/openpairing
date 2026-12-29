/**
 * Highlights shown on the public landing after a confirmed result: an
 * arbiter must never see a "5-game win streak" badge for a player who lost
 * the four games before (a raw BLACK_WIN is that player's loss when they had
 * White).
 */
import { describe, it, expect } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import { detectHighlights, priorResultsForPlayer, type PriorGameRow } from "../detect";

const base = {
  playerRating: 1600,
  opponentRating: 1600,
  playerWon: true,
  sameClub: false,
  roundNumber: 5,
  totalRounds: 9,
  priorResults: [] as GameResult[],
  isOnlyTeamWin: false,
};
const types = (prior: GameResult[], over: Partial<typeof base> = {}) =>
  detectHighlights({ ...base, ...over, priorResults: prior }).map((h) => h.type);

const row = (roundNumber: number, result: GameResult, white: boolean, me = "me"): PriorGameRow => ({
  roundNumber,
  result,
  whitePlayerId: white ? me : "opp",
});

describe("priorResultsForPlayer — results from the player's side", () => {
  it.each([
    ["WHITE_WIN", true, "WHITE_WIN"],
    ["WHITE_WIN", false, "ZERO_POINT_BYE"],
    ["BLACK_WIN", true, "ZERO_POINT_BYE"],
    ["BLACK_WIN", false, "WHITE_WIN"],
    ["WHITE_WIN_FORFEIT", true, "WHITE_WIN_FORFEIT"],
    ["WHITE_WIN_FORFEIT", false, "ZERO_POINT_BYE"],
    ["BLACK_WIN_FORFEIT", true, "ZERO_POINT_BYE"],
    ["BLACK_WIN_FORFEIT", false, "WHITE_WIN_FORFEIT"],
    ["DRAW", true, "DRAW"],
    ["DRAW", false, "DRAW"],
    ["DOUBLE_FORFEIT", true, "DOUBLE_FORFEIT"],
    ["BYE", true, "BYE"],
    ["HALF_POINT_BYE", true, "HALF_POINT_BYE"],
    ["ZERO_POINT_BYE", true, "ZERO_POINT_BYE"],
    ["NOT_PLAYED", false, "NOT_PLAYED"],
  ] as const)("%s with %s=white → %s", (result, white, expected) => {
    expect(priorResultsForPlayer([row(1, result, white)], "me", 2)).toEqual([expected]);
  });

  it("rounds are ordered by number (team boards appended after individual games)", () => {
    const rows = [row(3, "WHITE_WIN", true), row(1, "BLACK_WIN", true), row(2, "DRAW", false)];
    expect(priorResultsForPlayer(rows, "me", 4)).toEqual(["ZERO_POINT_BYE", "DRAW", "WHITE_WIN"]);
  });

  it("the current and later rounds are left out (a result confirmed late for round 2)", () => {
    const rows = [row(1, "WHITE_WIN", true), row(2, "WHITE_WIN", true), row(3, "WHITE_WIN", true)];
    expect(priorResultsForPlayer(rows, "me", 2)).toEqual(["WHITE_WIN"]);
  });

  it("round 1: nothing before", () => {
    expect(priorResultsForPlayer([row(1, "WHITE_WIN", true)], "me", 1)).toEqual([]);
  });
});

describe("streaks and the undefeated half from real game rows", () => {
  it("four losses with White before a win: no streak (raw rows would have claimed STREAK_5)", () => {
    const rows = [1, 2, 3, 4].map((n) => row(n, "BLACK_WIN", true));
    expect(types(rows.map((r) => r.result))).toContain("STREAK_5"); // the defect, on raw rows
    expect(types(priorResultsForPlayer(rows, "me", 5))).not.toContain("STREAK_5");
    expect(types(priorResultsForPlayer(rows, "me", 5))).not.toContain("STREAK_3");
  });

  it("four wins with Black before a win: STREAK_5 of length 5", () => {
    const rows = [1, 2, 3, 4].map((n) => row(n, "BLACK_WIN", false));
    const out = detectHighlights({ ...base, priorResults: priorResultsForPlayer(rows, "me", 5) });
    expect(out.find((h) => h.type === "STREAK_5")?.payload).toEqual({ length: 5 });
  });

  it("two wins, a draw, then two wins: STREAK_3 (draw breaks)", () => {
    const rows = [row(1, "WHITE_WIN", true), row(2, "BLACK_WIN", false), row(3, "DRAW", true), row(4, "WHITE_WIN", true), row(5, "BLACK_WIN", false)];
    const out = detectHighlights({ ...base, roundNumber: 6, priorResults: priorResultsForPlayer(rows, "me", 6) });
    expect(out.find((h) => h.type === "STREAK_3")?.payload).toEqual({ length: 3 });
  });

  it("a forfeit win counts towards the streak", () => {
    const rows = [row(1, "WHITE_WIN_FORFEIT", true), row(2, "BLACK_WIN_FORFEIT", false)];
    expect(types(priorResultsForPlayer(rows, "me", 3), { roundNumber: 3 })).toContain("STREAK_3");
  });

  it("a full-point bye breaks the streak (it is no game won)", () => {
    const rows = [row(1, "WHITE_WIN", true), row(2, "BYE", true)];
    expect(types(priorResultsForPlayer(rows, "me", 3), { roundNumber: 3 })).not.toContain("STREAK_3");
  });

  it("PERFECT_HALF at round 5 of 9 after win, draw, half-point bye, win", () => {
    const rows = [row(1, "WHITE_WIN", true), row(2, "DRAW", false), row(3, "HALF_POINT_BYE", true), row(4, "BLACK_WIN", false)];
    expect(types(priorResultsForPlayer(rows, "me", 5))).toContain("PERFECT_HALF");
  });

  it("no PERFECT_HALF after a loss with Black in round 2 (raw WHITE_WIN would have counted as a win)", () => {
    const rows = [row(1, "WHITE_WIN", true), row(2, "WHITE_WIN", false), row(3, "DRAW", true), row(4, "DRAW", true)];
    expect(types(rows.map((r) => r.result))).toContain("PERFECT_HALF"); // the defect, on raw rows
    expect(types(priorResultsForPlayer(rows, "me", 5))).not.toContain("PERFECT_HALF");
  });

  it("no PERFECT_HALF after a forfeit loss", () => {
    const rows = [row(1, "BLACK_WIN_FORFEIT", true)];
    expect(types(priorResultsForPlayer(rows, "me", 2), { roundNumber: 2, totalRounds: 3 })).not.toContain("PERFECT_HALF");
  });

  it("no PERFECT_HALF after a double forfeit", () => {
    expect(types(["DOUBLE_FORFEIT"], { roundNumber: 2, totalRounds: 3 })).not.toContain("PERFECT_HALF");
  });
});

describe("detectHighlights — boundaries an arbiter meets", () => {
  it.each([
    [1, 1],
    [2, 1],
    [3, 2],
    [7, 4],
    [9, 5],
  ])("in a %i-round event the half falls on round %i", (total, half) => {
    expect(types([], { totalRounds: total, roundNumber: half })).toContain("PERFECT_HALF");
    if (half > 1) expect(types([], { totalRounds: total, roundNumber: half - 1 })).not.toContain("PERFECT_HALF");
  });

  it("a single-round event: winning round 1 is the perfect half", () => {
    expect(detectHighlights({ ...base, roundNumber: 1, totalRounds: 1 }).find((h) => h.type === "PERFECT_HALF")?.payload).toEqual({ round: 1 });
  });

  it("an unrated opponent (0) is never a giant", () => {
    expect(types([], { opponentRating: 0, playerRating: 1200 })).not.toContain("GIANT_SLAYER");
  });

  it("an unrated winner (0) against a 300+ opponent is an upset", () => {
    expect(types([], { opponentRating: 300, playerRating: 0 })).toContain("UPSET_GIANT_SLAYER");
  });

  it("the club derby and board hero can come together with a slayer badge", () => {
    expect(types([], { sameClub: true, isOnlyTeamWin: true, opponentRating: 1800, roundNumber: 3 })).toEqual([
      "GIANT_SLAYER",
      "CLUB_DERBY",
      "BOARD_HERO",
    ]);
  });

  it("a draw or loss produces nothing at all, not even the derby", () => {
    expect(types(["WHITE_WIN", "WHITE_WIN"], { playerWon: false, sameClub: true, isOnlyTeamWin: true })).toEqual([]);
  });
});
