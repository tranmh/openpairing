/**
 * The final table of a bracket (docs/plans/knockout-live-tree.md): the places
 * once the last match is decided. First and second from the final, third and
 * fourth from the match for third place — without one both losers of the
 * semi-finals are third. Who went out in the same round shares the places, "5.–8.".
 * The order is the bracket ranking's (bracket-ranking.ts). Pure, browser-safe.
 */
import { buildBracketRanking } from "./bracket-ranking";
import { bracketView, toBracketRounds, type MatchViewRound } from "./match-view";

export interface FinalPlace {
  id: string;
  name: string;
  from: number;
  /** The last of the shared places; null = the place alone. */
  to: number | null;
}

export interface FinalTableOptions {
  koTotalRounds: number | null;
  doubleElimination: boolean;
  grandFinalMode?: "SINGLE_FINAL" | "BRACKET_RESET" | null;
  thirdPlaceMatch: boolean;
  dropTogether?: boolean;
}

/** The places, best first; null while a match is open or still to come. */
export function knockoutFinalTable(rounds: readonly MatchViewRound[], options: FinalTableOptions): FinalPlace[] | null {
  const matches = bracketView(rounds, options).sections.flatMap((s) => s.columns.flatMap((c) => c.matches));
  if (matches.length === 0 || matches.some((m) => m.status !== "decided")) return null;
  const ranking = buildBracketRanking({
    rounds: toBracketRounds(rounds),
    koTotalRounds: options.koTotalRounds,
    doubleElimination: options.doubleElimination,
    grandFinalMode: options.grandFinalMode ?? "SINGLE_FINAL",
  });
  // A grand final to be played again: two are still in.
  if (ranking.filter((r) => r.rank === 1).length !== 1) return null;
  const names = new Map(rounds.flatMap((r) => r.games.flatMap((g) => [g.white, g.black].flatMap((s) => (s ? [[s.id, s.name] as const] : [])))));
  const atRank = new Map<number, number>();
  for (const { rank } of ranking) atRank.set(rank, (atRank.get(rank) ?? 0) + 1);
  return ranking.map(({ playerId, rank }) => {
    const sharing = atRank.get(rank)!;
    // Both losers of the semi-finals are third, not third to fourth.
    const alone = sharing === 1 || (rank === 3 && !options.doubleElimination);
    return { id: playerId, name: names.get(playerId) ?? playerId, from: rank, to: alone ? null : rank + sharing - 1 };
  });
}

/** "3." or "5.–8.". */
export function placeText({ from, to }: Pick<FinalPlace, "from" | "to">): string {
  return to === null ? `${from}.` : `${from}.–${to}.`;
}
