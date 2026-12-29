import type { TiebreakType } from "@/generated/prisma/client";

/**
 * Structural shape shared by every standings row these comparison helpers
 * operate on: individual (`StandingsRow`), team (`TeamStandingsRow`), and WAM
 * (also `StandingsRow`). The one field that differs by name across the three
 * — `score` for individual/WAM, `matchPoints` for team — is externalized via
 * the `getScore` accessor rather than baked into this interface.
 */
export interface StandingsCompareEntry {
  startingRank: number;
  tiebreaks: { type: TiebreakType; value: number }[];
}

export type ScoreAccessor<T> = (row: T) => number;

/**
 * Builds the standings sort comparator: higher score first, then
 * earlier-computed tiebreak values (higher first) in priority order, then
 * lower starting rank (higher seed) as the final, always-decisive fallback.
 */
export function compareStandingsBy<T extends StandingsCompareEntry>(
  getScore: ScoreAccessor<T>,
): (a: T, b: T) => number {
  return (a, b) => {
    const scoreA = getScore(a);
    const scoreB = getScore(b);
    if (scoreB !== scoreA) return scoreB - scoreA;
    for (let i = 0; i < Math.min(a.tiebreaks.length, b.tiebreaks.length); i++) {
      if (b.tiebreaks[i].value !== a.tiebreaks[i].value) {
        return b.tiebreaks[i].value - a.tiebreaks[i].value;
      }
    }
    return a.startingRank - b.startingRank;
  };
}

/**
 * Builds the true tie test: score + already-computed tiebreak values ONLY.
 * Unlike the comparator from {@link compareStandingsBy}, this has no
 * startingRank fallback — starting ranks are unique, so including them would
 * make every row "distinct" and break tie-group formation (DIRECT_ENCOUNTER)
 * and shared-rank assignment.
 */
export function tiedOnCurrentValuesBy<T extends StandingsCompareEntry>(
  getScore: ScoreAccessor<T>,
): (a: T, b: T) => boolean {
  return (a, b) => {
    if (getScore(a) !== getScore(b)) return false;
    for (let i = 0; i < Math.min(a.tiebreaks.length, b.tiebreaks.length); i++) {
      if (a.tiebreaks[i].value !== b.tiebreaks[i].value) return false;
    }
    return true;
  };
}

/**
 * Builds the tie-group partitioner used by DIRECT_ENCOUNTER-style tiebreaks:
 * splits an already-sorted standings array into consecutive runs that are
 * tied per {@link tiedOnCurrentValuesBy}.
 */
export function groupByCurrentValuesBy<T extends StandingsCompareEntry>(
  getScore: ScoreAccessor<T>,
): (standings: T[]) => T[][] {
  const tiedOnCurrentValues = tiedOnCurrentValuesBy(getScore);
  return (standings) => {
    const groups: T[][] = [];
    let currentGroup: T[] = [];

    for (const row of standings) {
      if (currentGroup.length === 0) {
        currentGroup.push(row);
      } else if (tiedOnCurrentValues(currentGroup[0], row)) {
        currentGroup.push(row);
      } else {
        groups.push(currentGroup);
        currentGroup = [row];
      }
    }
    if (currentGroup.length > 0) groups.push(currentGroup);

    return groups;
  };
}
