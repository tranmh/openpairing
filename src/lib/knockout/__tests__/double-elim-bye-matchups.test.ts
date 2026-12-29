import { describe, it, expect } from "vitest";
import { planDoubleElimRounds } from "../round-dispatch";
import type { PrevDoubleElimRound } from "../round-dispatch";
import type { KoMatchResult } from "../types";
import { simulateDoubleElim, type SimRoundRecord } from "./helpers/double-elim-sim";

// ─── RISK-007: W-R2 matchups scrambled after an R1 with interleaved byes ──
//
// In DOUBLE_ELIMINATION, R1 bye rows keep their bracket PAIR-INDEX slot
// numbers (1, 3, 5, 7, … — commit b333bab put matches and byes in that
// shared namespace), but `advancePlayers` renumbers the match winners'
// nextSlots SEQUENTIALLY from 1 (origin pair index discarded). When
// `planDoubleElimRounds` then merges winners with carried bye slots via
// `mergeBySlot` (sort by slotNumber), winners land next to the wrong bye
// advancers for any field where two or more real R1 matches are separated
// by bye pairs — every 16-slot bracket with 10-14 players, every 32-slot
// bracket with 18-28 players, etc.
//
// Hand-derived 12-player field (seeds p1..p12, favorites win):
//   R1 pairs: [p1 bye]  [p8 v p9]  [p4 bye]  [p5 v p12]
//             [p2 bye]  [p7 v p10] [p3 bye]  [p6 v p11]
//   Standard W-R2: (p1, p8)  (p4, p5)  (p2, p7)  (p3, p6)
//   W-R2 before the fix: (p8, p1)  (p5, p7)  (p4, p6)  (p2, p3)
//   → seeds 2 and 3 meet in W-R2; two R1 winners (p5, p7) meet while two
//     bye seeds (p2, p3) meet. Single elimination is NOT affected — it
//     builds R2 from resolveByes' nextRoundTemplate + buildNextRoundSlots,
//     which preserves bracket positions.
//
// Small fields escape by accident of sort adjacency (n ≤ 9 verified
// correct below), which is why the existing 2..17 sim sweep — asserting
// only completion and two-loss conservation — never caught it.

const players = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);
const favoritesWin = (a: string, b: string) =>
  Number(a.slice(1)) < Number(b.slice(1));

/** Unordered matchup set of a round's real pairings, sorted for comparison. */
function matchups(round: SimRoundRecord | undefined): string[] {
  if (!round) return [];
  return round.rows
    .filter((r) => r.blackPlayerId !== null)
    .map((r) => [r.whitePlayerId, r.blackPlayerId!].sort().join("-"))
    .sort();
}

function winnerR2(n: number): string[] {
  const sim = simulateDoubleElim(players(n), favoritesWin);
  return matchups(
    sim.rounds.find((r) => r.bracketType === "WINNER" && r.roundIndex === 1),
  );
}

describe("double-elim W-R2 matchups after an R1 with byes (RISK-007)", () => {
  // ─── Fixed (altbach-day FINDING-06 / RISK-007): match winners keep the
  // pair-index slot they won, so the merge with the byes is bracket order. ───

  it("12 players: each bye seed meets its bracket-adjacent R1 winner", () => {
    // Standard bracket: (p1, w[p8v p9]) (p4, w[p5v p12]) (p2, w[p7v p10]) (p3, w[p6v p11]).
    expect(winnerR2(12)).toEqual(["p1-p8", "p2-p7", "p3-p6", "p4-p5"]);
  });

  it("10 players: bye seeds p4/p2 meet the correct opponents", () => {
    // R1 matches: pair2 p8v p9, pair6 p7v p10; byes p1, p4, p5, p2, p3, p6.
    // Standard W-R2: (p1, p8) (p4, p5) (p2, p7) (p3, p6).
    expect(winnerR2(10)).toEqual(["p1-p8", "p2-p7", "p3-p6", "p4-p5"]);
  });

  it(
    "unit level: planDoubleElimRounds pairs R1 winners with their pair-adjacent byes",
    () => {
      // Direct reproduction of the route inputs for the 12-player field.
      const result = (
        slot: number,
        a: string,
        b: string,
      ): KoMatchResult => ({
        slotNumber: slot,
        playerAId: a,
        playerBId: b,
        playerAScore: 1,
        playerBScore: 0,
      });
      const prevWinner: PrevDoubleElimRound = {
        bracketType: "WINNER",
        roundIndex: 0,
        matchResults: [
          result(2, "p8", "p9"),
          result(4, "p5", "p12"),
          result(6, "p7", "p10"),
          result(8, "p6", "p11"),
        ],
        byeSlots: [
          { slotNumber: 1, playerId: "p1" },
          { slotNumber: 3, playerId: "p4" },
          { slotNumber: 5, playerId: "p2" },
          { slotNumber: 7, playerId: "p3" },
        ],
      };

      const out = planDoubleElimRounds(prevWinner, null);
      const winner = out.rounds.find((r) => r.bracketType === "WINNER")!;
      const pairs: string[] = [];
      for (let i = 0; i < winner.slots.length; i += 2) {
        pairs.push(
          [winner.slots[i].playerId!, winner.slots[i + 1].playerId!]
            .sort()
            .join("-"),
        );
      }
      expect(pairs.sort()).toEqual(["p1-p8", "p2-p7", "p3-p6", "p4-p5"]);
    },
  );

  // ─── Guards: cases that are correct today and must stay correct ───

  it("8 players (power of 2, no byes): W-R2 pairs winners in bracket order", () => {
    expect(winnerR2(8)).toEqual(["p1-p4", "p2-p3"]);
  });

  it("6 players: W-R2 matchups are correct (sort adjacency saves this size)", () => {
    // R1: byes p1 (pair 1), p2 (pair 3); matches p4v p5 (pair 2), p3v p6 (pair 4).
    expect(winnerR2(6)).toEqual(["p1-p4", "p2-p3"]);
  });

  it("9 players: W-R2 matchups are correct (single R1 match)", () => {
    // Only pair 2 (p8v p9) plays; every other pair is a bye.
    expect(winnerR2(9)).toEqual(["p1-p8", "p2-p7", "p3-p6", "p4-p5"]);
  });
});
