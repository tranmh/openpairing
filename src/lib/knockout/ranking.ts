import type { KoRankingEntry, KoRoundResultInput } from "./types";

/**
 * Calculate K.O. ranking from round-by-round elimination (single elimination).
 * Winner = 1, finalist = 2, semi-finalists = 3, quarter-finalists = 5, etc.
 */
export function calculateKoRanking(
  roundResults: KoRoundResultInput[],
  winnerId: string | null
): KoRankingEntry[] {
  const entries: KoRankingEntry[] = [];

  if (winnerId) {
    entries.push({ playerId: winnerId, rank: 1 });
  }

  const totalRounds = roundResults.length;
  for (let i = totalRounds - 1; i >= 0; i--) {
    const round = roundResults[i];
    let rank: number;
    if (i === totalRounds - 1) {
      rank = 2; // finalist
    } else {
      const roundsFromFinal = totalRounds - 1 - i;
      rank = Math.pow(2, roundsFromFinal) + 1;
    }

    for (const playerId of round.losers) {
      entries.push({ playerId, rank });
    }
  }

  return entries.sort((a, b) => a.rank - b.rank);
}

/**
 * Calculate ranking for double elimination.
 * Winner bracket champion who wins grand final = 1st.
 * Grand final loser = 2nd.
 * Loser bracket losers ranked by the round they were eliminated.
 * Winner bracket losers who lost in loser bracket ranked after
 * players who lasted longer in the loser bracket.
 */
export function calculateDoubleElimRanking(
  winnerRoundResults: KoRoundResultInput[],
  loserRoundResults: KoRoundResultInput[],
  grandFinalWinnerId: string | null,
  grandFinalLoserId: string | null
): KoRankingEntry[] {
  const entries: KoRankingEntry[] = [];

  if (grandFinalWinnerId) {
    entries.push({ playerId: grandFinalWinnerId, rank: 1 });
  }
  if (grandFinalLoserId) {
    entries.push({ playerId: grandFinalLoserId, rank: 2 });
  }

  // Rank all eliminated players by elimination round (later = better)
  // Loser bracket eliminations are the definitive elimination point
  const allEliminations: { playerId: string; eliminatedAt: number }[] = [];

  const totalLoserRounds = loserRoundResults.length;
  for (let i = 0; i < totalLoserRounds; i++) {
    for (const playerId of loserRoundResults[i].losers) {
      allEliminations.push({ playerId, eliminatedAt: i });
    }
  }

  // Sort by eliminatedAt descending (later elimination = better rank)
  allEliminations.sort((a, b) => b.eliminatedAt - a.eliminatedAt);

  let currentRank = 3;
  let prevElimRound = -1;
  let countAtRank = 0;

  for (const elim of allEliminations) {
    if (elim.eliminatedAt !== prevElimRound) {
      currentRank = currentRank + countAtRank;
      countAtRank = 0;
      prevElimRound = elim.eliminatedAt;
    }
    entries.push({ playerId: elim.playerId, rank: currentRank });
    countAtRank++;
  }

  return entries.sort((a, b) => a.rank - b.rank);
}

/**
 * Translator function compatible with next-intl's `useTranslations` /
 * `getTranslations` return value (narrowed to the bits we use). Structural
 * subset so `src/lib/knockout/` stays free of a runtime dep on next-intl.
 */
export type KoTranslator = (
  key: string,
  params?: Record<string, string | number | Date>
) => string;

/**
 * Get a human-readable label for a K.O. round. `t` must resolve keys under
 * the `knockout` namespace (`messages/{de,en}.json -> knockout.roundLabel.*`).
 */
export function getKoRoundLabel(
  roundIndex: number,
  totalRounds: number,
  t: KoTranslator
): string {
  const roundsFromFinal = totalRounds - 1 - roundIndex;
  if (roundsFromFinal === 0) return t("roundLabel.final");
  if (roundsFromFinal === 1) return t("roundLabel.semiFinal");
  if (roundsFromFinal === 2) return t("roundLabel.quarterFinal");
  return t("roundLabel.roundOf", { n: Math.pow(2, roundsFromFinal + 1) });
}

export interface KoRoundsSources {
  /** Persisted on Tournament when R1 was created — authoritative if set. */
  persisted?: number | null;
  /** Number of real matches in R1 (slot pairs with two players). */
  roundOnePairingCount?: number | null;
  /** Number of bye-advancers in R1 (slot pairs with one player + null). */
  roundOneByeCount?: number | null;
  /** Active player/team count, used pre-R1 only. */
  activePlayerCount?: number | null;
}

/**
 * Resolve the total number of rounds a single-elim KO bracket needs, given
 * up to three sources (in precedence order):
 *
 *   1. `persisted` — `tournament.koTotalRounds`, set when R1 is created.
 *      Authoritative because the bracket size is fixed at R1 generation.
 *   2. R1 counts — `(matches + byes) * 2 = bracketSize`, then `log2(bracketSize)`.
 *      Used for tournaments created before persistence existed (NULL column),
 *      or after backup/restore.
 *   3. `activePlayerCount` — `ceil(log2(playerCount))`. Only meaningful before
 *      R1 exists (e.g., the seeding-preview / empty-bracket UI state).
 *
 * Falls back to 1 when no source is informative (degenerate state).
 */
export function resolveKoTotalRounds(sources: KoRoundsSources): number {
  if (sources.persisted && sources.persisted > 0) {
    return sources.persisted;
  }

  const matches = sources.roundOnePairingCount ?? 0;
  const byes = sources.roundOneByeCount ?? 0;
  const slotPairs = matches + byes;
  if (slotPairs > 0) {
    const bracketSize = slotPairs * 2;
    return Math.max(1, Math.ceil(Math.log2(bracketSize)));
  }

  const players = sources.activePlayerCount ?? 0;
  if (players > 1) {
    return Math.ceil(Math.log2(players));
  }

  return 1;
}
