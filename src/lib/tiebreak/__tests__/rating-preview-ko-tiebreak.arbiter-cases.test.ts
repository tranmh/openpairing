import { describe, it, expect, vi, beforeEach } from "vitest";
import { calculateStandings } from "../calculator";
import { db } from "@/lib/db";

/**
 * D6 / A20: the standings' DWZ / Elo preview leaves knockout tiebreak games
 * (rapid / blitz / Armageddon sub-rounds, `koTiebreakStage` set) out, as the
 * player-page preview and the DWZ export do (Wertungsordnung 4.2.2 /
 * 4.2.4.4). The score still counts them.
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

function player(id: string, rank: number, rating: number) {
  return {
    id,
    name: `Player ${rank}`,
    active: true,
    ratingNational: rating,
    ratingInternational: rating,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    startingRank: rank,
    rankCorrection: null,
    pointsAdd: null,
    dwzIndex: 5,
    kFactor: 20,
    birthDate: null,
  };
}

function setup(tiebreakStage: string | null) {
  mockedDb.tournament.findUnique.mockResolvedValue({
    type: "KNOCKOUT",
    pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    dateFrom: new Date("2026-01-01"),
    unratedHandling: "ESTIMATE_REQUIRED",
    unratedDefaultRating: null,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
  mockedDb.player.findMany.mockResolvedValue([player("p1", 1, 2000), player("p2", 2, 2000)] as unknown as never[]);
  mockedDb.round.findMany.mockResolvedValue([
    {
      roundNumber: 1,
      status: "COMPLETED",
      koTiebreakStage: null,
      pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" }],
    },
    {
      roundNumber: 2,
      status: "COMPLETED",
      koTiebreakStage: tiebreakStage,
      pairings: [{ whitePlayerId: "p2", blackPlayerId: "p1", result: "BLACK_WIN" }],
    },
  ] as unknown as never[]);
  mockedDb.tiebreakConfig.findMany.mockResolvedValue([] as unknown as never[]);
}

beforeEach(() => vi.clearAllMocks());

describe("standings rating preview: knockout tiebreak games are not rated (A20)", () => {
  it("an Armageddon game after a drawn match: counted in the score, not in the DWZ / Elo preview", async () => {
    setup("ARMAGEDDON");
    const { rows } = await calculateStandings("t1");
    const p1 = rows.find((r) => r.playerId === "p1")!;
    expect(p1.score).toBe(1.5);
    // Only the drawn game between two 2000s: no change.
    expect(p1.dwz?.gamesCounted).toBe(1);
    expect(p1.dwz?.delta).toBe(0);
    expect(p1.elo?.gamesCounted).toBe(1);
  });

  it("the same second game as a regular round counts in the preview", async () => {
    setup(null);
    const { rows } = await calculateStandings("t1");
    const p1 = rows.find((r) => r.playerId === "p1")!;
    expect(p1.dwz?.gamesCounted).toBe(2);
    expect(p1.dwz?.delta).toBeGreaterThan(0);
    expect(p1.elo?.gamesCounted).toBe(2);
  });
});
