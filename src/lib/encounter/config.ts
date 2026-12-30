/**
 * Encounters of the individual Swiss system (docs/plans/swiss-encounters.md):
 * the two opponents of a pairing play several games in one round.
 *
 * One `Pairing` row per encounter. `encounterResults` holds the single games,
 * `result` the outcome — NOT_PLAYED until the encounter is over, so everything
 * that asks "does this round have open games" keeps working unchanged.
 *
 * Pure: shared by the server and the pairing views.
 */
import type { EncounterMode, EncounterScoring } from "@/generated/prisma/client";
import { isSystem, isTournamentType, STAGE_SYSTEM_BY_TOURNAMENT_TYPE } from "@/lib/tournament-types";

/** The most games an encounter can have (the knockout match allows 6; best of 9 needs 9). */
export const MAX_ENCOUNTER_GAMES = 9;

/** The two modes: every game is played, or the encounter ends once it is decided. */
export const ENCOUNTER_MODES = ["FIXED_GAMES", "BEST_OF"] as const satisfies readonly EncounterMode[];

/** What scores in the table: every game, the outcome, or the outcome with the game difference first among level players. */
export const ENCOUNTER_SCORINGS = ["GAMES", "MATCH", "MATCH_THEN_GAME_DIFFERENCE"] as const satisfies readonly EncounterScoring[];

/** The tournament columns an encounter is set up with. */
export interface EncounterColumns {
  encounterGames: number;
  encounterMode: EncounterMode;
  encounterDrawsAllowed: boolean;
  encounterPointsWin: number;
  encounterPointsDraw: number;
  encounterPointsLoss: number;
  encounterScoring: EncounterScoring;
}

/** The columns by name (settings lock, column lists). */
export const ENCOUNTER_FIELDS = [
  "encounterGames",
  "encounterMode",
  "encounterDrawsAllowed",
  "encounterPointsWin",
  "encounterPointsDraw",
  "encounterPointsLoss",
  "encounterScoring",
] as const satisfies readonly (keyof EncounterColumns)[];

/** Prisma `select` of {@link EncounterColumns}. */
export const ENCOUNTER_SELECT = {
  encounterGames: true,
  encounterMode: true,
  encounterDrawsAllowed: true,
  encounterPointsWin: true,
  encounterPointsDraw: true,
  encounterPointsLoss: true,
  encounterScoring: true,
} as const;

/** Only the encounter columns of a row (what a page hands to a client component). */
export function encounterColumnsOf(tournament: EncounterColumns): EncounterColumns {
  return Object.fromEntries(ENCOUNTER_FIELDS.map((field) => [field, tournament[field]])) as unknown as EncounterColumns;
}

/** The column defaults: one game per round, as before encounters existed. */
export const ENCOUNTER_DEFAULTS: EncounterColumns = {
  encounterGames: 1,
  encounterMode: "FIXED_GAMES",
  encounterDrawsAllowed: true,
  encounterPointsWin: 1,
  encounterPointsDraw: 0.5,
  encounterPointsLoss: 0,
  encounterScoring: "GAMES",
};

/** The rules of an encounter; only exists with two or more games. */
export interface EncounterConfig {
  games: number;
  mode: EncounterMode;
  drawsAllowed: boolean;
  points: { win: number; draw: number; loss: number };
  scoring: EncounterScoring;
}

/** The encounter rules of a tournament; null with one game per round (today's behaviour). */
export function encounterConfigOf(tournament: Partial<EncounterColumns> | null | undefined): EncounterConfig | null {
  const games = tournament?.encounterGames ?? 1;
  // Not above 1 includes NaN: the settings form's emptied number field.
  if (!tournament || !(games > 1)) return null;
  const d = ENCOUNTER_DEFAULTS;
  return {
    games,
    mode: tournament.encounterMode ?? d.encounterMode,
    drawsAllowed: tournament.encounterDrawsAllowed ?? d.encounterDrawsAllowed,
    points: {
      win: tournament.encounterPointsWin ?? d.encounterPointsWin,
      draw: tournament.encounterPointsDraw ?? d.encounterPointsDraw,
      loss: tournament.encounterPointsLoss ?? d.encounterPointsLoss,
    },
    scoring: tournament.encounterScoring ?? d.encounterScoring,
  };
}

/** What tells a round's system (`isSwissRound`); a bracket round may carry only its bracket columns. */
export interface EncounterRound {
  pairingSystem?: string | null;
  stagePairingSystem?: string | null;
  koRoundIndex?: number | null;
}

/**
 * Whether a round is paired by the individual Swiss system: its own stamped
 * system, else its stage's, else the tournament type. A knockout stage or a
 * round robin of the same tournament has ordinary games.
 */
export function isSwissRound(
  round: EncounterRound,
  tournamentType: string | null | undefined,
): boolean {
  if (round.koRoundIndex != null) return false;
  const system =
    round.pairingSystem ??
    round.stagePairingSystem ??
    (isTournamentType(tournamentType) ? STAGE_SYSTEM_BY_TOURNAMENT_TYPE[tournamentType] : null);
  return isSystem(system, "SWISS");
}

/** The encounter rules of one round; null for a round of ordinary games. */
export function encounterConfigOfRound(
  tournament: (Partial<EncounterColumns> & { type?: string | null }) | null | undefined,
  round: EncounterRound,
): EncounterConfig | null {
  const config = encounterConfigOf(tournament);
  return config && isSwissRound(round, tournament?.type) ? config : null;
}

/** The fewest games won that win an encounter. */
export function winsNeeded(config: Pick<EncounterConfig, "games">): number {
  return Math.floor(config.games / 2) + 1;
}
