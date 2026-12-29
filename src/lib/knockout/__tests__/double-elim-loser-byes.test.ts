import { describe, it, expect } from "vitest";
import { planDoubleElimRounds, type PrevDoubleElimRound } from "../round-dispatch";
import { simulateDoubleElim, expectTwoLossElimination, type SimResult } from "./helpers/double-elim-sim";

// altbach-day FINDING-06 (S07-3): in a 23-player double elimination one
// player had the loser-bracket bye in L-R3, L-R4 and L-R5 in a row — the odd
// field always gave the bye to the trailing slot, and the bye holder was
// merged back to the end of the next field. The dispatcher now gives an odd
// field's bye to a player with the fewest loser-bracket byes so far.

const players = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);
const favoritesWin = (a: string, b: string) => Number(a.slice(1)) < Number(b.slice(1));
const upsetsWin = (a: string, b: string) => (Number(a.slice(1)) + Number(b.slice(1))) % 3 === 0 ? !favoritesWin(a, b) : favoritesWin(a, b);

// A dropper who has not played a loser-bracket game yet and sits in a bye
// row is waiting for an opponent of their level (the standard bracket: the
// winner-bracket final's loser waits for the loser-bracket final, D4 Q2) —
// not resting. Only rests are counted here.
function loserByes(sim: SimResult): Map<string, number> {
  const byes = new Map<string, number>();
  const played = new Set<string>();
  for (const r of sim.rounds) {
    if (r.bracketType !== "LOSER") continue;
    for (const row of r.rows) {
      if (row.blackPlayerId === null && played.has(row.whitePlayerId)) {
        byes.set(row.whitePlayerId, (byes.get(row.whitePlayerId) ?? 0) + 1);
      }
    }
    for (const row of r.rows) {
      if (row.blackPlayerId !== null) played.add(row.whitePlayerId).add(row.blackPlayerId);
    }
  }
  return byes;
}

describe("double elimination: loser-bracket byes are spread (FINDING-06)", () => {
  it("23 players (the Altbach winners' 32 bracket): nobody has a second loser-bracket bye", () => {
    for (const beats of [favoritesWin, upsetsWin]) {
      const sim = simulateDoubleElim(players(23), beats);
      expectTwoLossElimination(sim, players(23));
      for (const [id, n] of loserByes(sim)) expect(n, id).toBeLessThanOrEqual(1);
    }
  });

  it.each(Array.from({ length: 39 }, (_, i) => i + 2))("%i players: at most one loser-bracket bye each, two-loss elimination intact", (n) => {
    for (const beats of [favoritesWin, upsetsWin]) {
      const sim = simulateDoubleElim(players(n), beats);
      expectTwoLossElimination(sim, players(n));
      const max = Math.max(0, ...loserByes(sim).values());
      expect(max, `${n} players`).toBeLessThanOrEqual(1);
    }
  });

  it("an odd field gives the bye to the player without one, not the trailing slot", () => {
    const prevWinner: PrevDoubleElimRound = {
      bracketType: "WINNER",
      roundIndex: 2,
      matchResults: [{ slotNumber: 1, playerAId: "w1", playerBId: "w2", playerAScore: 1, playerBScore: 0 }],
      byeSlots: [],
    };
    const prevLoser: PrevDoubleElimRound = {
      bracketType: "LOSER",
      roundIndex: 1,
      matchResults: [{ slotNumber: 1, playerAId: "l1", playerBId: "l2", playerAScore: 1, playerBScore: 0 }],
      byeSlots: [{ slotNumber: 2, playerId: "l3" }],
    };
    const out = planDoubleElimRounds(prevWinner, prevLoser, { loserByeCounts: new Map([["l3", 1]]) });
    const loser = out.rounds.find((r) => r.bracketType === "LOSER")!;
    const byeHolder = loser.slots[loser.slots.length - 2].playerId;
    expect(loser.slots[loser.slots.length - 1].playerId).toBeNull();
    expect(byeHolder).not.toBe("l3");
  });
});
