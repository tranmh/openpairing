import type { StagePairingSystem, TournamentType } from "@/generated/prisma/client";
import { stageSystemForTournamentType } from "./mapping";
import type { StageEngine } from "./types";
import { createScoreStageEngine } from "./engines/score-stage";
import { createKnockoutStageEngine } from "./engines/knockout-stage";
import { createPlacementStageEngine } from "./engines/placement-stage";
import { createWamStageEngine } from "./engines/wam-stage";

/**
 * StageEngine factory keyed on `StagePairingSystem`
 * (docs/plans/multi-stage-pipeline.md §Stage orchestration).
 *
 * Status per capability:
 * - `rankStage` — wired for Swiss/RR (individual + team), both knockouts and the
 *   placement bracket (Phase 6) and the WAM groups (A9: WAM → knockout on stages).
 * - `isComplete` — wired for everything.
 * - `generateNextRound` — NOT wired for any system: the rounds POST route still
 *   owns generation. Extracting its ~1400 lines of request-coupled branching
 *   (preflight validation, engine spawn, notifications, audit, chess960
 *   stamping) in the same PR that introduces the abstraction is exactly how a
 *   behavior-preserving refactor stops being behavior-preserving; the route
 *   instead dispatches on `activeStage.pairingSystem` and stamps `stageId`.
 *
 * The record is exhaustive over the enum by construction, so a new stage system
 * fails to compile until it is registered.
 */
const ENGINES: Record<StagePairingSystem, StageEngine> = {
  SWISS: createScoreStageEngine("SWISS", "individual"),
  ROUND_ROBIN: createScoreStageEngine("ROUND_ROBIN", "individual"),
  SWISS_TEAM: createScoreStageEngine("SWISS_TEAM", "team"),
  RR_TEAM: createScoreStageEngine("RR_TEAM", "team"),
  KNOCKOUT: createKnockoutStageEngine("KNOCKOUT"),
  KNOCKOUT_TEAM: createKnockoutStageEngine("KNOCKOUT_TEAM"),
  WAM: createWamStageEngine(),
  PLACEMENT_BRACKET: createPlacementStageEngine(),
};

export function getStageEngine(system: StagePairingSystem): StageEngine {
  const engine = ENGINES[system];
  if (!engine) throw new Error(`Unknown stage pairing system: ${system}`);
  return engine;
}

/**
 * Convenience for call sites that still hold a `TournamentType` (classic
 * single-stage code paths): resolves through the Phase-1 mapping so nobody
 * hand-casts the enum.
 */
export function getStageEngineForTournamentType(
  type: TournamentType,
): StageEngine {
  return getStageEngine(stageSystemForTournamentType(type));
}

/** All registered systems — used by the exhaustiveness test. */
export function registeredStageSystems(): StagePairingSystem[] {
  return Object.keys(ENGINES) as StagePairingSystem[];
}
