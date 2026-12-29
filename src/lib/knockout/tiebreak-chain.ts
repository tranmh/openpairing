import type { KoMatchResult } from "./types";

interface ChainPairing {
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
  koBracketSlot: number | null;
  /**
   * Game number inside the match (1 = game 1). The anchor of a slot is its
   * game 1; without it, the first row given (legacy single-game rows).
   */
  koMatchNumber?: number | null;
}

interface ChainRound {
  roundNumber: number;
  koTiebreakStage: string | null;
  pairings: ChainPairing[];
}

/**
 * Aggregate scores per koBracketSlot across a parent classical KO round and
 * any tiebreak sub-rounds spawned from it. The first round in the input is
 * the parent (koTiebreakStage = null); subsequent rounds are tiebreak
 * children sorted by depth (RAPID → BLITZ → ARMAGEDDON).
 *
 * Per slot the function:
 * - Treats the parent's white player of game 1 as playerA and the parent's
 *   black player of game 1 as playerB. Subsequent games (and tiebreak
 *   sub-rounds) may flip colors; scores are reattributed to playerA /
 *   playerB based on who was white THAT game.
 * - Sums playerAScore/playerBScore across all rounds and all games.
 * - Skips bye pairings (null blackPlayerId) — bye slots are handled
 *   separately by the caller.
 *
 * Pure: no DB calls. Caller hydrates the rounds with their pairings.
 */
export function aggregateAcrossTiebreakChain(
  rounds: ChainRound[],
): KoMatchResult[] {
  if (rounds.length === 0) return [];

  // Anchor identity per slot comes from the FIRST round (the parent).
  const canonical = new Map<
    number,
    { playerAId: string; playerBId: string }
  >();
  // Game 1 by its number, never by row order: the rows come as the database
  // returns them, and a best-of-N match whose game 2 came first had its
  // sides swapped — a drawn Armageddon then went to white (side B is game
  // 1's black). Stable: rows without a number keep their order.
  const parent = [...rounds[0].pairings].sort((x, y) => (x.koMatchNumber ?? 1) - (y.koMatchNumber ?? 1));
  for (const p of parent) {
    if (p.koBracketSlot === null || p.blackPlayerId === null) continue;
    if (!canonical.has(p.koBracketSlot)) {
      canonical.set(p.koBracketSlot, {
        playerAId: p.whitePlayerId,
        playerBId: p.blackPlayerId,
      });
    }
  }

  const aggregated = new Map<number, KoMatchResult>();
  for (const round of rounds) {
    for (const p of round.pairings) {
      if (p.koBracketSlot === null || p.blackPlayerId === null) continue;
      const c = canonical.get(p.koBracketSlot);
      if (!c) continue;

      let whiteAdd = 0;
      let blackAdd = 0;
      switch (p.result) {
        case "WHITE_WIN":
        case "WHITE_WIN_FORFEIT":
          whiteAdd = 1;
          break;
        case "BLACK_WIN":
        case "BLACK_WIN_FORFEIT":
          blackAdd = 1;
          break;
        case "DRAW":
        case "DRAW_FORFEIT":
          whiteAdd = 0.5;
          blackAdd = 0.5;
          break;
        default:
          break;
      }

      // Reattribute to playerA/playerB if colors flipped this game.
      const aIsWhite = p.whitePlayerId === c.playerAId;
      const playerAAdd = aIsWhite ? whiteAdd : blackAdd;
      const playerBAdd = aIsWhite ? blackAdd : whiteAdd;

      const existing = aggregated.get(p.koBracketSlot);
      if (existing) {
        existing.playerAScore += playerAAdd;
        existing.playerBScore += playerBAdd;
      } else {
        aggregated.set(p.koBracketSlot, {
          slotNumber: p.koBracketSlot,
          playerAId: c.playerAId,
          playerBId: c.playerBId,
          playerAScore: playerAAdd,
          playerBScore: playerBAdd,
        });
      }
    }
  }

  return Array.from(aggregated.values()).sort(
    (a, b) => a.slotNumber - b.slotNumber,
  );
}
