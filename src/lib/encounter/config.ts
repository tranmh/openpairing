/**
 * Encounters of the individual Swiss, round robin and WAM (docs/plans/swiss-encounters.md):
 * the two opponents of a pairing play several games in one round.
 *
 * One `Pairing` row per encounter. `encounterResults` holds the single games,
 * `result` the outcome — NOT_PLAYED until the encounter is over, so everything
 * that asks "does this round have open games" keeps working unchanged.
 *
 * Pure: shared by the server and the pairing views.
 */
import type { EncounterMode, EncounterScoring } from "@/generated/prisma/client";
import { readSections, roundPoints, sectionOfGame, sectionsTotal, type MatchSection } from "@/lib/match-format/sections";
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
  /** The sections of an encounter (docs/plans/match-formats.md); none = one format. */
  encounterSections?: unknown;
  /** The round robin and WAM rounds are encounters too (set with round 1; older tournaments: the Swiss rounds only). */
  encounterInSchedule?: boolean | null;
}

/** The columns by name (settings lock, column lists); the sections are compared on their own. */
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
  encounterSections: true,
  encounterInSchedule: true,
} as const;

/** Only the encounter columns of a row (what a page hands to a client component). */
export function encounterColumnsOf(tournament: EncounterColumns): EncounterColumns {
  return {
    ...(Object.fromEntries(ENCOUNTER_FIELDS.map((field) => [field, tournament[field]])) as unknown as EncounterColumns),
    ...(tournament.encounterSections ? { encounterSections: tournament.encounterSections } : {}),
    ...(tournament.encounterInSchedule ? { encounterInSchedule: true } : {}),
  };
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
  /** Formats and weights of the games, as many as `games`; absent = one format, every game counts 1. */
  sections?: MatchSection[];
  /** Also in the rounds of a round robin and of WAM groups. */
  inSchedule?: true;
}

/** The encounter rules of a tournament; null with one game per round (today's behaviour). */
export function encounterConfigOf(tournament: Partial<EncounterColumns> | null | undefined): EncounterConfig | null {
  const games = tournament?.encounterGames ?? 1;
  // Not above 1 includes NaN: the settings form's emptied number field.
  if (!tournament || !(games > 1)) return null;
  const d = ENCOUNTER_DEFAULTS;
  const sections = readSections(tournament.encounterSections);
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
    ...(sections && sectionsTotal(sections) === games ? { sections } : {}),
    ...(tournament.encounterInSchedule ? { inSchedule: true as const } : {}),
  };
}

/** What tells a round's system (`isEncounterRound`); a bracket round may carry only its bracket columns. */
export interface EncounterRound {
  pairingSystem?: string | null;
  stagePairingSystem?: string | null;
  koRoundIndex?: number | null;
}

/** The types whose pairings can have several games by these settings (a knockout has its own). */
export const hasEncounterSettings = (type: string | null | undefined): boolean => isSystem(type, "SWISS", "ROUND_ROBIN", "WAM");

/**
 * Whether the pairings of a round are encounters, by its own stamped system,
 * else its stage's, else the tournament type: every individual Swiss round,
 * and the rounds of a round robin or WAM set up with them. A bracket round
 * has ordinary games.
 */
export function isEncounterRound(
  round: EncounterRound,
  tournamentType: string | null | undefined,
  config: Pick<EncounterConfig, "inSchedule">,
): boolean {
  if (round.koRoundIndex != null) return false;
  const system =
    round.pairingSystem ??
    round.stagePairingSystem ??
    (isTournamentType(tournamentType) ? STAGE_SYSTEM_BY_TOURNAMENT_TYPE[tournamentType] : null);
  return isSystem(system, "SWISS") || (config.inSchedule === true && hasEncounterSettings(system));
}

/** The encounter rules of one round; null for a round of ordinary games. */
export function encounterConfigOfRound(
  tournament: (Partial<EncounterColumns> & { type?: string | null }) | null | undefined,
  round: EncounterRound,
): EncounterConfig | null {
  const config = encounterConfigOf(tournament);
  return config && isEncounterRound(round, tournament?.type, config) ? config : null;
}

/** The factor every game of an encounter counts with, game 1 first. */
export function gameWeights(config: Pick<EncounterConfig, "games" | "sections">): number[] {
  return Array.from({ length: config.games }, (_, i) => sectionOfGame(config.sections, i + 1)?.weight ?? 1);
}

/** The points of the shortest course that wins an encounter: as many games won, each with its weight. */
export function winsNeeded(config: Pick<EncounterConfig, "games" | "sections">): number {
  const weights = gameWeights(config);
  const total = weights.reduce((a, b) => a + b, 0);
  let won = 0;
  for (const w of weights) {
    won += w;
    if (roundPoints(2 * won - total) > 0) break;
  }
  return roundPoints(won);
}
