import type {
  KoBracketSlot,
  KoMatchResult,
  AdvanceResult,
  DoubleElimAdvanceResult,
  SlotWinner,
} from "./types";

export interface AdvanceOptions {
  /**
   * When true, the round being aggregated is an Armageddon tiebreak. Drawn
   * games count as a black win (draw odds) so the result is always decisive.
   */
  armageddon?: boolean | ReadonlySet<number>;
}

/** Whether a level match in `slot` was decided by an Armageddon (`AdvanceOptions.armageddon`). */
function endedInArmageddon(armageddon: AdvanceOptions["armageddon"], slot: number): boolean {
  return typeof armageddon === "object" ? armageddon.has(slot) : armageddon === true;
}

// ─── Single Elimination ─────────────────────────────────

/** One match as `advanceEntrants` reads it: side A (home / game-1 white) and side B. */
export interface AdvanceSides {
  aId: string;
  aScore: number;
  bId: string;
  bScore: number;
  /** Who a level Armageddon goes to when not side B (`KoMatchResult.levelGoesTo`). */
  levelGoesTo?: string;
}

/** `AdvanceResult` with the caller's own match type in `tiedMatches`. */
export interface AdvanceEntrantsResult<M> extends Omit<AdvanceResult, "tiedMatches"> {
  tiedMatches: M[];
}

/**
 * Determine winners from completed K.O. round results, for players and teams
 * alike (`advancePlayers`, `advanceTeams` in team-knockout.ts are adapters).
 * `sides` names side A (the player A / home team) and side B of a match.
 *
 * For multi-game matches, the caller pre-aggregates scores across all
 * games of the match (one entry per match in `matchResults`). Tied matches
 * are NOT silently advanced — they are returned in `tiedMatches` (the
 * caller's own objects) so the caller can generate a tiebreak round (or
 * block on MANUAL policy).
 *
 * Armageddon mode (`opts.armageddon = true`) treats a level match as a side-B
 * win (draw odds for black / the away team), so the aggregator never returns
 * a tied Armageddon match (Armageddon decides).
 */
export function advanceEntrants<M>(
  matchResults: readonly M[],
  sides: (match: M) => AdvanceSides & { slotNumber: number },
  opts: AdvanceOptions = {},
): AdvanceEntrantsResult<M> {
  const winners: string[] = [];
  const losers: string[] = [];
  const winnersBySlot: SlotWinner[] = [];
  const nextSlots: KoBracketSlot[] = [];
  const tiedMatches: M[] = [];
  let nextSlotNumber = 1;

  for (const result of matchResults) {
    const { aId, bId, slotNumber, levelGoesTo, ...scores } = sides(result);
    let { aScore, bScore } = scores;
    if (endedInArmageddon(opts.armageddon, slotNumber) && aScore === bScore) {
      // Armageddon convention: black has draw odds. Side B is the
      // game-1 black player (the away team), so a tied Armageddon goes to B,
      // unless the arbiter gave side A the black pieces of that game.
      aScore = levelGoesTo === aId ? 1 : 0;
      bScore = levelGoesTo === aId ? 0 : 1;
    }

    if (aScore > bScore) {
      winners.push(aId);
      losers.push(bId);
      winnersBySlot.push({ slotNumber, winnerId: aId });
      nextSlots.push({
        slotNumber: nextSlotNumber++,
        playerId: aId,
        seed: 0,
      });
    } else if (bScore > aScore) {
      winners.push(bId);
      losers.push(aId);
      winnersBySlot.push({ slotNumber, winnerId: bId });
      nextSlots.push({
        slotNumber: nextSlotNumber++,
        playerId: bId,
        seed: 0,
      });
    } else {
      tiedMatches.push(result);
    }
  }

  return { winners, losers, winnersBySlot, nextSlots, tiedMatches };
}

/**
 * Determine winners from completed K.O. round results (see
 * `advanceEntrants`): player A is side A, player B (the game-1 black player)
 * side B.
 *
 * Armageddon mode (`opts.armageddon = true`) treats drawn games as a black
 * win (draw odds). Use this when aggregating a Round whose
 * `koTiebreakStage === "ARMAGEDDON"`.
 */
