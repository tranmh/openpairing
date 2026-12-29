import { describe, it, expect, vi, beforeEach } from "vitest";
import { calculateStandings } from "../calculator";
import { tiebreakRegistry } from "../registry";
import { db } from "@/lib/db";
import type { GameResult, TiebreakType } from "@/generated/prisma/client";

/**
 * Standings over a mixed history (docs/plans/arbiter-flexibility.md, Phase 3):
 * a round robin converted to Swiss after two rounds — rounds 1–2 paired by
 * Berger (an odd field: one bye per round), round 3 by Swiss (a forfeit,
 * another bye). Every tiebreak reads the games, and every registered
 * tiebreak gives a finite value for every player. The system that paired a
 * round matters only for its unplayed rounds (FIDE C.07 art. 15.2 / 16): in a
 * round-robin round the bye of the odd field adds nothing to Buchholz /
 * Sonneborn-Berger (pre-determined pairings), in a Swiss round it is a dummy
 * opponent (art. 16.4).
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

const player = (id: string, startingRank: number) => ({
  id,
  name: id,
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
});
const game = (whitePlayerId: string, blackPlayerId: string | null, result: GameResult) => ({
  whitePlayerId,
  blackPlayerId,
  result,
});

const ROUNDS = [
  // Round robin (Berger, 5 players: one bye per round).
  {
    roundNumber: 1,
    pairingSystem: "ROUND_ROBIN",
    pairings: [game("p1", "p4", "WHITE_WIN"), game("p2", "p3", "DRAW"), game("p5", null, "BYE")],
  },
  {
    roundNumber: 2,
    pairingSystem: "ROUND_ROBIN",
    pairings: [game("p5", "p1", "BLACK_WIN"), game("p3", "p4", "WHITE_WIN"), game("p2", null, "BYE")],
  },
  // Swiss after the conversion: no rematch, a forfeit, a bye.
  {
    roundNumber: 3,
    pairingSystem: "SWISS",
    pairings: [game("p1", "p3", "DRAW"), game("p2", "p5", "WHITE_WIN_FORFEIT"), game("p4", null, "BYE")],
  },
];

function setup(tiebreaks: TiebreakType[], rounds = ROUNDS) {
  mockedDb.tournament.findUnique.mockResolvedValue({
    pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    dateFrom: new Date("2026-11-01"),
    unratedHandling: "ESTIMATE_REQUIRED",
    unratedDefaultRating: null,
  } as never);
  mockedDb.player.findMany.mockResolvedValue(
    [player("p1", 1), player("p2", 2), player("p3", 3), player("p4", 4), player("p5", 5)] as never,
  );
  mockedDb.round.findMany.mockResolvedValue(rounds.map((r) => ({ ...r, status: "COMPLETED" })) as never);
  mockedDb.tiebreakConfig.findMany.mockResolvedValue(
    tiebreaks.map((tiebreakType, i) => ({
      id: `tb${i}`,
      tournamentId: "t1",
      tiebreakType,
      priority: i + 1,
      parameters: {},
    })) as never,
  );
}

beforeEach(() => vi.clearAllMocks());

describe("standings over rounds of two pairing systems", () => {
  it("scores every round: games, byes and the forfeit", async () => {
    setup([]);
    const { rows } = await calculateStandings("t1");
    const score = Object.fromEntries(rows.map((r) => [r.playerId, r.score]));
    expect(score).toEqual({ p1: 2.5, p2: 2.5, p3: 2, p4: 1, p5: 1 });
  });

  it("does not filter the rounds by pairing system", async () => {
    // The type and the rounds' systems are read only for a withdrawn player's
    // byes in a round-robin schedule (tiebreak/withdrawal.ts); no round is
    // left out for its system.
    setup(["BUCHHOLZ"]);
    await calculateStandings("t1");
    const roundQuery = mockedDb.round.findMany.mock.calls[0][0] as { where: Record<string, unknown> };
    expect(roundQuery.where).not.toHaveProperty("pairingSystem");
  });

  const registered = Object.keys(tiebreakRegistry) as TiebreakType[];
  // The tiebreaks that read unplayed rounds by art. 15.2 / 16.
  const UNPLAYED_ROUND_SENSITIVE = new Set<TiebreakType>([
    "BUCHHOLZ",
    "BUCHHOLZ_CUT1",
    "SONNEBORN_BERGER",
    "SUM_BUCHHOLZ_VARIABLE",
  ]);

  it.each(registered)("%s: a finite value for every player; the round's system matters only for unplayed rounds", async (type) => {
    setup([type]);
    const mixed = await calculateStandings("t1");
    for (const row of mixed.rows) {
      const value = row.tiebreaks.find((t) => t.type === type)?.value;
      if (value !== undefined) expect(Number.isFinite(value), `${type} ${row.playerId}`).toBe(true);
    }
    // The same games stamped as one system (or not stamped at all) give the same table.
    setup([type], ROUNDS.map((r) => ({ ...r, pairingSystem: "SWISS" })));
    const swiss = await calculateStandings("t1");
    setup([type], ROUNDS.map((r) => ({ ...r, pairingSystem: null as unknown as string })));
    const unstamped = await calculateStandings("t1");
    const strip = (r: Awaited<ReturnType<typeof calculateStandings>>) =>
      r.rows.map((row) => ({ id: row.playerId, rank: row.rank, score: row.score, tiebreaks: row.tiebreaks }));
    // Unstamped rounds fall back to the tournament type (here none → paired on their own).
    expect(strip(unstamped)).toEqual(strip(swiss));
    if (!UNPLAYED_ROUND_SENSITIVE.has(type)) expect(strip(swiss)).toEqual(strip(mixed));
  });

  it("Buchholz: p2's round-robin bye adds nothing (15.2); stamped Swiss it is a dummy (16.4.2)", async () => {
    // p2: R1 draw vs p3 (2), R2 bye, R3 forfeit win vs p5 (Swiss: dummy min(own 2.5, p5's 1) = 1).
    setup(["BUCHHOLZ"]);
    const mixed = await calculateStandings("t1");
    const bh = (r: Awaited<ReturnType<typeof calculateStandings>>, id: string) =>
      r.rows.find((row) => row.playerId === id)!.tiebreaks[0].value;
    expect(bh(mixed, "p2")).toBe(2 + 1);
    // All rounds Swiss: the R2 full-point bye is a dummy min(2.5, ½ × 3 rounds) = 1.5.
    setup(["BUCHHOLZ"], ROUNDS.map((r) => ({ ...r, pairingSystem: "SWISS" })));
    expect(bh(await calculateStandings("t1"), "p2")).toBe(2 + 1.5 + 1);
  });

  it("the two leaders level on points are split by the chain (direct encounter none — they never met)", async () => {
    setup(["DIRECT_ENCOUNTER", "GREATER_NUMBER_OF_VICTORIES"]);
    const { rows } = await calculateStandings("t1");
    expect(rows.slice(0, 2).map((r) => r.playerId).sort()).toEqual(["p1", "p2"]);
    const wins = (id: string) =>
      rows.find((r) => r.playerId === id)!.tiebreaks.find((t) => t.type === "GREATER_NUMBER_OF_VICTORIES")!.value;
    // p1 won two games over the board; p2 one forfeit win and a bye.
    expect(wins("p1")).toBeGreaterThan(wins("p2"));
    expect(rows[0].playerId).toBe("p1");
  });
});
