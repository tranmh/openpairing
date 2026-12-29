import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── RISK-009 (Batch 06): mid-tournament KO ranks are compacted ───────────
//
// Fixed (altbach-day FINDING-04 / 30): buildBracketRanking places a loser by
// the bracket depth (koTotalRounds, else round 1's slots). History below.
//
// calculateKoRanking assumes the LAST round in its input is the final
// (losers of roundResults[length-1] get rank 2, one round earlier rank 3,
// …). calculateKoStandings feeds it ALL completed WINNER rounds without
// telling it the bracket depth, so mid-tournament the eliminated players'
// rank NUMBERS are wrong: after only the quarterfinals of an 8-player
// bracket, the four QF losers are shown at "rank 2" — an 8-player QF loser
// can finish 5th at best. The numbers silently jump to the correct 5 once
// later rounds complete. The bracket depth IS knowable: the rounds route
// persists tournament.koTotalRounds at R1 creation, and resolveKoTotalRounds
// (ranking.ts) exists to derive it from R1 match+bye counts as a fallback.
//
// The passing test pins the completed-bracket case (absolute ranks), which
// any fix must not disturb; the it.fails documents the mid-tournament
// expectation.

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    round: { findMany: vi.fn() },
    player: { findMany: vi.fn() },
    team: { findMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { calculateKoStandings } from "../ko-calculator";

// Untyped handle: Prisma's findMany signature rejects the narrowed
// fixture-args implementation below (same idiom as
// src/lib/profile/__tests__/rating-history.test.ts).
interface FixtureRound {
  roundNumber: number;
  koBracketType: string;
  koRoundIndex: number | null;
  koTiebreakStage: string | null;
  koParentRoundNumber: number | null;
  koManualResolutions: unknown;
  pairings: Array<{
    koBracketSlot: number | null;
    koMatchNumber: number | null;
    whitePlayerId: string;
    blackPlayerId: string | null;
    result: string;
  }>;
}

function winnerRound(
  roundNumber: number,
  koRoundIndex: number,
  games: Array<[number, string, string]>,
): FixtureRound {
  return {
    roundNumber,
    koBracketType: "WINNER",
    koRoundIndex,
    koTiebreakStage: null,
    koParentRoundNumber: null,
    koManualResolutions: null,
    pairings: games.map(([slot, white, black]) => ({
      koBracketSlot: slot,
      koMatchNumber: 1,
      whitePlayerId: white,
      blackPlayerId: black,
      result: "WHITE_WIN",
    })),
  };
}

function install(status: string, rounds: FixtureRound[]) {
  vi.mocked(db.tournament.findUnique).mockResolvedValue({ status } as never);
  vi.mocked(db.player.findMany).mockResolvedValue(
    Array.from({ length: 8 }, (_, i) => ({
      id: `p${i + 1}`,
      name: `P${i + 1}`,
    })) as never,
  );
  vi.mocked(db.round.findMany).mockImplementation((async (args?: {
    where?: { koBracketType?: unknown };
  }) => {
    const filter = args?.where?.koBracketType;
    return rounds
      .filter((r) => filter === undefined || r.koBracketType === filter)
      .sort((a, b) => a.roundNumber - b.roundNumber) as never;
  }) as never);
}

// 8-player bracket rounds (all decisive, white wins):
//   QF: p1>p2, p3>p4, p5>p6, p7>p8
//   SF: p1>p3, p5>p7
//   F:  p1>p5
const QF = winnerRound(1, 0, [
  [1, "p1", "p2"],
  [2, "p3", "p4"],
  [3, "p5", "p6"],
  [4, "p7", "p8"],
]);
const SF = winnerRound(2, 1, [
  [1, "p1", "p3"],
  [2, "p5", "p7"],
]);
const F = winnerRound(3, 2, [[1, "p1", "p5"]]);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("calculateKoStandings rank numbers vs bracket depth", () => {
  it("completed 8-player bracket: absolute ranks 1/2/3/3/5/5/5/5 (fix guard)", async () => {
    install("COMPLETED", [QF, SF, F]);
    const result = await calculateKoStandings("tid");

    const rankOf = (id: string) =>
      result.entries.find((e) => e.playerId === id)!.rank;
    expect(rankOf("p1")).toBe(1);
    expect(rankOf("p5")).toBe(2);
    expect(rankOf("p3")).toBe(3);
    expect(rankOf("p7")).toBe(3);
    for (const id of ["p2", "p4", "p6", "p8"]) {
      expect(rankOf(id)).toBe(5);
    }
  });

  it(
    "RISK-009: after only the QF of an 8-player bracket, QF losers should rank 5, not 2",
    async () => {
      install("IN_PROGRESS", [QF]);
      const result = await calculateKoStandings("tid");

      // Before the fix: roundResults has length 1, so calculateKoRanking
      // treats the QF as the final and hands its losers rank 2. Their true
      // (and only possible) placement band in an 8-player single-elim
      // bracket starts at 5 — the same number they will display once the
      // tournament completes.
      for (const id of ["p2", "p4", "p6", "p8"]) {
        expect(
          result.entries.find((e) => e.playerId === id)!.rank,
        ).toBe(5);
      }
    },
  );
});