export function advancePlayers(
  matchResults: KoMatchResult[],
  opts: AdvanceOptions = {},
): AdvanceResult {
  return advanceEntrants(
    matchResults,
    (m) => ({ slotNumber: m.slotNumber, aId: m.playerAId, aScore: m.playerAScore, bId: m.playerBId, bScore: m.playerBScore, levelGoesTo: m.levelGoesTo }),
    opts,
  );
}

/**
 * Create bracket slots for the 3rd place match from the two semi-final losers.
 */
export function createThirdPlaceSlots(
  loser1Id: string,
  loser2Id: string
): KoBracketSlot[] {
  return [
    { slotNumber: 1, playerId: loser1Id, seed: 0 },
    { slotNumber: 2, playerId: loser2Id, seed: 0 },
  ];
}

// ─── Double Elimination ─────────────────────────────────

/**
 * Advance double elimination: process winner-bracket and loser-bracket results.
 *
 * Flow per round:
 * 1. Winner-bracket losers drop to the loser bracket
 * 2. Loser-bracket losers are eliminated
 * 3. When both brackets have 1 player → grand final
 *
 * Loser bracket interleaving: losers from W-R(n) enter L-R(2n-1),
 * facing winners of L-R(2n-2). This prevents immediate rematches.
 */
export function advanceDoubleElimination(
  winnerResults: KoMatchResult[],
  loserResults: KoMatchResult[]
): DoubleElimAdvanceResult {
  const eliminated: string[] = [];

  // Process winner bracket
  const winnerAdvance = advancePlayers(winnerResults);

  // Process loser bracket (losers here are eliminated)
  let loserAdvance: AdvanceResult | null = null;
  if (loserResults.length > 0) {
    loserAdvance = advancePlayers(loserResults);
    eliminated.push(...loserAdvance.losers);
  }

  // Winner-bracket losers drop to loser bracket
  const droppedToLoser = winnerAdvance.losers;

  // Build next loser bracket slots:
  // Merge existing loser-bracket winners with newly dropped players
  const nextLoserSlots: KoBracketSlot[] = [];
  let slotNum = 1;

  if (loserAdvance) {
    // Interleave: loser-bracket winners face dropped players
    // Reverse order of dropped players to avoid immediate rematches
    const reversed = [...droppedToLoser].reverse();
    const loserWinnerSlots = loserAdvance.nextSlots;

    const maxLen = Math.max(loserWinnerSlots.length, reversed.length);
    for (let i = 0; i < maxLen; i++) {
      if (i < loserWinnerSlots.length) {
        nextLoserSlots.push({
          ...loserWinnerSlots[i],
          slotNumber: slotNum++,
        });
      }
      if (i < reversed.length) {
        nextLoserSlots.push({
          slotNumber: slotNum++,
          playerId: reversed[i],
          seed: 0,
        });
      }
    }
  } else {
    // First loser-bracket round: only dropped players face each other
    for (const id of droppedToLoser) {
      nextLoserSlots.push({
        slotNumber: slotNum++,
        playerId: id,
        seed: 0,
      });
    }
  }

  // Grand final: both brackets reduced to 1 player each.
  // Only possible after at least one loser bracket round has been played.
  const winnerCount = winnerAdvance.nextSlots.length;
  const grandFinal =
    winnerCount === 1 &&
    loserAdvance !== null &&
    nextLoserSlots.length === 1 &&
    droppedToLoser.length === 0;

  return {
    nextWinnerSlots: winnerAdvance.nextSlots,
    nextLoserSlots: grandFinal ? [] : nextLoserSlots,
    eliminated,
    grandFinal,
  };
}

/**
 * Create bracket slots for the grand final.
 */
export function createGrandFinalSlots(
  winnerBracketChampId: string,
  loserBracketChampId: string
): KoBracketSlot[] {
  return [
    { slotNumber: 1, playerId: winnerBracketChampId, seed: 0 },
    { slotNumber: 2, playerId: loserBracketChampId, seed: 0 },
  ];
}
