/**
 * How many games a match of a bracket round has (docs/plans/knockout-live-tree.md).
 * `Tournament.koGamesPerMatch` counts for every round; `koRoundGames` names
 * single rounds that differ, by a key counted from the final, so it means the
 * same whatever the size of the field. Pure, browser-safe.
 */

import { readRoundSections, readSections, sectionsTotal, type MatchSection } from "@/lib/match-format/sections";

/** Round key → games per match: "2" the final, "4" the semi-finals, "8" …, "third", "grandFinal", "loser1" …. */
export type RoundGames = Record<string, number>;

export const MAX_KO_GAMES = 6;
export const ROUND_GAMES_KEY = /^(third|grandFinal|loser[1-9]\d?|\d{1,4})$/;

/** The columns the rules below read. */
export const KO_GAMES_SELECT = { koGamesPerMatch: true, koRoundGames: true, koTotalRounds: true, koPlayAllGames: true, matchSections: true, koRoundSections: true } as const;

/** The tournament's rules for the games of its matches. The last three are absent where only one number is known. */
export interface KoGamesConfig {
  koGamesPerMatch: number | null;
  koRoundGames?: unknown;
  koTotalRounds?: number | null;
  koPlayAllGames?: boolean | null;
  /** The sections of a match, and single rounds that differ (src/lib/match-format/sections.ts). */
  matchSections?: unknown;
  koRoundSections?: unknown;
}

/** The key of a bracket round; null when the bracket's depth is unknown (then the general number counts). */
export function roundGamesKey(koBracketType: string | null | undefined, koRoundIndex: number | null | undefined, winnerRounds: number | null | undefined): string | null {
  switch (koBracketType ?? "WINNER") {
    case "THIRD_PLACE":
      return "third";
    case "GRAND_FINAL":
    case "GRAND_FINAL_RESET":
      return "grandFinal";
    case "LOSER":
      return `loser${(koRoundIndex ?? 0) + 1}`;
    case "WINNER": {
      const left = (winnerRounds ?? 0) - (koRoundIndex ?? 0);
      return left > 0 ? String(2 ** left) : null;
    }
    default:
      return null;
  }
}

/** The stored column as a map; anything else reads as empty. */
export function readRoundGames(value: unknown): RoundGames {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(([key, games]) => ROUND_GAMES_KEY.test(key) && Number.isInteger(games) && games >= 1 && games <= MAX_KO_GAMES),
  ) as RoundGames;
}

/**
 * The sections a match of a bracket round is played in; null = one format. What
 * the round has of its own counts first (sections, or a plain number of games),
 * then the tournament's sections.
 */
export function koSectionsOfRound(
  tournament: KoGamesConfig,
  round: { koBracketType?: string | null; koRoundIndex?: number | null },
): MatchSection[] | null {
  const key = roundGamesKey(round.koBracketType, round.koRoundIndex, tournament.koTotalRounds);
  const own = key !== null ? readRoundSections(tournament.koRoundSections)[key] : undefined;
  if (own) return own;
  // A number of games of the round's own: one format, whatever the other rounds have.
  return key !== null && readRoundGames(tournament.koRoundGames)[key] !== undefined ? null : readSections(tournament.matchSections);
}

/** Regular games per match of a bracket round (its tiebreak sub-rounds have their own number). */
export function koGamesOfRound(
  tournament: KoGamesConfig,
  round: { koBracketType?: string | null; koRoundIndex?: number | null },
): number {
  const sections = koSectionsOfRound(tournament, round);
  if (sections) return sectionsTotal(sections);
  const key = roundGamesKey(round.koBracketType, round.koRoundIndex, tournament.koTotalRounds);
  return (key !== null ? readRoundGames(tournament.koRoundGames)[key] : undefined) ?? tournament.koGamesPerMatch ?? 1;
}

/** Two loser rounds per winner round; without a split start the first one's losers begin the bracket. */
export function loserRoundCount(winnerRounds: number, splitStart: boolean): number {
  return 2 * (winnerRounds - (splitStart ? 0 : 1));
}

/** The rounds a bracket of `winnerRounds` rounds has, first round first, as their keys. */
export function roundKeys(winnerRounds: number, options: { doubleElimination: boolean; thirdPlaceMatch: boolean; splitStart?: boolean; loserRounds?: number }): string[] {
  const winner = Array.from({ length: Math.max(0, winnerRounds) }, (_, i) => String(2 ** (winnerRounds - i)));
  if (options.doubleElimination) {
    // As the bracket shows them once it stands.
    const loserRounds = options.loserRounds || loserRoundCount(winnerRounds, options.splitStart ?? false);
    return [...winner, ...Array.from({ length: Math.max(1, loserRounds) }, (_, i) => `loser${i + 1}`), "grandFinal"];
  }
  return options.thirdPlaceMatch && winnerRounds > 1 ? [...winner, "third"] : winner;
}
