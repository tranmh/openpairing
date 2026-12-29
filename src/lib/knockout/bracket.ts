import type { KoBracketSlot, KoMatch, KoRound } from "./types";

// ─── Math Helpers ───────────────────────────────────────

/** Largest power of 2 that is <= n. */
export function nearestPowerOf2(n: number): number {
  if (n <= 0) return 0;
  let p = 1;
  while (p * 2 <= n) p *= 2;
  return p;
}

/** Smallest power of 2 that is >= n. */
export function nextPowerOf2(n: number): number {
  if (n <= 0) return 1;
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

// ─── Bracket Seeding ────────────────────────────────────

/**
 * Generate standard single-elimination bracket seeding for n slots.
 * Returns pairs of seed indices (0-based) for each match.
 * Seed 0 (top seed) faces seed n-1 (last seed), seed 1 faces n-2, etc.
 * When there are byes (n not power of 2), null entries represent byes.
 */
export function standardBracketSeeding(
  playerCount: number
): [number, number | null][] {
  if (playerCount <= 1) {
    return playerCount === 1 ? [[0, null]] : [];
  }

  const size = nextPowerOf2(playerCount);
  const pairs: [number, number | null][] = [];

  const positions = buildBracketOrder(size);

  for (let i = 0; i < positions.length; i += 2) {
    const seedA = positions[i];
    const seedB = positions[i + 1];

    if (seedB >= playerCount) {
      pairs.push([seedA, null]);
    } else if (seedA >= playerCount) {
      pairs.push([seedB, null]);
    } else {
      pairs.push([seedA, seedB]);
    }
  }

  return pairs;
}

/**
 * Build bracket position order using standard tournament seeding.
 * For 8 players: [0,7,3,4,1,6,2,5] — so matches are 0v7, 3v4, 1v6, 2v5.
 */
export function buildBracketOrder(size: number): number[] {
  if (size === 1) return [0];
  if (size === 2) return [0, 1];

  const half = buildBracketOrder(size / 2);
  const result: number[] = [];
  for (const seed of half) {
    result.push(seed);
    result.push(size - 1 - seed);
  }
  return result;
}

// ─── Bracket Generation ─────────────────────────────────

/**
 * Generate the initial bracket from seeded player IDs.
 * Players array is ordered by seed (index 0 = top seed).
 * Returns bracket slots for the first round.
 */
export function generateBracketFromPlayerIds(
  playerIds: string[]
): KoBracketSlot[] {
  const pairs = standardBracketSeeding(playerIds.length);
  const slots: KoBracketSlot[] = [];
  let slotNumber = 1;

  for (const [seedA, seedB] of pairs) {
    slots.push({
      slotNumber,
      playerId: playerIds[seedA],
      seed: seedA + 1,
    });
    slots.push({
      slotNumber: slotNumber + 1,
      playerId: seedB !== null ? playerIds[seedB] : null,
      seed: seedB !== null ? seedB + 1 : 0,
    });
    slotNumber += 2;
  }

  return slots;
}

// ─── Round Pairing Generation ───────────────────────────

/**
 * Per-opponent white-count map used to balance colors on rematches.
 *
 * Key: pair-key derived from two player IDs (order-independent — see
 * {@link pairKey}). Value: how many WHITES each of the two players has
 * had against the other in completed games so far.
 *
 * Build via {@link buildOpponentHistory} from prior `Pairing` rows.
 */
export type OpponentHistory = Map<string, Record<string, number>>;

/** Order-independent key for an unordered pair of player IDs. */
function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * Build an {@link OpponentHistory} from a list of prior pairings in the
 * same tournament. Bye pairings (null `blackPlayerId`) are skipped — only
 * real games can affect color balance.
 *
 * Caller passes whatever subset of the tournament's pairings is relevant
 * (typically: all completed games up to but excluding the round being
 * generated). The function is pure and DB-agnostic.
 */
export function buildOpponentHistory(
  priorPairings: ReadonlyArray<{
    whitePlayerId: string;
    blackPlayerId: string | null;
  }>,
): OpponentHistory {
  const history: OpponentHistory = new Map();
  for (const p of priorPairings) {
    if (p.blackPlayerId === null) continue;
    const key = pairKey(p.whitePlayerId, p.blackPlayerId);
    const counts = history.get(key) ?? {};
    counts[p.whitePlayerId] = (counts[p.whitePlayerId] ?? 0) + 1;
    // Ensure the other side is materialised at 0 so callers don't trip
    // over `undefined` when subtracting.
    if (counts[p.blackPlayerId] === undefined) counts[p.blackPlayerId] = 0;
    history.set(key, counts);
  }
  return history;
}

/**
 * Generate pairings for one K.O. round from bracket slots.
 * Slots are paired: 1v2, 3v4, 5v6, etc.
 *
 * Color assignment for game 1 of each match:
 *  1. If `opponentHistory` records prior games between the two players,
 *     white goes to whoever has played MORE BLACKS against this specific
 *     opponent (i.e., balance the running color count).
 *  2. If history is balanced or empty, fall back to slot-based assignment
 *     (slot-A = white in game 1). This is identical to the pre-fix
 *     behavior when no history is provided.
 *
 * Within a multi-game match, games still alternate exactly as before —
 * the history only anchors which side gets white in game 1.
 *
 * Bug 6b: see `docs/plans` / `bracket-color-history.test.ts`.
 *
 * @param gamesPerMatch Number of games per match (1 = single game).
 * @param opponentHistory Optional per-opponent white-count map.
 */
export function generateKoRoundPairings(
  bracketSlots: KoBracketSlot[],
  gamesPerMatch: number,
  opponentHistory?: OpponentHistory,
): KoRound {
  const matches: KoMatch[] = [];
  let boardNumber = 1;

  for (let i = 0; i < bracketSlots.length; i += 2) {
    const slotA = bracketSlots[i];
    const slotB = bracketSlots[i + 1];

    if (!slotA || !slotB) continue;

    // Number the match by its position in the *original bracket* (pair index),
    // not by its position in the playable-only subset. resolveByes assigns
    // bye-advancers slotNumbers using the same pair-index scheme, so this
    // keeps both numberings in the same namespace — without it, R1 with byes
    // produces a match (matchSlot=1) and a bye-advancer (slotNumber=1) that
    // collide on koBracketSlot in the DB.
    const matchSlot = Math.floor((slotA.slotNumber - 1) / 2) + 1;

    // A pair with an empty side is a bye: emit exactly one auto-advance row
    // (mirroring the R1 bye-row convention: single row, matchNumber 1)
    // instead of gamesPerMatch alternating games — alternation would put the
    // empty side on white in even games and produce a null whitePlayerId.
    if (slotA.playerId === null || slotB.playerId === null) {
      const advancer = slotA.playerId !== null ? slotA : slotB;
      if (advancer.playerId === null) continue; // both empty — nothing to emit
      matches.push({
        slotNumber: matchSlot,
        whitePlayerId: advancer.playerId,
        blackPlayerId: null,
        boardNumber,
        matchNumber: 1,
      });
      boardNumber++;
      continue;
    }

    // Decide game-1 colors. Default = slot-A white (pre-fix behavior).
    // If we have a prior-pairing history between the two real players,
    // flip when slot-A has had more whites against slot-B than vice
    // versa. Balanced / no-history / bye → keep slot-A white.
    let slotAIsWhiteGame1 = true;
    if (
      opponentHistory !== undefined &&
      slotA.playerId !== null &&
      slotB.playerId !== null
    ) {
      const counts = opponentHistory.get(pairKey(slotA.playerId, slotB.playerId));
      if (counts) {
        const aWhites = counts[slotA.playerId] ?? 0;
        const bWhites = counts[slotB.playerId] ?? 0;
        if (aWhites > bWhites) {
          slotAIsWhiteGame1 = false;
        } else if (bWhites > aWhites) {
          slotAIsWhiteGame1 = true;
        }
        // aWhites === bWhites → leave slot-based default in place.
      }
    }

    for (let game = 1; game <= gamesPerMatch; game++) {
      // Alternate colors for multi-game matches, anchored on game 1.
      const slotAIsWhiteThisGame = slotAIsWhiteGame1 === (game % 2 === 1);
      const white = slotAIsWhiteThisGame ? slotA : slotB;
      const black = slotAIsWhiteThisGame ? slotB : slotA;

      matches.push({
        slotNumber: matchSlot,
        whitePlayerId: white.playerId!,
        blackPlayerId: black.playerId,
        boardNumber,
        matchNumber: game,
      });
      boardNumber++;
    }
  }

  return { matches };
}

// ─── Bye Resolution ─────────────────────────────────────

/**
 * Resolve byes in a bracket round.
 * Returns:
 * - playableSlots: pairs that need to actually play
 * - byeAdvancers: players who auto-advance
 * - nextRoundTemplate: array for the next round where bye advancers are placed
 *   in their correct bracket positions and null marks spots for match winners
 */
export function resolveByes(bracketSlots: KoBracketSlot[]): {
  playableSlots: KoBracketSlot[];
  byeAdvancers: KoBracketSlot[];
  nextRoundTemplate: (KoBracketSlot | null)[];
} {
  const playableSlots: KoBracketSlot[] = [];
  const byeAdvancers: KoBracketSlot[] = [];
  const nextRoundTemplate: (KoBracketSlot | null)[] = [];

  for (let i = 0; i < bracketSlots.length; i += 2) {
    const slotA = bracketSlots[i];
    const slotB = bracketSlots[i + 1];

    if (!slotA || !slotB) continue;

    const nextSlotNumber = nextRoundTemplate.length + 1;

    if (slotB.playerId === null) {
      const advancer: KoBracketSlot = {
        slotNumber: nextSlotNumber,
        playerId: slotA.playerId,
        seed: slotA.seed,
      };
      byeAdvancers.push(advancer);
      nextRoundTemplate.push(advancer);
    } else if (slotA.playerId === null) {
      const advancer: KoBracketSlot = {
        slotNumber: nextSlotNumber,
        playerId: slotB.playerId,
        seed: slotB.seed,
      };
      byeAdvancers.push(advancer);
      nextRoundTemplate.push(advancer);
    } else {
      playableSlots.push(slotA, slotB);
      nextRoundTemplate.push(null);
    }
  }

  return { playableSlots, byeAdvancers, nextRoundTemplate };
}

/**
 * Build the next round's bracket slots by merging the nextRoundTemplate
 * (from resolveByes) with match winners from the played round.
 * Winners fill null positions in template order.
 */
export function buildNextRoundSlots(
  nextRoundTemplate: (KoBracketSlot | null)[],
  matchWinnerIds: string[]
): KoBracketSlot[] {
  let winnerIdx = 0;
  return nextRoundTemplate.map((slot, i) => {
    if (slot !== null) return slot; // bye advancer already placed
    const winnerId = matchWinnerIds[winnerIdx++];
    return {
      slotNumber: i + 1,
      playerId: winnerId,
      seed: 0,
    };
  });
}
