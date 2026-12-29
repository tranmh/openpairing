import { describe, it, expect, vi, beforeEach } from "vitest";
import { calculateStandings } from "../calculator";
import { db } from "@/lib/db";
import type { GameResult } from "@/generated/prisma/client";

/**
 * Regression tests for the DIRECT_ENCOUNTER tie-group formation.
 *
 * Root cause: compareStandings ends with the `startingRank` fallback. Starting
 * ranks are unique, so the comparator never returned 0 for two distinct
 * players — groupByCurrentValues only ever produced singleton groups, and
 * calculateDirectEncounter returns 0 for groups < 2. Result: DIRECT_ENCOUNTER
 * was a permanent no-op and standings fell back to seed order.
 *
 * Grouping (and shared-rank equality) must compare score + already-computed
 * tiebreak values ONLY; the seed fallback stays for display ordering.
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

function makePlayer(id: string, startingRank: number) {
  return {
    id,
    name: `Player ${startingRank}`,
    active: true,
    ratingNational: 2100 - startingRank * 50,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    startingRank,
    rankCorrection: null,
    pointsAdd: null,
    dwzIndex: null,
    kFactor: null,
    birthDate: null,
  };
}

function pairing(
  whitePlayerId: string,
  blackPlayerId: string,
  result: GameResult,
) {
  return { whitePlayerId, blackPlayerId, result };
}

function setupDb(
  rounds: { roundNumber: number; pairings: ReturnType<typeof pairing>[] }[],
  tiebreakConfigs: { tiebreakType: string; priority: number }[],
  playerIds: [string, number][] = [
    ["p1", 1],
    ["p2", 2],
    ["p3", 3],
    ["p4", 4],
  ],
) {
  mockedDb.tournament.findUnique.mockResolvedValue({
    pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    dateFrom: new Date("2026-01-01"),
    unratedHandling: "ESTIMATE_REQUIRED",
    unratedDefaultRating: null,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
  mockedDb.player.findMany.mockResolvedValue(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    playerIds.map(([id, rank]) => makePlayer(id, rank)) as any,
  );
  mockedDb.round.findMany.mockResolvedValue(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rounds.map((r) => ({ ...r, status: "COMPLETED" })) as any,
  );
  mockedDb.tiebreakConfig.findMany.mockResolvedValue(
    tiebreakConfigs.map((c, i) => ({
      id: `tb${i}`,
      tournamentId: "t1",
      tiebreakType: c.tiebreakType,
      priority: c.priority,
      parameters: {},
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    })) as any,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("DIRECT_ENCOUNTER tie-group formation (calculateStandings)", () => {
  it("breaks a two-way tie on score + Buchholz via head-to-head result", async () => {
    // Round-robin, 4 players:
    //   p3: beat p2, drew p1, drew p4  -> 2.0
    //   p2: lost p3, beat p4, beat p1  -> 2.0
    //   p1: drew p3, beat p4, lost p2  -> 1.5
    //   p4: drew p3, lost p1, lost p2  -> 0.5
    // Buchholz p2 = p3+p4+p1 = 4, Buchholz p3 = p2+p1+p4 = 4 -> still tied.
    // p3 beat p2 head-to-head -> DIRECT_ENCOUNTER must put p3 above p2.
    setupDb(
      [
        {
          roundNumber: 1,
          pairings: [
            pairing("p3", "p2", "WHITE_WIN"),
            pairing("p1", "p4", "WHITE_WIN"),
          ],
        },
        {
          roundNumber: 2,
          pairings: [
            pairing("p2", "p4", "WHITE_WIN"),
            pairing("p3", "p1", "DRAW"),
          ],
        },
        {
          roundNumber: 3,
          pairings: [
            pairing("p2", "p1", "WHITE_WIN"),
            pairing("p3", "p4", "DRAW"),
          ],
        },
      ],
      [
        { tiebreakType: "BUCHHOLZ", priority: 1 },
        { tiebreakType: "DIRECT_ENCOUNTER", priority: 2 },
      ],
    );

    const result = await calculateStandings("t1");

    const p2 = result.rows.find((r) => r.playerId === "p2")!;
    const p3 = result.rows.find((r) => r.playerId === "p3")!;

    // Sanity: genuinely tied on score and Buchholz.
    expect(p2.score).toBe(2);
    expect(p3.score).toBe(2);
    expect(p2.tiebreaks[0].value).toBe(p3.tiebreaks[0].value);

    // DE must be computed within the tied pair, not zeroed by singleton groups.
    const deP3 = p3.tiebreaks.find((t) => t.type === "DIRECT_ENCOUNTER")!;
    const deP2 = p2.tiebreaks.find((t) => t.type === "DIRECT_ENCOUNTER")!;
    expect(deP3.value).toBe(1);
    expect(deP2.value).toBe(0);

    // p3 (seed 3) above p2 (seed 2) despite the seed fallback.
    expect(result.rows.map((r) => r.playerId)).toEqual(["p3", "p2", "p1", "p4"]);
    expect(p3.rank).toBe(1);
    expect(p2.rank).toBe(2);
  });

  it("forms a three-way tie group (circular results: 1 point each, nobody separated, DE = 0)", async () => {
    // p1 beat p3, p2 beat p1, p3 beat p2; all beat/lost symmetric vs p4:
    //   p1 = p2 = p3 = 2.0, p4 = 0, Buchholz p1 = p2 = p3 = 4.
    // Separate standings of the trio (C.07 art. 6.2): 1 point each, so direct
    // encounter ranks nobody ahead of anybody -> the value is 0 for all three.
    setupDb(
      [
        {
          roundNumber: 1,
          pairings: [
            pairing("p3", "p2", "WHITE_WIN"),
            pairing("p1", "p4", "WHITE_WIN"),
          ],
        },
        {
          roundNumber: 2,
          pairings: [
            pairing("p2", "p4", "WHITE_WIN"),
            pairing("p3", "p1", "BLACK_WIN"),
          ],
        },
        {
          roundNumber: 3,
          pairings: [
            pairing("p2", "p1", "WHITE_WIN"),
            pairing("p4", "p3", "BLACK_WIN"),
          ],
        },
      ],
      [
        { tiebreakType: "BUCHHOLZ", priority: 1 },
        { tiebreakType: "DIRECT_ENCOUNTER", priority: 2 },
      ],
    );

    const result = await calculateStandings("t1");

    for (const id of ["p1", "p2", "p3"]) {
      const row = result.rows.find((r) => r.playerId === id)!;
      const de = row.tiebreaks.find((t) => t.type === "DIRECT_ENCOUNTER")!;
      expect(de.value).toBe(0);
    }

    // Fully tied after all tiebreaks -> the trio shares rank 1, p4 is rank 4.
    const ranks = new Map(result.rows.map((r) => [r.playerId, r.rank]));
    expect(ranks.get("p1")).toBe(1);
    expect(ranks.get("p2")).toBe(1);
    expect(ranks.get("p3")).toBe(1);
    expect(ranks.get("p4")).toBe(4);
  });

  it("players equal on score and every tiebreak value share the same rank", async () => {
    // p1 and p2 draw; p3 and p4 draw. p1/p2 both 0.5 with equal Buchholz.
    setupDb(
      [
        {
          roundNumber: 1,
          pairings: [
            pairing("p1", "p2", "DRAW"),
            pairing("p3", "p4", "DRAW"),
          ],
        },
      ],
      [{ tiebreakType: "BUCHHOLZ", priority: 1 }],
    );

    const result = await calculateStandings("t1");

    // All four are fully tied (0.5 points, identical Buchholz).
    expect(result.rows.every((r) => r.rank === 1)).toBe(true);
    // Display order still falls back to seed.
    expect(result.rows.map((r) => r.playerId)).toEqual(["p1", "p2", "p3", "p4"]);
  });
});
