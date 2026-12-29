/**
 * The bracket format and round-robin modes the team systems have
 * (altbach-day FINDING-17 / FINDING-18).
 *
 * - KNOCKOUT_TEAM is single elimination only (src/lib/knockout/CLAUDE.md):
 *   the knockout generators have no team double-elimination bracket.
 * - RR_TEAM pairs a standard Berger schedule or rounds made by hand: the
 *   Scheveningen and simultaneous modes are individual formats (a team
 *   against a team of other teams' players, one host against everyone) the
 *   team generator does not have (src/lib/pairing/round-generation/rr-team.ts).
 *
 * The create / settings schema refuses the missing options, the forms do not
 * offer them, a type conversion moves them to what the target has, and a
 * tournament stored with one before (`unsupportedTeamOption`) meets an
 * explained block at generation and in the readiness answer.
 *
 * Pure: the tournament form's schema uses it client-side.
 */
import { isSystem, type SystemInput } from "@/lib/tournament-types";

export const RR_MODES = ["standard", "scheveningen", "simultaneous", "manual"] as const;
export type RrMode = (typeof RR_MODES)[number];

/** The round-robin modes of a team round robin. */
export const TEAM_RR_MODES: readonly RrMode[] = ["standard", "manual"];

/** The round-robin modes `system` offers: all four for an individual round robin, standard / manual for RR_TEAM. */
export function rrModesFor(system: SystemInput): readonly RrMode[] {
  return isSystem(system, "RR_TEAM") ? TEAM_RR_MODES : RR_MODES;
}

/** Whether `system` has a double-elimination bracket (KNOCKOUT_TEAM has not). */
export function supportsDoubleElimination(system: SystemInput): boolean {
  return !isSystem(system, "KNOCKOUT_TEAM");
}

export type UnsupportedTeamOption =
  | { option: "DOUBLE_ELIMINATION" }
  | { option: "RR_MODE"; mode: string };

/**
 * The option a team system is set to but does not have: double elimination
 * for KNOCKOUT_TEAM, the Scheveningen / simultaneous mode for RR_TEAM. Null
 * when the settings fit the system.
 */
export function unsupportedTeamOption(
  system: SystemInput,
  settings: { rrMode?: string | null; koBracketFormat?: string | null },
): UnsupportedTeamOption | null {
  if (!supportsDoubleElimination(system) && settings.koBracketFormat === "DOUBLE_ELIMINATION") {
    return { option: "DOUBLE_ELIMINATION" };
  }
  const mode = settings.rrMode ?? "standard";
  if (isSystem(system, "RR_TEAM") && !(rrModesFor(system) as readonly string[]).includes(mode)) {
    return { option: "RR_MODE", mode };
  }
  return null;
}

/**
 * The settings that move a missing option to what `system` has: single
 * elimination, the standard round robin. Empty when nothing is missing. For
 * the forms (a type switched to a team system, the edit page's initial
 * values) and the type conversion. A team knockout keeps its third-place
 * match and tiebreak settings: it plays them (D3.5,
 * src/lib/knockout/team-tiebreak.ts).
 */
export function teamOptionPatch(
  system: SystemInput,
  settings: { rrMode?: string | null; koBracketFormat?: string | null },
): { koBracketFormat?: "SINGLE_ELIMINATION"; rrMode?: "standard" } {
  const missing = unsupportedTeamOption(system, settings);
  if (!missing) return {};
  return missing.option === "DOUBLE_ELIMINATION" ? { koBracketFormat: "SINGLE_ELIMINATION" } : { rrMode: "standard" };
}
