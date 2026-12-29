// Direct coverage for src/lib/dwz/loader.ts (audit batch 07 GAP file).
// The loader joins individual Pairings + team BoardPairings for one player,
// maps them to OpponentGame/EloGame rows, and runs both preview calculators.
// db is mocked following the sibling pattern (rating-lists/__tests__/dwz-sync).

import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    player: { findFirst: vi.fn() },
    tournament: { findUnique: vi.fn() },
    pairing: { findMany: vi.fn() },
    boardPairing: { findMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { loadPlayerDwzHistory } from "../loader";

/* eslint-disable @typescript-eslint/no-explicit-any */
const mockPlayer = db.player.findFirst as any;
const mockTournament = db.tournament.findUnique as any;
const mockPairings = db.pairing.findMany as any;
const mockBoardPairings = db.boardPairing.findMany as any;
/* eslint-enable @typescript-eslint/no-explicit-any */

function playerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    name: "Testspieler, Tim",
    ratingNational: 1520,
    ratingNationalAtStart: 1500,
    ratingInternational: 1610,
    ratingInternationalAtStart: 1600,
    kFactor: 20,
    dwzIndex: 20,
    birthDate: new Date("1990-01-01T00:00:00Z"),
    ...overrides,
  };
}

function opponentSelect(overrides: Record<string, unknown> = {}) {
  return {
    name: "Gegner, Gerd",
    ratingNational: 1650,
    ratingNationalAtStart: 1600,
    ratingInternational: 1710,
    ratingInternationalAtStart: 1700,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockTournament.mockResolvedValue({
    dateFrom: new Date("2026-06-01T00:00:00Z"),
    sortingDisplay: "NATIONAL_RATING",
  });
  mockPairings.mockResolvedValue([]);
  mockBoardPairings.mockResolvedValue([]);
});

describe("loadPlayerDwzHistory — guards", () => {
  it("returns null when the player is not in the tournament (no game queries)", async () => {
    mockPlayer.mockResolvedValue(null);
    const payload = await loadPlayerDwzHistory("t1", "ghost");
    expect(payload).toBeNull();
    expect(mockPairings).not.toHaveBeenCalled();
    expect(mockBoardPairings).not.toHaveBeenCalled();
  });

  it("scopes the player lookup to the tournament", async () => {
    mockPlayer.mockResolvedValue(null);
    await loadPlayerDwzHistory("t1", "p1");
    expect(mockPlayer).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "p1", tournamentId: "t1" },
      }),
    );
  });
});

