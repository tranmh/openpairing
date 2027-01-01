/**
 * A stage played in sections of its rounds (docs/plans/one-tournament-stages-weights-profile.md,
 * 2.2): five rounds of rapid, then five of blitz. Every section has its time
 * control and a weight, the factor its rounds' points count with in the
 * overall table, which alone decides who advances; each section also has a
 * table of its own.
 *
 * Stored as JSON text in `Tournament.roundPhases`, for the individual Swiss,
 * round robin and WAM. Without it nothing of this applies. Pure, browser-safe.
 */
import type { TimeControlType } from "@/generated/prisma/client";
import { MATCH_FORMATS, type GameSectionFields } from "@/lib/match-format/sections";
import { isSystem, isTournamentType, STAGE_SYSTEM_BY_TOURNAMENT_TYPE } from "@/lib/tournament-types";
import { GROUP_KNOCKOUT_FORM } from "@/lib/wam/game-form";

export interface RoundPhase {
  format: TimeControlType;
  /** As the arbiter wrote it, e.g. "15+10". */
  timeControl: string;
  rounds: number;
  weight: number;
}

export interface RoundPhases {
  sections: RoundPhase[];
  /** Swiss: every section is paired from zero; false = by the overall points. */
  restart: boolean;
}

export const MAX_ROUND_PHASES = 6;
/** The most rounds all sections have together. */
export const MAX_PHASE_ROUNDS = 50;

/** The systems whose rounds can be played in sections. */
export const hasRoundPhases = (type: string | null | undefined): boolean => isSystem(type, "SWISS", "ROUND_ROBIN", "WAM");

function isPhase(value: unknown): value is RoundPhase {
  if (typeof value !== "object" || value === null) return false;
  const p = value as Record<string, unknown>;
  return (
    (MATCH_FORMATS as readonly unknown[]).includes(p.format) &&
    typeof p.timeControl === "string" &&
    Number.isInteger(p.rounds) &&
    (p.rounds as number) >= 1 &&
    typeof p.weight === "number" &&
    p.weight > 0
  );
}

/** `Tournament.roundPhases`, or the same as an object; null = one format for all rounds. */
export function readRoundPhases(value: unknown): RoundPhases | null {
  let data = value;
  if (typeof value === "string") {
    try {
      data = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (typeof data !== "object" || data === null) return null;
  const { sections, restart } = data as Record<string, unknown>;
  if (!Array.isArray(sections) || sections.length === 0 || !sections.every(isPhase)) return null;
  return {
    sections: sections.map(({ format, timeControl, rounds, weight }) => ({ format, timeControl, rounds, weight })),
    restart: restart === true,
  };
}

export interface PhasesTournament {
  type?: string | null;
  roundPhases?: unknown;
}

/** The sections a tournament plays its rounds in; null without, and for every other type. */
export function roundPhasesOf(tournament: PhasesTournament | null | undefined): RoundPhases | null {
  return tournament?.roundPhases && hasRoundPhases(tournament.type) ? readRoundPhases(tournament.roundPhases) : null;
}

export interface PhaseRound {
  roundNumber: number;
  pairingSystem?: string | null;
  stagePairingSystem?: string | null;
  koRoundIndex?: number | null;
}

/** The section of a round, from 0. Rounds beyond the last section belong to it. */
export function phaseIndexOf(phases: RoundPhases, roundNumber: number): number {
  let last = 0;
  for (let i = 0; i < phases.sections.length; i++) {
    last += phases.sections[i].rounds;
    if (roundNumber <= last) return i;
  }
  return phases.sections.length - 1;
}

/** The section of a round of the tournament; null for a bracket round and without sections. */
export function phaseOfRound(tournament: PhasesTournament | null | undefined, round: PhaseRound): RoundPhase | null {
  const phases = roundPhasesOf(tournament);
  if (!phases || round.koRoundIndex != null) return null;
  const type = tournament?.type;
  const system = round.pairingSystem ?? round.stagePairingSystem ?? (isTournamentType(type) ? STAGE_SYSTEM_BY_TOURNAMENT_TYPE[type] : null);
  return hasRoundPhases(system) ? phases.sections[phaseIndexOf(phases, round.roundNumber)] : null;
}

/** What `RoundData.weight` of a round is; absent at 1. */
export function roundWeight(tournament: PhasesTournament | null | undefined, round: PhaseRound): { weight?: number } {
  const weight = phaseOfRound(tournament, round)?.weight ?? 1;
  return weight === 1 ? {} : { weight };
}

/** What the games of a round store of its section (the weight belongs to the round). */
export function phaseGameFields(phase: RoundPhase): GameSectionFields {
  return { gameFormat: phase.format, gameTimeControl: phase.timeControl, gameWeight: null };
}

export interface PhaseRange extends RoundPhase {
  index: number;
  from: number;
  /** The last round of the section; the last section ends with the stage. */
  to: number;
}

/** The sections with their rounds; `total`: the rounds of the stage (the last section ends there). */
export function phaseRanges(phases: RoundPhases, total?: number): PhaseRange[] {
  let from = 1;
  return phases.sections.map((p, index) => {
    const end = from + p.rounds - 1;
    const range = { ...p, index, from, to: index === phases.sections.length - 1 && total ? Math.max(end, total) : end };
    from = end + 1;
    return range;
  });
}

export const phasesTotal = (sections: readonly Pick<RoundPhase, "rounds">[]): number => sections.reduce((n, p) => n + p.rounds, 0);

/** The text `Tournament.roundPhases` stores; null = none. */
export function roundPhasesText(value: unknown): string | null {
  const phases = readRoundPhases(value);
  return phases && JSON.stringify(phases);
}

/** Why the settings are refused; the form's texts are `roundPhases.issue_<code>`. */
export const ROUND_PHASE_ISSUES = {
  rounds: "The sections have more rounds than the tournament",
  encounter: "Sections of rounds cannot be combined with several games per pairing",
  fideMode: "FIDE mode allows one time control only",
  acceleration: "Accelerated pairings are not available with sections of rounds",
  onlinePlay: "Online play has one time control for all rounds",
} as const;
export type RoundPhaseIssue = keyof typeof ROUND_PHASE_ISSUES;

/** Whether the settings offer sections: not for WAM groups that play a knockout. */
export const offersRoundPhases = (settings: Pick<RoundPhaseSettings, "type" | "wamGameForm">): boolean =>
  hasRoundPhases(settings.type) && settings.wamGameForm !== GROUP_KNOCKOUT_FORM;

export interface RoundPhaseSettings {
  type?: string;
  roundPhases?: unknown;
  rounds?: number;
  encounterGames?: number;
  fideMode?: string;
  accelerationType?: string;
  onlinePlay?: boolean;
  wamGameForm?: string | null;
}

export function roundPhaseIssues(settings: RoundPhaseSettings): RoundPhaseIssue[] {
  const phases = readRoundPhases(settings.roundPhases);
  // Another type does not use them (a converted tournament keeps the column).
  if (!phases || !offersRoundPhases(settings)) return [];
  const issues: RoundPhaseIssue[] = [];
  // A round robin and the WAM groups count their rounds themselves.
  if (isSystem(settings.type, "SWISS") && settings.rounds && phasesTotal(phases.sections) > settings.rounds) issues.push("rounds");
  if ((settings.encounterGames ?? 1) > 1) issues.push("encounter");
  if (settings.fideMode === "ACTIVE") issues.push("fideMode");
  if (settings.accelerationType && settings.accelerationType !== "NONE") issues.push("acceleration");
  if (settings.onlinePlay) issues.push("onlinePlay");
  return issues;
}
