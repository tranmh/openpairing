/**
 * What choosing the 1-against-1 match in a form sets, and what choosing
 * another type takes back (docs/plans/match-formats.md). Pure, browser-safe.
 */
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { SECTION_DEFAULTS, type MatchSection } from "./sections";

/** The fields of a match the forms share (wizard, expert form, club tournament). */
export type MatchSettings = Required<Pick<TournamentFormValues, "matchFirstWhite" | "koTiebreakPolicy" | "koPlayAllGames">> & {
  matchSections: MatchSection[];
};

export const MATCH_SETTINGS: MatchSettings = {
  matchSections: [{ ...SECTION_DEFAULTS.RAPID, games: 4 }],
  matchFirstWhite: "FIRST",
  koTiebreakPolicy: "DRAW",
  koPlayAllGames: false,
};

/** One match of two players: a knockout of one round, its games in sections. */
export const MATCH_PRESET = {
  type: "KNOCKOUT",
  isMatch: true,
  ...MATCH_SETTINGS,
  koBracketFormat: "SINGLE_ELIMINATION",
  koSeedingMethod: "MANUAL",
  koThirdPlaceMatch: false,
  timeControlType: "RAPID",
  timeControl: SECTION_DEFAULTS.RAPID.timeControl,
  fideRatingType: "FIDE_RAPID",
} as const satisfies Partial<TournamentFormValues>;

/** Back from a match to an ordinary tournament. */
export const NO_MATCH_PRESET = {
  isMatch: false,
  matchSections: null,
  matchFirstWhite: "FIRST",
  koTiebreakPolicy: "BLITZ_ARMAGEDDON",
  koSeedingMethod: "BY_RATING",
  timeControlType: "STANDARD",
  timeControl: "",
  fideRatingType: "FIDE_STANDARD",
} as const satisfies Partial<TournamentFormValues>;
