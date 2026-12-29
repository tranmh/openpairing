import { describe, it, expect } from "vitest";
import { planDoubleElimRounds } from "../round-dispatch";
import type { PrevDoubleElimRound } from "../round-dispatch";
import { generateKoRoundPairings } from "../bracket";
import type { KoBracketSlot, KoMatchResult } from "../types";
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

/** Every real player reachable from the generated pairings of a round. */
function coveredPlayers(slots: KoBracketSlot[]): Set<string> {
  const covered = new Set<string>();
  for (const m of generateKoRoundPairings(slots, 1).matches) {
    covered.add(m.whitePlayerId);
    if (m.blackPlayerId !== null) covered.add(m.blackPlayerId);
  }
  return covered;
}

describe("odd loser-bracket slot count must not drop a player (Bug 1)", () => {
  it("8-player: WB-final loser joins two LB winners — all three stay in the bracket", () => {
    // 8-player DE after W-R3 (WB final) + L-R2: the WB-final loser (p2)
    // interleaves with the two L-R2 winners (p5, p6) → 3 slots. The trailing
    // player must get a bye row, not silently fall out of the bracket.
    const prevWinner: PrevDoubleElimRound = {
      bracketType: "WINNER",
      roundIndex: 2,
      matchResults: [result(1, "p1", "p2", 1, 0)],
      byeSlots: [],
    };
    const prevLoser: PrevDoubleElimRound = {
      bracketType: "LOSER",
      roundIndex: 1,
      matchResults: [
        result(1, "p5", "p3", 1, 0),
        result(2, "p6", "p4", 1, 0),
      ],
      byeSlots: [],
    };

    const out = planDoubleElimRounds(prevWinner, prevLoser);
    const loser = out.rounds.find((r) => r.bracketType === "LOSER");
    expect(loser).toBeDefined();

    // The dispatcher is stateless: the next dispatch only sees players that
    // appear in this round's pairing rows (as a match or a bye). All three
    // survivors must be covered, one of them via a bye.
    const covered = coveredPlayers(loser!.slots);
    expect(covered).toEqual(new Set(["p5", "p6", "p2"]));
    const rows = generateKoRoundPairings(loser!.slots, 1).matches;
    expect(rows.filter((m) => m.blackPlayerId === null)).toHaveLength(1);
  });

  it("multi-game matches: a bye slot emits one auto-advance row, never a null-white game", () => {
    // With gamesPerMatch = 2 a padded bye slot must not go through color
    // alternation (game 2 would put the empty side on white).
    const slots: KoBracketSlot[] = [
      { slotNumber: 1, playerId: "a", seed: 0 },
      { slotNumber: 2, playerId: "b", seed: 0 },
      { slotNumber: 3, playerId: "c", seed: 0 },
      { slotNumber: 4, playerId: null, seed: 0 },
    ];
    const round = generateKoRoundPairings(slots, 2);
    expect(round.matches).toHaveLength(3); // 2 games + 1 bye row
    const byeRows = round.matches.filter((m) => m.blackPlayerId === null);
    expect(byeRows).toHaveLength(1);
    expect(byeRows[0].whitePlayerId).toBe("c");
    expect(byeRows[0].matchNumber).toBe(1);
    for (const m of round.matches) {
      expect(m.whitePlayerId).toBeTruthy();
    }
  });

  const players = (n: number) =>
    Array.from({ length: n }, (_, i) => `p${i + 1}`);
  const favoritesWin = (a: string, b: string) =>
    Number(a.slice(1)) < Number(b.slice(1));
  const upsetsWin = (a: string, b: string) =>
    Number(a.slice(1)) > Number(b.slice(1));

  it.each([6, 8, 32])(
    "%i-player double elimination runs to completion with exactly two losses per eliminated player",
    (n) => {
      const ids = players(n);
      const sim = simulateDoubleElim(ids, favoritesWin);
      expect(sim.stuckReason).toBeNull();
      expect(sim.championId).not.toBeNull();
      expectTwoLossElimination(sim, ids);
    },
  );

  it.each([6, 8, 32])(
    "%i-player double elimination also survives an all-upsets result pattern",
    (n) => {
      const ids = players(n);
      const sim = simulateDoubleElim(ids, upsetsWin);
      expect(sim.stuckReason).toBeNull();
      expect(sim.championId).not.toBeNull();
      expectTwoLossElimination(sim, ids);
    },
  );
});
