import { describe, it, expect, vi, beforeEach } from "vitest";
import { calculateStandings } from "../calculator";
import { db } from "@/lib/db";
import type { GameResult } from "@/generated/prisma/client";

/**
 * calculateStandings and a withdrawn player's byes / forfeits (Altbach
 * FINDING-22, tiebreak/withdrawal.ts): the points scored before the
 * withdrawal stay — in every table, "after round N" included.
 */

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    player: { findMany: vi.fn() },
    round: { findMany: vi.fn() },
    tiebreakConfig: { findMany: vi.fn() },
  },
}));

const mockedDb = vi.mocked(db, { partial: true, deep: true });

const player = (id: string, startingRank: number, active = true) => ({
  id,
  name: id,
  active,
  ratingNational: 2000 - startingRank * 10,
  ratingInternational: 0,
  ratingNationalAtStart: null,
  ratingInternationalAtStart: null,
  startingRank,
  rankCorrection: null,
  pointsAdd: null,
  dwzIndex: null,
  kFactor: null,
  birthDate: null,
});
const g = (whitePlayerId: string, blackPlayerId: string | null, result: GameResult) => ({ whitePlayerId, blackPlayerId, result });

function setup(type: string, players: ReturnType<typeof player>[]) {
  mockedDb.tournament.findUnique.mockResolvedValue({
    type,
    pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    dateFrom: new Date("2026-06-14"),
    unratedHandling: "ESTIMATE_REQUIRED",
    unratedDefaultRating: null,
  } as never);
  mockedDb.player.findMany.mockResolvedValue(players as never);
  mockedDb.tiebreakConfig.findMany.mockResolvedValue([] as never);
}

const score = (rows: { playerId: string; score: number }[], id: string) => rows.find((r) => r.playerId === id)?.score;

beforeEach(() => vi.clearAllMocks());

describe("calculateStandings — a withdrawn player's points before the withdrawal", () => {
  it("Swiss: a forfeit win of round 1 stays after the player is withdrawn (moved out)", async () => {
    setup("SWISS", [player("a", 1), player("w", 2, false), player("c", 3), player("d", 4)]);
    mockedDb.round.findMany.mockResolvedValue([
      { roundNumber: 1, status: "COMPLETED", pairingSystem: "SWISS", pairings: [g("a", "w", "BLACK_WIN_FORFEIT"), g("c", "d", "DRAW")] },
    ] as never);
    const { rows } = await calculateStandings("t1");
    expect(score(rows, "w")).toBe(1);
    expect(rows.find((r) => r.playerId === "w")?.withdrawn).toBe(true);
    // Nothing beyond the folded rounds is read.
    expect(mockedDb.round.findMany).toHaveBeenCalledTimes(1);
  });

  it("round robin: a scheduled bye after the last game credits nothing", async () => {
    setup("ROUND_ROBIN", [player("a", 1), player("b", 2), player("w", 3, false)]);
    mockedDb.round.findMany.mockResolvedValue([
      { roundNumber: 1, status: "COMPLETED", pairingSystem: "ROUND_ROBIN", pairings: [g("w", "a", "DRAW"), g("b", null, "BYE")] },
      { roundNumber: 2, status: "COMPLETED", pairingSystem: "ROUND_ROBIN", pairings: [g("a", "b", "WHITE_WIN"), g("w", null, "BYE")] },
    ] as never);
    const { rows } = await calculateStandings("t1");
    expect(score(rows, "w")).toBe(0.5);
    expect(score(rows, "b")).toBe(1);
  });

  it("round robin, standings after round 1: a bye before a later game counts, as in the full table", async () => {
    setup("ROUND_ROBIN", [player("a", 1), player("b", 2), player("w", 3, false)]);
    const all = [
      { roundNumber: 1, status: "COMPLETED", pairingSystem: "ROUND_ROBIN", pairings: [g("a", "b", "DRAW"), g("w", null, "BYE")] },
      { roundNumber: 2, status: "COMPLETED", pairingSystem: "ROUND_ROBIN", pairings: [g("w", "a", "WHITE_WIN"), g("b", null, "BYE")] },
    ];
    mockedDb.round.findMany.mockImplementation(((args: { where: { roundNumber?: { lte: number } } }) =>
      Promise.resolve(args.where.roundNumber ? all.filter((r) => r.roundNumber <= args.where.roundNumber!.lte) : all)) as never);
    const after1 = await calculateStandings("t1", 1);
    expect(score(after1.rows, "w")).toBe(1);
    const full = await calculateStandings("t1");
    expect(score(full.rows, "w")).toBe(2);
  });
});