describe("loadPlayerDwzHistory — merge, mapping and frozen ratings", () => {
  it("merges individual + board pairings, sorted by round, with frozen-at-start opponent ratings", async () => {
    mockPlayer.mockResolvedValue(playerRow());
    // Round 2: individual pairing, player is BLACK and wins.
    mockPairings.mockResolvedValue([
      {
        result: "BLACK_WIN",
        whitePlayerId: "opp1",
        blackPlayerId: "p1",
        round: { roundNumber: 2 },
        whitePlayer: opponentSelect(),
        blackPlayer: null,
      },
    ]);
    // Round 1: team board pairing, player is WHITE and draws vs a live-only
    // rated opponent (atStart null → falls back to live 1400).
    mockBoardPairings.mockResolvedValue([
      {
        result: "DRAW",
        whitePlayerId: "p1",
        blackPlayerId: "opp2",
        teamPairing: { round: { roundNumber: 1 } },
        whitePlayer: null,
        blackPlayer: opponentSelect({
          name: "Board, Bernd",
          ratingNationalAtStart: null,
          ratingNational: 1400,
          ratingInternationalAtStart: null,
          ratingInternational: 1450,
        }),
      },
    ]);

    const payload = await loadPlayerDwzHistory("t1", "p1");
    expect(payload).not.toBeNull();

    // Player Ro comes from the frozen start rating (1500), not live (1520).
    expect(payload!.player.ratingOld).toBe(1500);
    expect(payload!.player.indexOld).toBe(20);
    // Age at tournament start (2026-06-01) for a 1990-01-01 birth date.
    expect(payload!.player.age).toBe(36);

    // rawGames sorted ascending by round; board pairing first.
    expect(payload!.rawGames.map((g) => g.roundNumber)).toEqual([1, 2]);
    expect(payload!.rawGames[0]).toMatchObject({
      opponentId: "opp2",
      opponentName: "Board, Bernd",
      opponentRating: 1400, // live fallback
      opponentRatingInt: 1450,
      isWhite: true,
      result: "DRAW",
    });
    expect(payload!.rawGames[1]).toMatchObject({
      opponentId: "opp1",
      opponentName: "Gegner, Gerd",
      opponentRating: 1600, // frozen start preferred over live 1650
      opponentRatingInt: 1700,
      isWhite: false,
      result: "BLACK_WIN",
    });

    // Hand-derived final snapshot: W = 1.5 (draw + win), We = We(1500,1400) +
    // We(1500,1600) = 1.0 exactly (symmetric ±100), E0 = 1.5^4 + 15 = 20.0625
    // → E = 20, ΔR = 800·0.5/(20+2) = 18.18 → 1518.
    const finalSnap = payload!.history[1].snapshot!;
    expect(finalSnap.gamesCounted).toBe(2);
    expect(finalSnap.W).toBeCloseTo(1.5, 9);
    expect(finalSnap.We).toBeCloseTo(1.0, 9);
    expect(finalSnap.E).toBe(20);
    expect(finalSnap.ratingNew).toBe(1518);
    expect(finalSnap.delta).toBe(18);

    // Elo side: ratingOld from the frozen international rating.
    expect(payload!.elo.ratingOld).toBe(1600);
    expect(payload!.elo.history).toHaveLength(2);

    expect(payload!.ratingPreviewOrder).toBe("DWZ_FIRST");
  });

  it("falls back to the live rating when the frozen snapshot is 0 (no forced first-DWZ path)", async () => {
    mockPlayer.mockResolvedValue(
      playerRow({ ratingNationalAtStart: 0, ratingNational: 1530 }),
    );
    const payload = await loadPlayerDwzHistory("t1", "p1");
    expect(payload!.player.ratingOld).toBe(1530);
  });

  it("marks a bye (null opponent) and forfeits as non-evaluable", async () => {
    mockPlayer.mockResolvedValue(playerRow());
    mockPairings.mockResolvedValue([
      {
        result: "BYE",
        whitePlayerId: "p1",
        blackPlayerId: null,
        round: { roundNumber: 1 },
        whitePlayer: null,
        blackPlayer: null,
      },
      {
        result: "WHITE_WIN_FORFEIT",
        whitePlayerId: "p1",
        blackPlayerId: "opp1",
        round: { roundNumber: 2 },
        whitePlayer: null,
        blackPlayer: opponentSelect(),
      },
      {
        result: "DRAW",
        whitePlayerId: "p1",
        blackPlayerId: "opp2",
        round: { roundNumber: 3 },
        whitePlayer: null,
        blackPlayer: opponentSelect({ name: "Dritter, Detlef" }),
      },
    ]);

    const payload = await loadPlayerDwzHistory("t1", "p1");
    // Rows exist for all three rounds…
    expect(payload!.history.map((h) => h.roundNumber)).toEqual([1, 2, 3]);
    // …but only the round-3 draw is evaluable.
    expect(payload!.history[0].snapshot).toBeNull(); // bye only → no chart point
    expect(payload!.history[2].snapshot!.gamesCounted).toBe(1);
    expect(payload!.history[2].snapshot!.W).toBeCloseTo(0.5, 9);
  });

  it("uses ELO_FIRST for international-leading sorting displays", async () => {
    mockPlayer.mockResolvedValue(playerRow());
    for (const sortingDisplay of [
      "INTERNATIONAL_RATING",
      "INTERNATIONAL_RATING_ONLY",
      "INT_THEN_NAT_RATING",
    ]) {
      mockTournament.mockResolvedValue({
        dateFrom: new Date("2026-06-01T00:00:00Z"),
        sortingDisplay,
      });
      const payload = await loadPlayerDwzHistory("t1", "p1");
      expect(payload!.ratingPreviewOrder).toBe("ELO_FIRST");
    }
  });

  it("survives a missing tournament row (DWZ_FIRST, null age from null birth date)", async () => {
    mockPlayer.mockResolvedValue(playerRow({ birthDate: null }));
    mockTournament.mockResolvedValue(null);
    const payload = await loadPlayerDwzHistory("t1", "p1");
    expect(payload!.ratingPreviewOrder).toBe("DWZ_FIRST");
    expect(payload!.player.age).toBeNull();
  });

  it("returns a null age for a birth date after the reference date (bad data guard)", async () => {
    mockPlayer.mockResolvedValue(
      playerRow({ birthDate: new Date("2030-01-01T00:00:00Z") }),
    );
    const payload = await loadPlayerDwzHistory("t1", "p1");
    expect(payload!.player.age).toBeNull();
  });
});

