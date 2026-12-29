import { describe, it, expect } from "vitest";
import { planDoubleElimRounds } from "../round-dispatch";
import type { PrevDoubleElimRound } from "../round-dispatch";
import { generateKoRoundPairings } from "../bracket";
import type { KoMatchResult } from "../types";
import {
  simulateDoubleElim,
  expectTwoLossElimination,
} from "./helpers/double-elim-sim";

const result = (
  slot: number,
  white: string,
  black: string,
  whiteScore: number,
  blackScore: number,
): KoMatchResult => ({
  slotNumber: slot,
  playerAId: white,
  playerBId: black,
  playerAScore: whiteScore,
  playerBScore: blackScore,
});

describe("lone loser-bracket survivor must not be discarded (Bug 2)", () => {
  it("3-player: the single WB-R1 loser gets a bye-carrying LOSER round, not oblivion", () => {
    // 3-player DE, WB-R1: p2 beats p3, p1 had the bye. The lone dropper p3
    // is the entire loser bracket. The dispatcher is stateless — if no
    // LOSER round records p3, the next dispatch forgets them and the
    // tournament can never finish.
    const prevWinner: PrevDoubleElimRound = {
      bracketType: "WINNER",
      roundIndex: 0,
      matchResults: [result(2, "p2", "p3", 1, 0)],
      byeSlots: [{ slotNumber: 1, playerId: "p1" }],
    };

    const out = planDoubleElimRounds(prevWinner, null);
    expect(out.tournamentComplete).toBe(false);
    expect(out.grandFinal).toBe(false);

    const loser = out.rounds.find((r) => r.bracketType === "LOSER");
    expect(loser).toBeDefined();
    expect(loser!.roundIndex).toBe(0);

    // The lone survivor advances via a bye row so the next dispatch sees
    // them in byeSlots.
    const rows = generateKoRoundPairings(loser!.slots, 1).matches;
    expect(rows).toHaveLength(1);
    expect(rows[0].whitePlayerId).toBe("p3");
    expect(rows[0].blackPlayerId).toBeNull();
  });

  it("2-player: the WB-R1 loser is carried until the grand final instead of deadlocking", () => {
    const prevWinner: PrevDoubleElimRound = {
      bracketType: "WINNER",
      roundIndex: 0,
      matchResults: [result(1, "p1", "p2", 1, 0)],
      byeSlots: [],
    };

    const out = planDoubleElimRounds(prevWinner, null);
    expect(out.tournamentComplete).toBe(false);
    const loser = out.rounds.find((r) => r.bracketType === "LOSER");
    expect(loser).toBeDefined();
    const rows = generateKoRoundPairings(loser!.slots, 1).matches;
    expect(rows).toHaveLength(1);
    expect(rows[0].whitePlayerId).toBe("p2");
    expect(rows[0].blackPlayerId).toBeNull();
  });

  const players = (n: number) =>
    Array.from({ length: n }, (_, i) => `p${i + 1}`);
  const favoritesWin = (a: string, b: string) =>
    Number(a.slice(1)) < Number(b.slice(1));
  const upsetsWin = (a: string, b: string) =>
    Number(a.slice(1)) > Number(b.slice(1));

  it.each([2, 3, 5, 9, 17])(
    "%i-player (2^k + 1 family) double elimination runs to completion",
    (n) => {
      const ids = players(n);
      const sim = simulateDoubleElim(ids, favoritesWin);
      expect(sim.stuckReason).toBeNull();
      expect(sim.championId).not.toBeNull();
      expectTwoLossElimination(sim, ids);
    },
  );

  // Sweep every field size the setup UI allows down to the minimum, in both
  // grand-final modes and with both result patterns — the winner-consumed
  // guard (koTotalRounds-based) must line up with L-bracket round indices
  // for every playerCount, and nobody may vanish with a single loss.
  const modes = ["SINGLE_FINAL", "BRACKET_RESET"] as const;
  for (const mode of modes) {
    it(`field sizes 2..17 complete with two-loss elimination (${mode})`, () => {
      for (let n = 2; n <= 17; n++) {
        for (const beats of [favoritesWin, upsetsWin]) {
          const ids = players(n);
          const sim = simulateDoubleElim(ids, beats, mode);
          expect
            .soft(sim.stuckReason, `n=${n} mode=${mode}`)
            .toBeNull();
          expect.soft(sim.championId, `n=${n} mode=${mode}`).not.toBeNull();
          if (sim.completed && sim.championId !== null) {
            expectTwoLossElimination(sim, ids);
          }
        }
      }
    });
  }
});