/**
 * Open issues A18 (owner's decision 2026-12-13): a round-robin round is part
 * of "a schedule written in one go" only when the round-robin mode in effect
 * is not manual AND the round is not made by hand (some row of it was not
 * placed by hand, `isManual`). Otherwise it is read like a round paired one
 * at a time: every row of a withdrawn player counts. Mirrors the RR_TEAM
 * scenario: w draws a in round 1, holds the bye in round 2, withdraws and
 * does not come to round 3.
 */
describe("calculateStandings — round-robin rounds paired one at a time (A18)", () => {
  /** `_count`: the round's rows NOT placed by hand (what the loader counts). */
  const generated = { _count: { pairings: 2, teamPairings: 0 } };
  const handMade = { _count: { pairings: 0, teamPairings: 0 } };
  const rounds = (marker: object) => [
    { roundNumber: 1, status: "COMPLETED", pairingSystem: "ROUND_ROBIN", ...marker, pairings: [g("w", "a", "DRAW"), g("b", null, "BYE")] },
    { roundNumber: 2, status: "COMPLETED", pairingSystem: "ROUND_ROBIN", ...marker, pairings: [g("a", "b", "WHITE_WIN"), g("w", null, "BYE")] },
    {
      roundNumber: 3,
      status: "COMPLETED",
      pairingSystem: "ROUND_ROBIN",
      ...marker,
      pairings: [g("w", "b", "BLACK_WIN_FORFEIT"), g("a", null, "BYE")],
    },
  ];
  async function wScore(rrMode: string | undefined, marker: object) {
    setup("ROUND_ROBIN", [player("a", 1), player("b", 2), player("w", 3, false)]);
    mockedDb.tournament.findUnique.mockResolvedValue({
      type: "ROUND_ROBIN",
      ...(rrMode !== undefined ? { rrMode } : {}),
      pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
      sortingDisplay: "NATIONAL_RATING",
      pointsForBye: 1,
      dateFrom: new Date("2026-06-14"),
      unratedHandling: "ESTIMATE_REQUIRED",
      unratedDefaultRating: null,
    } as never);
    mockedDb.round.findMany.mockResolvedValue(rounds(marker) as never);
    const { rows } = await calculateStandings("t1");
    return score(rows, "w");
  }

  it("rrMode manual (rounds pre-filled, not made by hand): w keeps the round-2 bye — 1.5", async () => {
    expect(await wScore("manual", generated)).toBe(1.5);
  });

  it("rrMode standard, every round made by hand: w keeps the round-2 bye — 1.5", async () => {
    expect(await wScore("standard", handMade)).toBe(1.5);
  });

  it("guard — rrMode standard, generated schedule: the bye after w's last game is cut — 0.5", async () => {
    expect(await wScore("standard", generated)).toBe(0.5);
  });

  it("guard — rrMode absent: read as standard — 0.5", async () => {
    expect(await wScore(undefined, generated)).toBe(0.5);
  });

  it("the loader reads the tournament's rrMode and counts each round's rows not placed by hand", async () => {
    await wScore("standard", generated);
    const args = mockedDb.round.findMany.mock.calls[0]![0] as { include: Record<string, unknown> };
    expect(args.include._count).toEqual({
      select: { pairings: { where: { isManual: false } }, teamPairings: { where: { isManual: false } } },
    });
    expect(mockedDb.tournament.findUnique.mock.calls[0]![0]).toMatchObject({ select: { rrMode: true } });
  });
});