describe("RISK-011: NOT_PLAYED with a real opponent must be excluded (§B.1, types.ts contract)", () => {
  // types.ts documents OpponentGame.isBye as covering "BYE / HALF_POINT_BYE /
  // ZERO_POINT_BYE / NOT_PLAYED — excluded as well", but the loader's
  // isByeResult() omits NOT_PLAYED. With a non-null opponent the game then has
  // isBye=false, isForfeit=false → it is counted as an evaluable 0-point LOSS
  // in both the DWZ and Elo previews, moving visible preview deltas.
  it("a NOT_PLAYED game does not count as an evaluable loss", async () => {
    mockPlayer.mockResolvedValue(playerRow());
    mockPairings.mockResolvedValue([
      {
        result: "DRAW",
        whitePlayerId: "p1",
        blackPlayerId: "opp1",
        round: { roundNumber: 1 },
        whitePlayer: null,
        blackPlayer: opponentSelect({ ratingNationalAtStart: 1500 }),
      },
      {
        result: "NOT_PLAYED",
        whitePlayerId: "p1",
        blackPlayerId: "opp2",
        round: { roundNumber: 2 },
        whitePlayer: null,
        blackPlayer: opponentSelect({ name: "Ausfall, Axel" }),
      },
    ]);

    const payload = await loadPlayerDwzHistory("t1", "p1");
    const finalSnap = payload!.history[1].snapshot!;
    // Expected per the documented contract: only the round-1 draw is rated —
    // a draw vs an equal opponent leaves the DWZ unchanged.
    expect(finalSnap.gamesCounted).toBe(1);
    expect(finalSnap.delta).toBe(0);
  });

  it("a round whose only game is NOT_PLAYED gives no data point (fixed: no longer a played 0)", async () => {
    mockPlayer.mockResolvedValue(playerRow());
    mockPairings.mockResolvedValue([
      {
        result: "NOT_PLAYED",
        whitePlayerId: "p1",
        blackPlayerId: "opp2",
        round: { roundNumber: 1 },
        whitePlayer: null,
        blackPlayer: opponentSelect(),
      },
    ]);
    const payload = await loadPlayerDwzHistory("t1", "p1");
    // RISK-011 fixed: the unplayed game is excluded like a bye, so the
    // rated player has no evaluable game and no chart point yet.
    expect(payload!.history[0].snapshot).toBeNull();
  });
});

describe("loadPlayerDwzHistory — knockout tiebreak games are not rated (open issue A20)", () => {
  it("reads only completed rounds that are not a knockout tiebreak sub-round, as the DWZ export does", async () => {
    mockPlayer.mockResolvedValue(playerRow());
    await loadPlayerDwzHistory("t1", "p1");
    expect(mockPairings.mock.calls[0][0].where.round).toEqual({
      tournamentId: "t1",
      status: "COMPLETED",
      koTiebreakStage: null,
    });
    expect(mockBoardPairings.mock.calls[0][0].where.teamPairing.round).toEqual({
      tournamentId: "t1",
      status: "COMPLETED",
      koTiebreakStage: null,
    });
  });
});
