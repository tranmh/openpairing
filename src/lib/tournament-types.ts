/**
 * Single source of truth for classifying `TournamentType` and
 * `StagePairingSystem` values (docs/plans/maintainability-refactoring.md,
 * Issue 1).
 *
 * This module is imported by client components, so it must keep ONLY type
 * imports — no runtime import of Prisma or any server module.
 *
 * Semantics shared by every predicate below:
 * - They accept a `PairingSystem`, any string, `null` or `undefined`.
 * - `null`, `undefined` and strings that are not one of the eight
 *   `StagePairingSystem` values return `false` from every predicate.
 * - `entrantKind` is the only exception: it returns `"individual"` for
 *   everything that is not a team system (including `undefined`), matching the
 *   historical `endsWith("_TEAM")` behaviour.
 */
import type { StagePairingSystem, TournamentType } from "@/generated/prisma/client";

/**
 * A stage pairing system: the seven `TournamentType` values plus
 * `PLACEMENT_BRACKET`, which exists only as a stage system.
 */
export type PairingSystem = StagePairingSystem;

/** Every `TournamentType`, in Prisma enum order. */
export const TOURNAMENT_TYPES = [
  "SWISS",
  "ROUND_ROBIN",
  "SWISS_TEAM",
  "RR_TEAM",
  "WAM",
  "KNOCKOUT",
  "KNOCKOUT_TEAM",
] as const satisfies readonly TournamentType[];

/** Every `StagePairingSystem`, in Prisma enum order. */
export const STAGE_SYSTEMS = [
  "SWISS",
  "ROUND_ROBIN",
  "WAM",
  "KNOCKOUT",
  "PLACEMENT_BRACKET",
  "SWISS_TEAM",
  "RR_TEAM",
  "KNOCKOUT_TEAM",
] as const satisfies readonly StagePairingSystem[];

// Compile-time completeness: adding an enum value without listing it above
// fails the typecheck here.
type IsNever<T> = [T] extends [never] ? true : false;
type AssertTrue<T extends true> = T;
type _TournamentTypesComplete = AssertTrue<
  IsNever<Exclude<TournamentType, (typeof TOURNAMENT_TYPES)[number]>>
>;
type _StageSystemsComplete = AssertTrue<
  IsNever<Exclude<StagePairingSystem, (typeof STAGE_SYSTEMS)[number]>>
>;

/** Tournament types whose entrants are teams (team pairings, board pairings, team standings). */
export const TEAM_TYPES: ReadonlySet<TournamentType> = new Set<TournamentType>([
  "SWISS_TEAM",
  "RR_TEAM",
  "KNOCKOUT_TEAM",
]);

/** Tournament types whose entrants are individual players. */
export const INDIVIDUAL_TYPES: ReadonlySet<TournamentType> = new Set<TournamentType>([
  "SWISS",
  "ROUND_ROBIN",
  "WAM",
  "KNOCKOUT",
]);

/** Knockout tournament types (bracket-based elimination). Excludes `PLACEMENT_BRACKET`. */
export const KNOCKOUT_TYPES: ReadonlySet<TournamentType> = new Set<TournamentType>([
  "KNOCKOUT",
  "KNOCKOUT_TEAM",
]);

/** Swiss tournament types (individual and team). */
export const SWISS_TYPES: ReadonlySet<TournamentType> = new Set<TournamentType>([
  "SWISS",
  "SWISS_TEAM",
]);

/** Round-robin tournament types (individual and team). */
export const ROUND_ROBIN_TYPES: ReadonlySet<TournamentType> = new Set<TournamentType>([
  "ROUND_ROBIN",
  "RR_TEAM",
]);

/**
 * Individual stage systems: the individual tournament types plus
 * `PLACEMENT_BRACKET` (v1 placement brackets are individual-only, and
 * `entrantKind("PLACEMENT_BRACKET")` is `"individual"`).
 */
const INDIVIDUAL_SYSTEMS: ReadonlySet<StagePairingSystem> = new Set<StagePairingSystem>([
  ...INDIVIDUAL_TYPES,
  "PLACEMENT_BRACKET",
]);

/** Systems drawn as a bracket: the knockout types plus `PLACEMENT_BRACKET`. */
const BRACKET_SYSTEMS: ReadonlySet<StagePairingSystem> = new Set<StagePairingSystem>([
  ...KNOCKOUT_TYPES,
  "PLACEMENT_BRACKET",
]);

/** Input accepted by every predicate. */
export type SystemInput = PairingSystem | string | null | undefined;

function inSet(set: ReadonlySet<string>, system: SystemInput): boolean {
  return system != null && set.has(system);
}

/** SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM. */
export function isTeamSystem(system: SystemInput): boolean {
  return inSet(TEAM_TYPES, system);
}

/**
 * SWISS, ROUND_ROBIN, WAM, KNOCKOUT and PLACEMENT_BRACKET. Unknown strings,
 * `null` and `undefined` are neither team nor individual (`false` here), unlike
 * `entrantKind`, which defaults them to `"individual"`.
 */
export function isIndividualSystem(system: SystemInput): boolean {
  return inSet(INDIVIDUAL_SYSTEMS, system);
}

/** KNOCKOUT, KNOCKOUT_TEAM. Does NOT include PLACEMENT_BRACKET — see `isBracketSystem`. */
export function isKnockoutSystem(system: SystemInput): boolean {
  return inSet(KNOCKOUT_TYPES, system);
}

