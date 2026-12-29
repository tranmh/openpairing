import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── RISK-008 (Batch 06): DE standings ignore LOSER/GRAND_FINAL rounds ────
//
// Fixed (altbach-day FINDING-04): calculateKoStandings reads every bracket
// round and ranks through buildBracketRanking (bracket-ranking.ts). The
// history below describes the bug.
//
// calculateKoStandings queries ONLY `koBracketType: "WINNER"` rounds, but
// the standings route and dashboard page dispatch EVERY tournament of type
// KNOCKOUT to it — including koBracketFormat = DOUBLE_ELIMINATION, whose
// grand final is stored with koBracketType "GRAND_FINAL" (rounds route
// ~L1909) and whose eliminations happen in "LOSER" rounds. When the
// loser-bracket player wins the grand final (SINGLE_FINAL mode: GF1 winner
// is champion), the completed tournament's standings show the WRONG
// champion: lastWinnerId comes from the last WINNER-bracket round (the WB
// finalist), and the actual champion is buried at their WB-loss rank.
// calculateDoubleElimRanking (ranking.ts) exists for exactly this but has
// no production caller.
//
// The db mock reproduces Prisma filter semantics for koBracketType, so a
// fix that broadens the query (or dispatches DE to a dedicated builder)
// will see the LOSER/GRAND_FINAL rounds and flip the it.fails below.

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

function matchesFilter(value: string, filter: unknown): boolean {
  if (filter === undefined) return true;
  if (typeof filter === "string") return value === filter;
  const f = filter as { in?: string[]; not?: string };
  if (f.in !== undefined) return f.in.includes(value);
  if (f.not !== undefined) return value !== f.not;
  return true;
}

function install(status: string, rounds: FixtureRound[]) {
  vi.mocked(db.tournament.findUnique).mockResolvedValue({ status } as never);
  vi.mocked(db.player.findMany).mockResolvedValue([
    { id: "p1", name: "P1" },
    { id: "p2", name: "P2" },
    { id: "p3", name: "P3" },
    { id: "p4", name: "P4" },
  ] as never);
  vi.mocked(db.round.findMany).mockImplementation((async (args?: {
    where?: { koBracketType?: unknown };
    include?: { pairings?: { where?: { blackPlayerId?: { not?: unknown } } } };
  }) => {
    return rounds
      .filter((r) => matchesFilter(r.koBracketType, args?.where?.koBracketType))
      .sort((a, b) => a.roundNumber - b.roundNumber)
      .map((r) => ({
        ...r,
        pairings: r.pairings
          .filter(
            (p) =>
              args?.include?.pairings?.where?.blackPlayerId?.not !== null ||
              p.blackPlayerId !== null,
          )
          .sort((a, b) => (a.koMatchNumber ?? 0) - (b.koMatchNumber ?? 0)),
      })) as never;
  }) as never);
}

function deRound(
  roundNumber: number,
  koBracketType: string,
  koRoundIndex: number | null,
  games: Array<[number, string, string, string]>,
): FixtureRound {
  return {
    roundNumber,
    koBracketType,
    koRoundIndex,
    koTiebreakStage: null,
    koParentRoundNumber: null,
    koManualResolutions: null,
    pairings: games.map(([slot, white, black, result]) => ({
      koBracketSlot: slot,
      koMatchNumber: 1,
      whitePlayerId: white,
      blackPlayerId: black,
      result,
    })),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("calculateKoStandings on a completed DOUBLE_ELIMINATION tournament", () => {
  // 4-player double elim, SINGLE_FINAL mode, hand-derived:
  //   W-R1: p1 beats p2, p3 beats p4  (p2, p4 → LB)
  //   L-R1: p2 beats p4               (p4 eliminated → 4th)
  //   W-R2: p1 beats p3               (p3 → LB; p1 = WB champion)
  //   L-R2: p2 beats p3               (p3 eliminated → 3rd)
  //   GF:   p2 beats p1               (p2 is the tournament CHAMPION)
  // True final order: p2, p1, p3, p4.
  const rounds = [
    deRound(1, "WINNER", 0, [
      [1, "p1", "p2", "WHITE_WIN"],
      [2, "p3", "p4", "WHITE_WIN"],
    ]),
    deRound(2, "LOSER", 0, [[1, "p2", "p4", "WHITE_WIN"]]),
    deRound(3, "WINNER", 1, [[1, "p1", "p3", "WHITE_WIN"]]),
    deRound(4, "LOSER", 1, [[1, "p2", "p3", "WHITE_WIN"]]),
    deRound(5, "GRAND_FINAL", 2, [[1, "p2", "p1", "WHITE_WIN"]]),
  ];

  it(
    "RISK-008: rank 1 must be the grand-final winner, not the winner-bracket finalist",
    async () => {
      install("COMPLETED", rounds);
      const result = await calculateKoStandings("tid");

      expect(result.isComplete).toBe(true);
      const rank1 = result.entries.filter((e) => e.rank === 1);
      // Before the fix: the query saw only WINNER rounds → lastWinnerId = p1
      // (WB finalist, who LOST the grand final); p2 sat at rank 3 via the
      // W-R1 loss. The champion is p2.
      expect(rank1.map((e) => e.playerId)).toEqual(["p2"]);
      expect(
        result.entries.find((e) => e.playerId === "p1")!.rank,
      ).toBe(2);
    },
  );
});
