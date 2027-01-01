/**
 * What another number of games, or other sections, of one bracket round change
 * on the tournament (`PUT …/knockout-games`). Pure.
 */
import { readRoundGames, type RoundGames } from "@/lib/knockout/round-games";
import { readRoundSections, type MatchSection } from "./sections";

export interface MatchFormatChange {
  /** The bracket round (`roundGamesKey`). */
  key: string;
  games?: number;
  /** Null: one format again. */
  sections?: MatchSection[] | null;
}

interface MatchFormatColumns {
  isMatch?: boolean;
  koRoundGames?: unknown;
  koRoundSections?: string | null;
  matchSections?: string | null;
}

/** The columns to write: a round has either its own number of games or its own sections. */
export function changedMatchFormat(
  tournament: MatchFormatColumns,
  { key, games, sections }: MatchFormatChange,
): { matchSections?: string | null; koRoundGames?: RoundGames; koRoundSections?: string | null } {
  // A 1-against-1 match is one round: its sections are the tournament's.
  if (tournament.isMatch) {
    return { matchSections: sections ? JSON.stringify(sections) : tournament.matchSections };
  }
  const { [key]: _games, ...otherGames } = readRoundGames(tournament.koRoundGames);
  const { [key]: _sections, ...otherSections } = readRoundSections(tournament.koRoundSections);
  const roundSections = sections ? { ...otherSections, [key]: sections } : otherSections;
  return {
    koRoundGames: games === undefined ? otherGames : { ...otherGames, [key]: games },
    koRoundSections: Object.keys(roundSections).length > 0 ? JSON.stringify(roundSections) : null,
  };
}