/** KNOCKOUT, KNOCKOUT_TEAM, PLACEMENT_BRACKET. */
export function isBracketSystem(system: SystemInput): boolean {
  return inSet(BRACKET_SYSTEMS, system);
}

/** SWISS, SWISS_TEAM. */
export function isSwissSystem(system: SystemInput): boolean {
  return inSet(SWISS_TYPES, system);
}

/** ROUND_ROBIN, RR_TEAM. */
export function isRoundRobinSystem(system: SystemInput): boolean {
  return inSet(ROUND_ROBIN_TYPES, system);
}

/** Stage systems that can be split into groups (`StageGroup`), each with a table of its own: round robins and the individual Swiss. */
export function canHaveStageGroups(system: SystemInput): boolean {
  return isRoundRobinSystem(system) || isSystem(system, "SWISS");
}

/**
 * Exact identity check against one or more literals, e.g.
 * `isSystem(type, "WAM")` or `isSystem(system, "KNOCKOUT", "PLACEMENT_BRACKET")`.
 * Use it where a call site matches a specific set that is not a whole family
 * (`isSystem(t, "ROUND_ROBIN")` is NOT `isRoundRobinSystem(t)`).
 */
export function isSystem<const L extends PairingSystem>(
  system: SystemInput,
  ...literals: readonly L[]
): system is L {
  return system != null && (literals as readonly string[]).includes(system);
}

/**
 * True for exactly the seven `TournamentType` values; false for
 * `PLACEMENT_BRACKET` (a stage-only system), `null`, `undefined` and any other
 * string.
 */
export function isTournamentType(value: SystemInput): value is TournamentType {
  return isSystem(value, ...TOURNAMENT_TYPES);
}

/** `"team"` for the team systems, `"individual"` for everything else (including `undefined`). */
export function entrantKind(system: SystemInput): "team" | "individual" {
  return isTeamSystem(system) ? "team" : "individual";
}

/**
 * 1:1 TournamentType -> StagePairingSystem. TS mirror of the backfill CASE
 * expressions in `prisma/migrations/20260725182800_add_stage_pipeline/migration.sql`
 * (re-exported from `src/lib/stages/mapping.ts`).
 *
 * WAM is included even though the v1 stage builder never offers it: without it
 * the backfill invariant "every tournament has a stage" would be false for
 * existing WAM tournaments. PLACEMENT_BRACKET is intentionally absent — it
 * exists only as a stage system, never as a TournamentType.
 */
export const STAGE_SYSTEM_BY_TOURNAMENT_TYPE: Record<TournamentType, StagePairingSystem> = {
  SWISS: "SWISS",
  ROUND_ROBIN: "ROUND_ROBIN",
  WAM: "WAM",
  KNOCKOUT: "KNOCKOUT",
  SWISS_TEAM: "SWISS_TEAM",
  RR_TEAM: "RR_TEAM",
  KNOCKOUT_TEAM: "KNOCKOUT_TEAM",
};

/**
 * The pairing system in effect: the stage's own system when a stage is given,
 * otherwise the tournament type's 1:1 stage system. Replaces the
 * `stage ? stage.pairingSystem : tournament.type` ternary.
 */
export function effectiveSystem(
  tournament: { type: TournamentType },
  stage?: { pairingSystem: StagePairingSystem } | null,
): StagePairingSystem {
  return stage ? stage.pairingSystem : STAGE_SYSTEM_BY_TOURNAMENT_TYPE[tournament.type];
}

/** Whether the effective system (stage if given, else tournament type) is a team system. */
export function isTeamContext(
  tournament: { type: TournamentType },
  stage?: { pairingSystem: StagePairingSystem } | null,
): boolean {
  return isTeamSystem(effectiveSystem(tournament, stage));
}

/** Exhaustiveness helper for `switch` statements over a union. */
export function assertNever(value: never, label = "value"): never {
  throw new Error(`Unexpected ${label}: ${String(value)}`);
}

// ─── Tournament-level aliases (kept for existing importers) ───────────────

export function isTeamTournament(type: TournamentType | string): boolean {
  return isTeamSystem(type);
}

export function isKnockoutTournament(type: TournamentType | string): boolean {
  return isKnockoutSystem(type);
}

export type StandingsCategory = "individual" | "team" | "ko" | "ko-team" | "wam";

/**
 * Determine which standings calculation category a tournament type belongs to.
 * Use this to dispatch to the correct calculator/renderer.
 */
export function getStandingsCategory(type: TournamentType | string): StandingsCategory {
  if (type === "KNOCKOUT") return "ko";
  if (type === "KNOCKOUT_TEAM") return "ko-team";
  if (type === "WAM") return "wam";
  if (isTeamSystem(type)) return "team";
  return "individual";
}

// ─── Team leagues (docs/plans/team-leagues.md, Phase 2) ───────────────────

/**
 * A tournament of this type can be a division of a league season (carries
 * `leagueLevel`, promotion / relegation slots, the parent division and the
 * club of its teams): the three team types. The individual types have no
 * teams, so no club, lineup or captain.
 */
export function isLeagueDivisionType(type: SystemInput): boolean {
  return isTeamSystem(type);
}

/**
 * The division's table is a league table with promotion / relegation zones:
 * the team score tables (RR_TEAM, SWISS_TEAM). A team knockout (a cup) is
 * ranked by its bracket and has no zones.
 */
export function hasLeagueTableZones(type: SystemInput): boolean {
  return isTeamSystem(type) && !isKnockoutSystem(type);
}
